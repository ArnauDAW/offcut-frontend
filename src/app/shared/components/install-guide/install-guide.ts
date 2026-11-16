import { TranslatePipe } from '../../../core/i18n/i18n';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { PwaInstall } from '../../../core/services/pwa-install';

type GuideTab = 'ios' | 'android';

/**
 * Ventana con las instrucciones paso a paso para instalar la app en iPhone y en
 * Android. Se abre desde el aviso flotante y desde Contacto (PwaInstall.guideOpen).
 */
@Component({
  selector: 'app-install-guide',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (pwa.guideOpen()) {
      <div class="guide-backdrop" (click)="close()"></div>
      <div
        #dialog
        class="guide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-title"
        tabindex="-1"
      >
        <header class="guide-header">
          <img src="icons/icon-96x96.png" alt="" width="52" height="52" />
          <div>
            <span class="guide-eyebrow">{{ 'App Offcut' | t }}</span>
            <h2 id="guide-title">{{ 'Instala la app en tu móvil' | t }}</h2>
          </div>
          <button type="button" class="guide-close" (click)="close()" [attr.aria-label]="'Cerrar' | t">✕</button>
        </header>

        <p class="guide-intro">
          {{ 'Es gratis y no ocupa casi nada: no hace falta App Store ni Google Play. Tendrás el icono de Offcut en la pantalla de inicio y se abrirá a pantalla completa, como cualquier app.' | t }}
        </p>

        <div class="guide-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            [attr.aria-selected]="tab() === 'ios'"
            [class.active]="tab() === 'ios'"
            (click)="tab.set('ios')"
          >
            {{ 'iPhone / iPad' | t }}
          </button>
          <button
            type="button"
            role="tab"
            [attr.aria-selected]="tab() === 'android'"
            [class.active]="tab() === 'android'"
            (click)="tab.set('android')"
          >
            {{ 'Android' | t }}
          </button>
        </div>

        @if (tab() === 'ios') {
          <ol class="guide-steps">
            <li>
              <span class="step-n">1</span>
              <div>
                <strong>{{ 'Abre la web en Safari' | t }}</strong>
                <p>
                  {{ 'Si la has abierto desde Instagram, WhatsApp u otra app, toca' | t }} <b>•••</b> {{ 'y elige' | t }}
                  <b>{{ '«Abrir en Safari»' | t }}</b>.
                </p>
              </div>
            </li>
            <li>
              <span class="step-n">2</span>
              <div>
                <strong>
                  {{ 'Toca el botón Compartir' | t }}
                  <svg class="inline-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 3v12M7 8l5-5 5 5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
                  </svg>
                </strong>
                <p>{{ 'Es el cuadrado con una flecha hacia arriba, en la barra de abajo (en iPad, arriba).' | t }}</p>
              </div>
            </li>
            <li>
              <span class="step-n">3</span>
              <div>
                <strong>{{ 'Elige «Añadir a pantalla de inicio»' | t }}</strong>
                <p>
                  {{ 'Desliza hacia abajo en el menú hasta encontrarlo. Si no aparece, toca' | t }}
                  <b>{{ '«Editar acciones»' | t }}</b> {{ 'y añádelo.' | t }}
                </p>
              </div>
            </li>
            <li>
              <span class="step-n">4</span>
              <div>
                <strong>{{ 'Toca «Añadir»' | t }}</strong>
                <p>{{ 'Arriba a la derecha. Ya está: abre Offcut desde el icono de tu pantalla de inicio.' | t }}</p>
              </div>
            </li>
          </ol>
        } @else {
          @if (pwa.mode() === 'prompt') {
            <button type="button" class="guide-install" (click)="installNow()">
              {{ 'Instalar ahora' | t }}
            </button>
            <p class="guide-or">{{ 'o hazlo a mano:' | t }}</p>
          }
          <ol class="guide-steps">
            <li>
              <span class="step-n">1</span>
              <div>
                <strong>{{ 'Abre la web en Chrome' | t }}</strong>
                <p>
                  {{ 'Si la has abierto desde Instagram o WhatsApp, toca' | t }} <b>⋮</b> {{ 'y elige' | t }}
                  <b>{{ '«Abrir en Chrome»' | t }}</b> {{ '(o en el navegador).' | t }}
                </p>
              </div>
            </li>
            <li>
              <span class="step-n">2</span>
              <div>
                <strong>{{ 'Toca el menú ⋮' | t }}</strong>
                <p>{{ 'Los tres puntos de arriba a la derecha.' | t }}</p>
              </div>
            </li>
            <li>
              <span class="step-n">3</span>
              <div>
                <strong>{{ 'Elige «Instalar aplicación»' | t }}</strong>
                <p>{{ 'En algunos móviles aparece como' | t }} <b>{{ '«Añadir a pantalla de inicio»' | t }}</b>.</p>
              </div>
            </li>
            <li>
              <span class="step-n">4</span>
              <div>
                <strong>{{ 'Confirma con «Instalar»' | t }}</strong>
                <p>{{ 'El icono de Offcut aparecerá en tu pantalla de inicio y en el cajón de apps.' | t }}</p>
              </div>
            </li>
          </ol>
          <p class="guide-note">
            <b>{{ 'Samsung Internet:' | t }}</b> {{ 'menú ≡ → «Añadir página a» → «Pantalla de inicio».' | t }}
          </p>
        }

        <p class="guide-note">
          {{ 'Los avisos de tus citas te llegan por Telegram, tengas o no la app instalada.' | t }}
        </p>
      </div>
    }
  `,
  styles: `
    .guide-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1100;
      background: rgba(24, 25, 28, 0.55);
      backdrop-filter: blur(3px);
      animation: fade 0.25s ease both;
    }

    .guide {
      position: fixed;
      left: 50%;
      top: 50%;
      z-index: 1101;
      width: min(520px, calc(100vw - 24px));
      max-height: calc(100dvh - 32px);
      overflow-y: auto;
      overscroll-behavior: contain;
      padding: 22px 22px 18px;
      border-radius: var(--radius-lg);
      background: var(--paper);
      color: var(--ink);
      box-shadow: 0 24px 60px rgba(24, 25, 28, 0.35);
      transform: translate(-50%, -50%);
      animation: pop 0.35s var(--ease) both;
      outline: none;
    }

    @keyframes fade {
      from { opacity: 0; }
    }

    @keyframes pop {
      from { opacity: 0; transform: translate(-50%, -46%); }
    }

    .guide-header {
      display: flex;
      align-items: center;
      gap: 14px;
      margin-bottom: 12px;
    }

    .guide-header img {
      flex: none;
      border-radius: 14px;
    }

    .guide-header > div {
      flex: 1;
      min-width: 0;
    }

    .guide-eyebrow {
      color: var(--gold-text);
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.14em;
      text-transform: uppercase;
    }

    h2 {
      margin: 2px 0 0;
      font-family: var(--font-display);
      font-size: 22px;
      font-weight: 500;
      line-height: 1.15;
    }

    .guide-close {
      flex: none;
      display: grid;
      place-items: center;
      width: 38px;
      height: 38px;
      border: 0;
      border-radius: 50%;
      background: var(--cream-deep);
      color: var(--ink);
      font-size: 15px;
      cursor: pointer;
    }

    .guide-intro {
      margin: 0 0 16px;
      color: var(--ink-soft);
      font-size: 14px;
    }

    .guide-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px;
      margin-bottom: 16px;
      padding: 4px;
      border-radius: var(--radius-pill);
      background: var(--cream-deep);
    }

    .guide-tabs button {
      min-height: 40px;
      border: 0;
      border-radius: var(--radius-pill);
      background: transparent;
      color: var(--ink-soft);
      font: inherit;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
    }

    .guide-tabs button.active {
      background: var(--ink);
      color: var(--paper);
    }

    .guide-steps {
      display: grid;
      gap: 12px;
      margin: 0 0 14px;
      padding: 0;
      list-style: none;
    }

    .guide-steps li {
      display: flex;
      gap: 12px;
      align-items: flex-start;
    }

    .step-n {
      flex: none;
      display: grid;
      place-items: center;
      width: 30px;
      height: 30px;
      border-radius: 50%;
      background: var(--gold-soft);
      color: var(--ink);
      font-size: 14px;
      font-weight: 800;
    }

    .guide-steps strong {
      display: block;
      font-size: 15px;
    }

    .guide-steps p {
      margin: 2px 0 0;
      color: var(--ink-soft);
      font-size: 13.5px;
      line-height: 1.5;
    }

    .inline-icon {
      width: 18px;
      height: 18px;
      margin-left: 2px;
      vertical-align: -3px;
      fill: none;
      stroke: #0a84ff;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    .guide-install {
      width: 100%;
      min-height: 48px;
      margin-bottom: 6px;
      border: 0;
      border-radius: var(--radius-pill);
      background: var(--ink);
      color: var(--paper);
      font: inherit;
      font-size: 15px;
      font-weight: 800;
      cursor: pointer;
    }

    .guide-or {
      margin: 0 0 10px;
      color: var(--muted);
      font-size: 13px;
      text-align: center;
    }

    .guide-note {
      margin: 0 0 6px;
      padding: 10px 12px;
      border-radius: var(--radius-sm);
      background: var(--cream);
      color: var(--ink-soft);
      font-size: 12.5px;
    }

    @media (max-width: 480px) {
      .guide {
        top: auto;
        bottom: 0;
        width: 100vw;
        max-height: 92dvh;
        padding-bottom: calc(18px + env(safe-area-inset-bottom));
        border-radius: var(--radius-lg) var(--radius-lg) 0 0;
        transform: translateX(-50%);
        animation-name: sheet;
      }

      @keyframes sheet {
        from { transform: translate(-50%, 30px); opacity: 0; }
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .guide,
      .guide-backdrop {
        animation: none;
      }
    }
  `,
})
export class InstallGuide {
  readonly pwa = inject(PwaInstall);
  readonly tab = signal<GuideTab>(this.pwa.platform === 'android' ? 'android' : 'ios');

  private readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');

  constructor() {
    // Al abrirse, el foco va a la ventana (teclado y lectores de pantalla)
    effect(() => {
      this.dialog()?.nativeElement.focus();
    });
  }

  @HostListener('document:keydown.escape')
  close(): void {
    this.pwa.guideOpen.set(false);
  }

  async installNow(): Promise<void> {
    if (await this.pwa.install()) {
      this.close();
    }
  }
}
