import { Icon } from '../../../shared/panel/icon';
import { Dialogs } from '../../../shared/panel/dialogs';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  BlockedSlot,
  ClosedPeriod,
  DayHours,
  SalonServiceApi,
} from '../../../core/services/salon-service';

const DAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

const FMT_DAY = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** Fila editable del horario semanal (horas en formato HH:mm para los <input type="time">). */
interface DayRow {
  dayOfWeek: number;
  name: string;
  morningStart: string;
  morningEnd: string;
  afternoonStart: string;
  afternoonEnd: string;
}

function hhmm(value: string | null): string {
  return value ? value.slice(0, 5) : '';
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Horario de la barbería: turnos de cada día de la semana, días cerrados
 * (festivos, vacaciones) y horas bloqueadas. Las reservas solo ofrecen horas
 * dentro de este horario.
 */
@Component({
  selector: 'app-admin-horario',
  imports: [Icon, FormsModule],
  templateUrl: './admin-horario.html',
  styleUrl: './admin-horario.css',
})
export class AdminHorario {
  private readonly dialogs = inject(Dialogs);
  private readonly api = inject(SalonServiceApi);

  readonly loading = signal(true);
  readonly error = signal('');
  readonly message = signal('');

  rows: DayRow[] = [];
  readonly savingHours = signal(false);

  readonly closures = signal<ClosedPeriod[]>([]);
  closureForm = { startDate: todayKey(), endDate: '', reason: '' };
  readonly savingClosure = signal(false);

  readonly blocked = signal<BlockedSlot[]>([]);
  blockForm = { date: todayKey(), start: '', end: '', reason: '' };
  readonly savingBlock = signal(false);

  readonly today = todayKey();

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.api.getAdminSchedule().subscribe({
      next: (schedule) => {
        this.rows = schedule.weeklyHours.map((day) => ({
          dayOfWeek: day.dayOfWeek,
          name: DAY_NAMES[day.dayOfWeek - 1],
          morningStart: hhmm(day.morningStart),
          morningEnd: hhmm(day.morningEnd),
          afternoonStart: hhmm(day.afternoonStart),
          afternoonEnd: hhmm(day.afternoonEnd),
        }));
        this.closures.set(schedule.closures);
        this.blocked.set(schedule.blockedSlots);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('No se ha podido cargar el horario.');
        this.loading.set(false);
      },
    });
  }

  isClosed(row: DayRow): boolean {
    return !row.morningStart && !row.morningEnd && !row.afternoonStart && !row.afternoonEnd;
  }

  clearShift(row: DayRow, shift: 'morning' | 'afternoon'): void {
    if (shift === 'morning') {
      row.morningStart = '';
      row.morningEnd = '';
    } else {
      row.afternoonStart = '';
      row.afternoonEnd = '';
    }
  }

  saveHours(): void {
    if (this.savingHours()) return;
    this.clearMessages();

    const days: DayHours[] = this.rows.map((row) => ({
      dayOfWeek: row.dayOfWeek,
      morningStart: row.morningStart || null,
      morningEnd: row.morningEnd || null,
      afternoonStart: row.afternoonStart || null,
      afternoonEnd: row.afternoonEnd || null,
    }));

    this.savingHours.set(true);
    this.api.updateWeeklyHours(days).subscribe({
      next: () => {
        this.savingHours.set(false);
        this.message.set('Horario guardado. Las reservas ya ofrecen solo estas horas.');
      },
      error: (error) => {
        this.savingHours.set(false);
        this.error.set(error.error?.message ?? 'No se ha podido guardar el horario.');
      },
    });
  }

  addClosure(): void {
    if (this.savingClosure()) return;
    this.clearMessages();
    const { startDate, endDate, reason } = this.closureForm;
    if (!startDate) {
      this.error.set('Indica el primer día de cierre.');
      return;
    }

    this.savingClosure.set(true);
    this.api.addClosure({ startDate, endDate: endDate || null, reason: reason.trim() || null }).subscribe({
      next: (created) => {
        this.savingClosure.set(false);
        this.closures.update((items) => [...items, created].sort((a, b) => a.startDate.localeCompare(b.startDate)));
        this.closureForm = { startDate: todayKey(), endDate: '', reason: '' };
        this.message.set('Días de cierre añadidos. Ya no se pueden reservar.');
      },
      error: (error) => {
        this.savingClosure.set(false);
        this.error.set(error.error?.message ?? 'No se han podido añadir los días de cierre.');
      },
    });
  }

  async deleteClosure(closure: ClosedPeriod): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      title: '¿Quitar el cierre?',
      message: `Se podrá volver a reservar: ${this.closureLabel(closure)}.`,
      confirmLabel: 'Quitar cierre',
    });
    if (!confirmed) return;
    this.api.deleteClosure(closure.id).subscribe({
      next: () => this.closures.update((items) => items.filter((c) => c.id !== closure.id)),
      error: (error) => this.error.set(error.error?.message ?? 'No se ha podido quitar el cierre.'),
    });
  }

  addBlock(): void {
    if (this.savingBlock()) return;
    this.clearMessages();
    const { date, start, end, reason } = this.blockForm;
    if (!date || !start || !end) {
      this.error.set('Indica el día y las horas de inicio y fin.');
      return;
    }

    this.savingBlock.set(true);
    this.api
      .addBlockedSlot({ startTime: `${date}T${start}:00`, endTime: `${date}T${end}:00`, reason: reason.trim() || null })
      .subscribe({
        next: (created) => {
          this.savingBlock.set(false);
          this.blocked.update((items) => [...items, created].sort((a, b) => a.startTime.localeCompare(b.startTime)));
          this.blockForm = { date, start: '', end: '', reason: '' };
          this.message.set('Horas bloqueadas. Ya no aparecen al reservar.');
        },
        error: (error) => {
          this.savingBlock.set(false);
          this.error.set(error.error?.message ?? 'No se han podido bloquear las horas.');
        },
      });
  }

  async deleteBlock(slot: BlockedSlot): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      title: '¿Desbloquear la hora?',
      message: `Se podrá volver a reservar: ${this.blockLabel(slot)}.`,
      confirmLabel: 'Desbloquear',
    });
    if (!confirmed) return;
    this.api.deleteBlockedSlot(slot.id).subscribe({
      next: () => this.blocked.update((items) => items.filter((b) => b.id !== slot.id)),
      error: (error) => this.error.set(error.error?.message ?? 'No se ha podido desbloquear.'),
    });
  }

  closureLabel(closure: ClosedPeriod): string {
    const start = FMT_DAY.format(new Date(`${closure.startDate}T12:00:00`));
    if (closure.startDate === closure.endDate) return start;
    return `del ${start} al ${FMT_DAY.format(new Date(`${closure.endDate}T12:00:00`))}`;
  }

  blockLabel(slot: BlockedSlot): string {
    return `${FMT_DAY.format(new Date(slot.startTime))}, de ${slot.startTime.slice(11, 16)} a ${slot.endTime.slice(11, 16)}`;
  }

  private clearMessages(): void {
    this.error.set('');
    this.message.set('');
  }
}
