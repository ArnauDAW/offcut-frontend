import { TranslatePipe } from '../../../core/i18n/i18n';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs';
import { PwaInstall } from '../../../core/services/pwa-install';

const DISMISS_KEY = 'offcut_install_dismissed';
const DISMISS_DAYS = 14;
const UPDATE_CHECK_MS = 30 * 60 * 1000;

/**
 * Avisos de la app instalable (PWA):
 * - «Instala la app»: botón en Android/Chrome e instrucciones en iPhone (Safari no
 *   permite instalar desde un botón). No sale si ya está instalada o si se descartó.
 * - «Nueva versión»: tras cada despliegue el service worker descarga la versión
 *   nueva y se ofrece recargar para usarla.
 */
@Component({
  selector: 'app-prompts',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (updateReady()) {
      <div class="app-toast" role="status">
        <p><strong>{{ 'Hay una nueva versión de Offcut.' | t }}</strong></p>
        <div class="toast-actions">
          <button type="button" class="toast-primary" (click)="reload()">{{ 'Actualizar' | t }}</button>
        </div>
      </div>
    } @else if (installMode()) {
      <div class="app-toast" role="dialog" [attr.aria-label]="'Instalar la app' | t">
        <img src="icons/icon-96x96.png" alt="" width="44" height="44" />
        <div class="toast-text">
          <p><strong>{{ 'Instala la app de Offcut' | t }}</strong></p>
          @if (installMode() === 'ios') {
            <p>
              {{ 'Pulsa' | t }}
              <svg class="share-icon" viewBox="0 0 24 24" aria-label="Compartir">
                <path d="M12 3v12M7 8l5-5 5 5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
              </svg>
              {{ 'y luego «Añadir a pantalla de inicio».' | t }}
            </p>
          } @else {
            <p>{{ 'Reserva tu cita en dos toques, como una app.' | t }}</p>
          }
        </div>
        <div class="toast-actions">
          @if (installMode() === 'prompt') {
            <button type="button" class="toast-primary" (click)="install()">{{ 'Instalar' | t }}</button>
          } @else {
            <button type="button" class="toast-primary" (click)="openGuide()">{{ 'Ver cómo' | t }}</button>
          }
          <button type="button" class="toast-close" (click)="dismissInstall()" [attr.aria-label]="'Ahora no' | t">
            ✕
          </button>
        </div>
      </div>
    }
  `,
  styles: `
    .app-toast {
      position: fixed;
      left: 50%;
      /* --bottom-bar: alto de la barra de pestañas de los paneles en el móvil */
      bottom: calc(16px + var(--bottom-bar, 0px) + env(safe-area-inset-bottom));
      z-index: 1000;
      display: flex;
      align-items: center;
      gap: 14px;
      width: min(460px, calc(100vw - 32px));
      padding: 14px 14px 14px 16px;
      border-radius: var(--radius);
      background: var(--ink);
      color: var(--paper);
      box-shadow: 0 18px 45px rgba(24, 25, 28, 0.35);
      transform: translateX(-50%);
      animation: toast-in 0.45s var(--ease) both;
    }

    @keyframes toast-in {
      from {
        transform: translate(-50%, 20px);
        opacity: 0;
      }
    }

    img {
      flex: none;
      border-radius: 12px;
    }

    .toast-text {
      flex: 1;
      min-width: 0;
    }

    p {
      margin: 0;
      font-size: 13px;
      line-height: 1.45;
      color: rgba(255, 253, 249, 0.78);
    }

    p strong {
      color: var(--paper);
      font-size: 14px;
    }

    .app-toast > p {
      flex: 1;
    }

    .share-icon {
      width: 16px;
      height: 16px;
      vertical-align: -3px;
      fill: none;
      stroke: var(--gold-soft);
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    .toast-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .toast-primary {
      min-height: 38px;
      padding: 0 16px;
      border: 0;
      border-radius: var(--radius-pill);
      background: var(--gold-soft);
      color: var(--ink);
      font: inherit;
      font-size: 14px;
      font-weight: 800;
      cursor: pointer;
    }

    .toast-close {
      display: grid;
      place-items: center;
      width: 34px;
      height: 34px;
      border: 0;
      border-radius: 50%;
      background: rgba(255, 253, 249, 0.1);
      color: var(--paper);
      font-size: 14px;
      cursor: pointer;
    }

    @media (prefers-reduced-motion: reduce) {
      .app-toast {
        animation: none;
      }
    }
  `,
})
export class AppPrompts {
  private readonly swUpdate = inject(SwUpdate);
  private readonly pwa = inject(PwaInstall);

  readonly updateReady = signal(false);
  private readonly dismissed = signal(recentlyDismissed());
  // En iPhone no hay evento de instalación: las instrucciones salen tras unos segundos.
  private readonly iosDelayDone = signal(false);

  readonly installMode = computed<'prompt' | 'ios' | null>(() => {
    if (this.dismissed()) return null;
    const mode = this.pwa.mode();
    if (mode === 'prompt') return 'prompt';
    if (mode === 'ios' && isIosSafari() && this.iosDelayDone()) return 'ios';
    return null;
  });

  constructor() {
    if (typeof window === 'undefined') return;

    this.watchForUpdates();

    const iosTimer = setTimeout(() => this.iosDelayDone.set(true), 6000);
    inject(DestroyRef).onDestroy(() => clearTimeout(iosTimer));
  }

  install(): void {
    void this.pwa.install().then((installed) => {
      if (!installed) this.dismissInstall();
    });
  }

  openGuide(): void {
    this.pwa.guideOpen.set(true);
  }

  dismissInstall(): void {
    rememberDismissal();
    this.dismissed.set(true);
  }

  reload(): void {
    document.location.reload();
  }

  private watchForUpdates(): void {
    if (!this.swUpdate.isEnabled) return;

    this.swUpdate.versionUpdates
      .pipe(filter((event): event is VersionReadyEvent => event.type === 'VERSION_READY'))
      .subscribe(() => this.updateReady.set(true));

    // Si la versión guardada ya no se puede servir, se recarga para usar la del servidor.
    this.swUpdate.unrecoverable.subscribe(() => document.location.reload());

    // Una app instalada puede pasar días abierta: se busca versión nueva de vez en cuando
    // y cada vez que vuelve al primer plano.
    const check = () => void this.swUpdate.checkForUpdate().catch(() => undefined);
    const interval = setInterval(check, UPDATE_CHECK_MS);
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);

    inject(DestroyRef).onDestroy(() => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    });
  }
}

/** Las instrucciones son las de Safari (Chrome/Firefox en iOS tienen otro menú). */
function isIosSafari(): boolean {
  const ua = navigator.userAgent;
  return /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
}

function recentlyDismissed(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY));
    return !!at && Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

function rememberDismissal(): void {
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
  } catch {
    // Sin almacenamiento (modo privado): volverá a salir la próxima vez.
  }
}
