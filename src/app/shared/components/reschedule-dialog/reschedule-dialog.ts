import { I18n, TranslatePipe } from '../../../core/i18n/i18n';
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { forkJoin } from 'rxjs';
import {
  AppointmentResponse,
  DaySchedule,
  OccupiedSlot,
  freeStartTimes,
  SalonServiceApi,
} from '../../../core/services/salon-service';



function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * Ventana para cambiar la fecha y hora de una cita. Muestra los huecos libres del
 * día elegido (como al reservar), sin contar la propia cita como ocupada.
 * La usan el panel del cliente y el calendario del administrador.
 */
@Component({
  selector: 'app-reschedule-dialog',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rs-backdrop" (click)="closed.emit()"></div>
    <section class="rs" role="dialog" aria-modal="true" aria-labelledby="rs-title">
      <header class="rs-header">
        <div>
          <span class="rs-eyebrow">{{ 'Cambiar hora' | t }}</span>
          <h2 id="rs-title">{{ appointment().serviceName | t }}</h2>
          <p>{{ 'Ahora:' | t }} {{ currentLabel() }}</p>
        </div>
        <button type="button" class="rs-close" (click)="closed.emit()" [attr.aria-label]="'Cerrar' | t">✕</button>
      </header>

      <label class="rs-field">
        <span>{{ 'Nuevo día' | t }}</span>
        <input type="date" [min]="today" [value]="date()" (change)="changeDate($any($event.target).value)" />
      </label>

      <div class="rs-slots" aria-live="polite">
        @if (loading()) {
          <p class="rs-hint">{{ 'Buscando huecos libres…' | t }}</p>
        } @else if (loadError()) {
          <p class="rs-error">{{ loadError() | t }}</p>
        } @else if (closedMessage()) {
          <p class="rs-hint">{{ closedMessage() | t }} {{ 'Prueba con otro.' | t }}</p>
        } @else if (times().length === 0) {
          <p class="rs-hint">{{ 'No quedan huecos libres este día. Prueba con otro.' | t }}</p>
        } @else {
          @for (time of times(); track time) {
            <button
              type="button"
              class="rs-slot"
              [class.selected]="selected() === time"
              [class.current]="isCurrent(time)"
              [disabled]="isCurrent(time)"
              (click)="selected.set(time)"
            >
              {{ time }}
            </button>
          }
        }
      </div>

      @if (error()) {
        <p class="rs-error" role="alert">{{ error() | t }}</p>
      }

      <div class="rs-actions">
        <button type="button" class="rs-secondary" (click)="closed.emit()">{{ 'Cancelar' | t }}</button>
        <button type="button" class="rs-primary" [disabled]="!selected() || saving()" (click)="save()">
          {{ saving() ? ('Guardando…' | t) : selected() ? ('Mover a las {time}' | t: { time: selected() }) : ('Elige una hora' | t) }}
        </button>
      </div>
    </section>
  `,
  styles: `
    .rs-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1200;
      background: rgba(24, 25, 28, 0.5);
    }

    .rs {
      position: fixed;
      left: 50%;
      top: 50%;
      z-index: 1201;
      width: min(520px, calc(100vw - 24px));
      max-height: calc(100dvh - 32px);
      overflow-y: auto;
      padding: 22px;
      border-radius: 22px;
      background: var(--paper);
      color: var(--ink);
      box-shadow: 0 24px 60px rgba(24, 25, 28, 0.35);
      transform: translate(-50%, -50%);
      font-family: var(--font-body);
    }

    .rs-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;
    }

    .rs-eyebrow {
      color: var(--gold-text);
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.14em;
      text-transform: uppercase;
    }

    h2 {
      margin: 2px 0 2px;
      font-family: var(--font-display);
      font-size: 21px;
      font-weight: 500;
    }

    .rs-header p {
      margin: 0;
      color: var(--muted);
      font-size: 13px;
    }

    .rs-close {
      flex: none;
      width: 36px;
      height: 36px;
      border: 0;
      border-radius: 50%;
      background: var(--cream-deep);
      color: var(--ink);
      cursor: pointer;
    }

    .rs-field {
      display: grid;
      gap: 4px;
      margin-bottom: 14px;
      font-size: 12px;
      font-weight: 700;
    }

    .rs-field input {
      min-height: 44px;
      padding: 0 12px;
      border: 1px solid var(--sand);
      border-radius: 12px;
      background: #fff;
      color: var(--ink);
      font: inherit;
      font-size: 15px;
    }

    .rs-slots {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(82px, 1fr));
      gap: 8px;
      min-height: 60px;
      margin-bottom: 12px;
    }

    .rs-slots > p {
      grid-column: 1 / -1;
    }

    .rs-slot {
      min-height: 42px;
      border: 1px solid var(--sand);
      border-radius: 12px;
      background: #fff;
      color: var(--ink);
      font: inherit;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
    }

    .rs-slot.selected {
      border-color: var(--ink);
      background: var(--ink);
      color: var(--paper);
    }

    .rs-slot.current {
      opacity: 0.45;
      text-decoration: line-through;
      cursor: default;
    }

    .rs-hint,
    .rs-error {
      margin: 0 0 10px;
      font-size: 13px;
    }

    .rs-hint {
      color: var(--muted);
    }

    .rs-error {
      color: var(--danger);
    }

    .rs-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }

    .rs-actions button {
      min-height: 44px;
      padding: 0 18px;
      border-radius: 999px;
      font: inherit;
      font-size: 14px;
      font-weight: 800;
      cursor: pointer;
    }

    .rs-secondary {
      border: 1px solid var(--sand);
      background: transparent;
      color: var(--ink);
    }

    .rs-primary {
      border: 0;
      background: var(--ink);
      color: var(--paper);
    }

    .rs-primary:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    @media (max-width: 480px) {
      .rs {
        top: auto;
        bottom: 0;
        width: 100vw;
        padding-bottom: calc(22px + env(safe-area-inset-bottom));
        border-radius: 22px 22px 0 0;
        transform: translateX(-50%);
      }
    }
  `,
})
export class RescheduleDialog implements OnInit {
  private readonly api = inject(SalonServiceApi);
  private readonly i18n = inject(I18n);

  readonly appointment = input.required<AppointmentResponse>();
  readonly rescheduled = output<AppointmentResponse>();
  readonly closed = output<void>();

  readonly today = dateKey(new Date());
  readonly date = signal(this.today);
  readonly occupied = signal<OccupiedSlot[]>([]);
  readonly schedule = signal<DaySchedule | null>(null);
  readonly loading = signal(false);
  readonly loadError = signal('');
  readonly selected = signal<string | null>(null);
  readonly saving = signal(false);
  readonly error = signal('');

  readonly currentLabel = computed(() => {
    const start = new Date(this.appointment().startTime);
    const time = this.appointment().startTime.slice(11, 16);
    const day = start.toLocaleDateString(this.i18n.intlLocale(), {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
    return this.i18n.t('{day} a las {time}', { day, time });
  });

  /** Huecos libres del día para la duración de esta cita. */
  readonly times = computed(() => {
    const appointment = this.appointment();
    const day = this.date();
    const duration = Math.max(
      5,
      Math.round(
        (new Date(appointment.endTime).getTime() - new Date(appointment.startTime).getTime()) / 60_000,
      ),
    );
    // La propia cita no cuenta como ocupada
    const others = this.occupied().filter(
      (slot) => !(slot.startTime.slice(0, 16) === appointment.startTime.slice(0, 16)),
    );
    return freeStartTimes(day, this.schedule(), duration, others);
  });

  readonly closedMessage = computed(() => {
    const schedule = this.schedule();
    if (!schedule?.closed) return '';
    return schedule.closedReason
      ? this.i18n.t('Ese día la barbería está cerrada ({reason}).', { reason: schedule.closedReason })
      : this.i18n.t('Ese día la barbería no abre.');
  });

  ngOnInit(): void {
    const current = this.appointment().startTime.slice(0, 10);
    this.date.set(current >= this.today ? current : this.today);
    this.loadAvailability();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closed.emit();
  }

  isCurrent(time: string): boolean {
    return `${this.date()}T${time}` === this.appointment().startTime.slice(0, 16);
  }

  changeDate(value: string): void {
    if (!value) return;
    this.date.set(value);
    this.selected.set(null);
    this.error.set('');
    this.loadAvailability();
  }

  save(): void {
    const time = this.selected();
    if (!time || this.saving()) return;

    this.saving.set(true);
    this.error.set('');

    this.api.rescheduleAppointment(this.appointment().id, `${this.date()}T${time}:00`).subscribe({
      next: (updated) => {
        this.saving.set(false);
        this.rescheduled.emit(updated);
      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        this.error.set(
          error.error?.message ??
            (error.status === 409
              ? 'Ese horario acaba de ocuparse. Elige otra hora.'
              : 'No se ha podido cambiar la hora. Inténtalo de nuevo.'),
        );
        if (error.status === 409) this.loadAvailability();
      },
    });
  }

  private loadAvailability(): void {
    this.loading.set(true);
    this.loadError.set('');
    forkJoin({
      slots: this.api.getAvailability(this.date()),
      schedule: this.api.getDaySchedule(this.date()),
    }).subscribe({
      next: ({ slots, schedule }) => {
        this.occupied.set(slots ?? []);
        this.schedule.set(schedule);
        this.loading.set(false);
      },
      error: () => {
        this.loadError.set('No se han podido consultar los horarios.');
        this.loading.set(false);
      },
    });
  }
}
