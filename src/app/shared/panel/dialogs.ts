import { ChangeDetectionStrategy, Component, Injectable, inject, signal } from '@angular/core';
import { TranslatePipe } from '../../core/i18n/i18n';
import { Modal } from './modal';

interface DialogOptions {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface PromptOptions extends DialogOptions {
  label: string;
  value?: string;
  maxLength?: number;
}

interface OpenDialog extends DialogOptions {
  input: { label: string; maxLength: number } | null;
  value: string;
  resolve: (value: string | null) => void;
}

/**
 * Preguntas al usuario dentro de los paneles, en lugar de `confirm()` y
 * `prompt()` del navegador. Las pinta `<app-dialog-host />`.
 */
@Injectable({ providedIn: 'root' })
export class Dialogs {
  readonly current = signal<OpenDialog | null>(null);

  async confirm(options: DialogOptions): Promise<boolean> {
    return (await this.open({ ...options, input: null, value: '' })) !== null;
  }

  /** Devuelve el texto escrito, o null si se cancela. */
  prompt({ label, value = '', maxLength = 100, ...options }: PromptOptions): Promise<string | null> {
    return this.open({ ...options, input: { label, maxLength }, value });
  }

  close(result: string | null): void {
    const dialog = this.current();
    this.current.set(null);
    dialog?.resolve(result);
  }

  private open(options: Omit<OpenDialog, 'resolve'>): Promise<string | null> {
    this.close(null);
    return new Promise((resolve) => this.current.set({ ...options, resolve }));
  }
}

@Component({
  selector: 'app-dialog-host',
  imports: [Modal, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (dialogs.current(); as dialog) {
      <dialog appModal class="modal modal-small" aria-labelledby="dialog-title" (dismissed)="dialogs.close(null)">
        <form (submit)="submit($event)">
          <h2 id="dialog-title">{{ dialog.title }}</h2>
          @if (dialog.message) {
            <p class="modal-message">{{ dialog.message }}</p>
          }
          @if (dialog.input; as input) {
            <label class="field">
              <span>{{ input.label }}</span>
              <input [value]="dialog.value" [maxLength]="input.maxLength" autofocus required />
            </label>
          }
          <div class="modal-actions">
            <button type="button" class="btn" (click)="dialogs.close(null)">
              {{ dialog.cancelLabel ?? ('Cancelar' | t) }}
            </button>
            <button type="submit" class="btn" [class.btn-primary]="!dialog.danger" [class.btn-danger-solid]="dialog.danger">
              {{ dialog.confirmLabel }}
            </button>
          </div>
        </form>
      </dialog>
    }
  `,
})
export class DialogHost {
  protected readonly dialogs = inject(Dialogs);

  protected submit(event: Event): void {
    event.preventDefault();
    const input = (event.target as HTMLFormElement).querySelector('input');
    this.dialogs.close(input?.value ?? '');
  }
}
