import { Directive, ElementRef, OnDestroy, afterNextRender, inject, output } from '@angular/core';

/**
 * Ventana modal con el <dialog> del navegador: atrapa el foco, se cierra con
 * Escape o pulsando fuera y siempre queda por encima de la página.
 *
 *   @if (abierta) {
 *     <dialog appModal (dismissed)="abierta = false">…</dialog>
 *   }
 */
@Directive({
  selector: 'dialog[appModal]',
  host: {
    '(cancel)': 'onCancel($event)',
    '(mousedown)': 'onPointer($event)',
  },
})
export class Modal implements OnDestroy {
  private readonly element = inject<ElementRef<HTMLDialogElement>>(ElementRef).nativeElement;

  readonly dismissed = output<void>();

  constructor() {
    afterNextRender(() => {
      if (!this.element.open) this.element.showModal?.();
    });
  }

  onCancel(event: Event): void {
    // El evento también llega desde un <input type="file"> de dentro
    if (event.target !== this.element) return;
    // Quien abre la ventana decide cerrarla (la quita del @if)
    event.preventDefault();
    this.dismissed.emit();
  }

  onPointer(event: MouseEvent): void {
    if (event.target !== this.element) return;
    const box = this.element.getBoundingClientRect();
    const inside =
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom;
    if (!inside) this.dismissed.emit();
  }

  ngOnDestroy(): void {
    if (this.element.open) this.element.close?.();
  }
}
