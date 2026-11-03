import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs';

/** Evento de Chrome/Edge/Android para mostrar el diálogo de instalación cuando queramos. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'offcut_install_dismissed';
const DISMISS_DAYS = 14;
const UPDATE_CHECK_MS = 30 * 60 * 1000;

/**
 * Avisos de la app instalable (PWA):
 * - «Instala OFFCUT»: botón en Android/Chrome e instrucciones en iPhone (Safari no
 *   permite instalar desde un botón). No sale si ya está instalada o si se descartó.
 * - «Nueva versión»: tras cada despliegue el service worker descarga la versión
 *   nueva y se ofrece recargar para usarla.
 */
@Component({
  selector: 'app-prompts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (updateReady()) {
      <div class="app-toast" role="status">
        <p><strong>Hay una nueva versión de OFFCUT.</strong></p>
        <div class="toast-actions">
          <button type="button" class="toast-primary" (click)="reload()">Actualizar</button>
        </div>
      </div>
    } @else if (installMode()) {
      <div class="app-toast" role="dialog" aria-label="Instalar la app">
        <img src="icons/icon-96x96.png" alt="" width="44" height="44" />
        <div class="toast-text">
          <p><strong>Instala OFFCUT en tu móvil</strong></p>
          @if (installMode() === 'ios') {
            <p>
              Pulsa
              <svg class="share-icon" viewBox="0 0 24 24" aria-label="Compartir">
                <path d="M12 3v12M7 8l5-5 5 5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
              </svg>
              y luego «Añadir a pantalla de inicio».
            </p>
          } @else {
            <p>Reserva tu cita en dos toques, como una app.</p>
          }
        </div>
        <div class="toast-actions">
          @if (installMode() === 'prompt') {
            <button type="button" class="toast-primary" (click)="install()">Instalar</button>
          }
          <button type="button" class="toast-close" (click)="dismissInstall()" aria-label="Ahora no">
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
      bottom: calc(16px + env(safe-area-inset-bottom));
      z-index: 1000;
      display: flex;
      align-items: center;
      gap: 14px;
      width: min(460px, calc(100vw - 32px));
      padding: 14px 14px 14px 16px;
      border-radius: var(--radius);
      background: var(--ink);
      color: var(--paper);
      box-shadow: 0 18px 45px rgba(20, 26, 44, 0.35);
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
  private installEvent: BeforeInstallPromptEvent | null = null;

  readonly updateReady = signal(false);
  readonly installMode = signal<'prompt' | 'ios' | null>(null);

  constructor() {
    if (typeof window === 'undefined') return;

    this.watchForUpdates();

    if (isStandalone() || recentlyDismissed()) return;

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      this.installEvent = event as BeforeInstallPromptEvent;
      this.installMode.set('prompt');
    };
    const onInstalled = () => this.installMode.set(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    // En iPhone/iPad no existe beforeinstallprompt: se explica cómo añadirla desde Safari.
    const iosTimer = isIosSafari() ? setTimeout(() => this.installMode.set('ios'), 6000) : undefined;

    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      clearTimeout(iosTimer);
    });
  }

  async install(): Promise<void> {
    const event = this.installEvent;
    if (!event) return;

    this.installEvent = null;
    await event.prompt();
    const { outcome } = await event.userChoice;
    if (outcome === 'dismissed') rememberDismissal();
    this.installMode.set(null);
  }

  dismissInstall(): void {
    rememberDismissal();
    this.installMode.set(null);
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

    inject(DestroyRef, { optional: true })?.onDestroy(() => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    });
  }
}

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosSafari(): boolean {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
  // Chrome/Firefox en iOS también pueden añadir a inicio, pero las instrucciones son de Safari.
  return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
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
