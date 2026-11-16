import { TranslatePipe } from '../../../core/i18n/i18n';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * Instrucciones para recibir el código de verificación por Telegram cuando el
 * teléfono aún no está vinculado al bot: se abre el enlace, se pulsa «Iniciar»
 * y se comparte el número; el bot envía entonces el código.
 */
@Component({
  selector: 'app-telegram-code',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="telegram-card">
      <div class="telegram-title">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M21.5 4.5 2.9 11.7c-1 .4-1 1.8.1 2.1l4.6 1.4 1.8 5.6c.3.9 1.4 1.1 2 .4l2.6-2.7 4.6 3.4c.8.6 1.9.1 2.1-.9l3-14.6c.2-1.2-.9-2.2-2.2-1.9Z" />
        </svg>
        <strong>{{ 'Recibe tu código por Telegram' | t }}</strong>
      </div>

      <ol>
        <li>{{ 'Abre el bot de OFFCUT con el botón de abajo.' | t }}</li>
        <li>{{ 'Pulsa' | t }} <b>{{ 'Iniciar' | t }}</b> {{ 'y después' | t }} <b>{{ 'Compartir mi número' | t }}</b>.</li>
        <li>{{ 'Te llegará el código: vuelve aquí e introdúcelo.' | t }}</li>
      </ol>

      <a class="telegram-button" [href]="link()" target="_blank" rel="noopener">
        {{ 'Abrir Telegram' | t }} <span aria-hidden="true">↗</span>
      </a>

      <p class="telegram-note">
        {{ 'Usa el mismo número que tienes en Telegram. Desde ese momento también te recordaremos ahí tus citas.' | t }}
      </p>
    </div>
  `,
  styles: `
    .telegram-card {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin: 0 0 18px;
      padding: 18px 20px;
      border: 1px solid var(--sand);
      border-radius: var(--radius);
      background: var(--paper);
      color: var(--ink);
      text-align: left;
    }

    .telegram-title {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 16px;
    }

    .telegram-title svg {
      width: 22px;
      height: 22px;
      flex: none;
      fill: none;
      stroke: var(--ink);
      stroke-width: 1.6;
      stroke-linejoin: round;
    }

    ol {
      margin: 0;
      padding-left: 20px;
      color: var(--ink-soft);
      font-size: 14px;
      line-height: 1.6;
    }

    .telegram-button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 46px;
      padding: 0 22px;
      border-radius: var(--radius-pill);
      background: var(--ink);
      color: var(--paper);
      font-weight: 700;
      text-decoration: none;
      transition: transform 0.2s var(--ease);
    }

    .telegram-button:hover {
      transform: translateY(-1px);
    }

    .telegram-note {
      margin: 0;
      color: var(--muted);
      font-size: 13px;
    }
  `,
})
export class TelegramCode {
  readonly link = input.required<string>();
}
