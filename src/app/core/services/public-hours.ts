import { Injectable, computed, inject, signal } from '@angular/core';
import { DayHours, SalonServiceApi } from './salon-service';
import { I18n } from '../i18n/i18n';
import {
  OPENING_RANGES,
  OpenStatus,
  OpeningRanges,
  SALON_INFO,
  salonOpenStatus,
} from '../config/salon-info';

const DAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

export interface HoursRow {
  days: string;
  time: string;
}

/**
 * Horario que se muestra en la web pública (Contacto, pie de página y el «Abierto
 * ahora» de la portada). Sale del servidor, donde lo edita el administrador; hasta
 * que llega se usa el de salon-info.ts.
 */
@Injectable({ providedIn: 'root' })
export class PublicHours {
  private readonly api = inject(SalonServiceApi);
  private readonly i18n = inject(I18n);
  private loaded = false;

  private readonly ranges = signal<OpeningRanges>(OPENING_RANGES);
  private readonly week = signal<DayHours[] | null>(null);
  private readonly closedToday = signal<string | null>(null);
  private readonly now = signal(new Date());

  /** Filas para mostrar, agrupando días seguidos con el mismo horario. */
  readonly rows = computed<HoursRow[]>(() => {
    const week = this.week();
    const t = (text: string, params?: Record<string, string>) => this.i18n.t(text, params);
    if (!week) return SALON_INFO.hours.map((row) => ({ days: t(row.days), time: t(row.time) }));

    const rows: { from: number; to: number; time: string }[] = [];
    for (const day of [...week].sort((a, b) => a.dayOfWeek - b.dayOfWeek)) {
      const time = describe(day);
      const last = rows[rows.length - 1];
      if (last && last.time === time && last.to === day.dayOfWeek - 1) {
        last.to = day.dayOfWeek;
      } else {
        rows.push({ from: day.dayOfWeek, to: day.dayOfWeek, time });
      }
    }
    return rows.map((row) => {
      const from = t(DAY_NAMES[row.from - 1]);
      if (row.from === row.to) return { days: from, time: t(row.time) };
      // «Lunes a viernes» / «De dilluns a divendres»: mayúscula solo al principio
      const range = t(row.to === row.from + 1 ? '{from} y {to}' : '{from} a {to}', {
        from: from.toLowerCase(),
        to: t(DAY_NAMES[row.to - 1]).toLowerCase(),
      });
      return {
        days: range.charAt(0).toUpperCase() + range.slice(1),
        time: t(row.time),
      };
    });
  });

  readonly openStatus = computed<OpenStatus>(() => {
    const reason = this.closedToday();
    if (reason !== null) {
      const closed = this.i18n.t('Hoy cerrado');
      return { open: false, label: reason ? `${closed} · ${reason}` : closed };
    }
    return salonOpenStatus(this.now(), this.ranges(), (text, params) => this.i18n.t(text, params));
  });

  /** Pide el horario al servidor (una vez por visita). */
  load(): void {
    if (this.loaded || typeof window === 'undefined') return;
    this.loaded = true;

    this.api.getWeekSchedule().subscribe({
      next: (week) => {
        this.week.set(week);
        this.ranges.set(toRanges(week));
      },
      error: () => undefined, // Se queda el horario de respaldo
    });

    const today = new Date();
    const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    this.api.getDaySchedule(key).subscribe({
      next: (day) => {
        // Cerrado por festivo o vacaciones (no por ser un día que nunca abre)
        if (day.holiday) this.closedToday.set(day.closedReason ?? '');
      },
      error: () => undefined,
    });

    // El estado «abierto / cerrado» se actualiza cada minuto
    setInterval(() => this.now.set(new Date()), 60_000);
  }
}

function hhmm(time: string | null): string {
  return time ? time.slice(0, 5) : '';
}

function describe(day: DayHours): string {
  const shifts: string[] = [];
  if (day.morningStart && day.morningEnd) shifts.push(`${hhmm(day.morningStart)} – ${hhmm(day.morningEnd)}`);
  if (day.afternoonStart && day.afternoonEnd) shifts.push(`${hhmm(day.afternoonStart)} – ${hhmm(day.afternoonEnd)}`);
  return shifts.length ? shifts.join(' · ') : 'Cerrado';
}

/** Del horario del servidor (1 = lunes … 7 = domingo) al formato de salonOpenStatus (0 = domingo). */
function toRanges(week: DayHours[]): OpeningRanges {
  const ranges: OpeningRanges = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  for (const day of week) {
    const jsDay = day.dayOfWeek % 7;
    if (day.morningStart && day.morningEnd) ranges[jsDay].push([hhmm(day.morningStart), hhmm(day.morningEnd)]);
    if (day.afternoonStart && day.afternoonEnd) ranges[jsDay].push([hhmm(day.afternoonStart), hhmm(day.afternoonEnd)]);
  }
  return ranges;
}
