import { AppointmentResponse } from '../../core/services/salon-service';

/*
 * Criterios comunes de las estadísticas del panel de administración.
 *
 * - Una cita cuenta como ingreso cuando está COMPLETADA. El backend la marca
 *   así automáticamente a las 00:00, al terminar el día de la cita (salvo que se
 *   haya cancelado antes).
 * - El periodo se aplica sobre la fecha de la cita (startTime), no sobre la
 *   fecha en la que se hizo la reserva.
 * - Las citas pendientes o confirmadas del periodo son solo una previsión.
 */

export type StatisticsPeriod = 'week' | 'month' | 'quarter' | 'year';

export interface PeriodRange {
  start: Date;
  /** Exclusivo. */
  end: Date;
}

export interface PeriodBucket {
  label: string;
  start: number;
  end: number;
}

export const PERIOD_LABELS: Record<StatisticsPeriod, string> = {
  week: 'Esta semana',
  month: 'Este mes',
  quarter: 'Este trimestre',
  year: 'Este año',
};

export function periodRange(period: StatisticsPeriod, reference = new Date()): PeriodRange {
  const start = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate());

  if (period === 'week') {
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  } else if (period === 'month') {
    start.setDate(1);
  } else if (period === 'quarter') {
    start.setMonth(Math.floor(start.getMonth() / 3) * 3, 1);
  } else {
    start.setMonth(0, 1);
  }

  const end = new Date(start);

  if (period === 'week') {
    end.setDate(end.getDate() + 7);
  } else if (period === 'month') {
    end.setMonth(end.getMonth() + 1);
  } else if (period === 'quarter') {
    end.setMonth(end.getMonth() + 3);
  } else {
    end.setFullYear(end.getFullYear() + 1);
  }

  return { start, end };
}

export function periodBuckets(period: StatisticsPeriod, range: PeriodRange): PeriodBucket[] {
  const buckets: PeriodBucket[] = [];
  const { start } = range;

  if (period === 'week' || period === 'month') {
    const days =
      period === 'week' ? 7 : new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();

    for (let i = 0; i < days; i++) {
      const dayStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const dayEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i + 1);

      buckets.push({
        label:
          period === 'week'
            ? new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric' }).format(dayStart)
            : String(i + 1),
        start: dayStart.getTime(),
        end: dayEnd.getTime(),
      });
    }

    return buckets;
  }

  const months = period === 'quarter' ? 3 : 12;

  for (let i = 0; i < months; i++) {
    const monthStart = new Date(start.getFullYear(), start.getMonth() + i, 1);
    const monthEnd = new Date(start.getFullYear(), start.getMonth() + i + 1, 1);

    buckets.push({
      label: new Intl.DateTimeFormat('es-ES', { month: 'short' }).format(monthStart),
      start: monthStart.getTime(),
      end: monthEnd.getTime(),
    });
  }

  return buckets;
}

export function appointmentTime(appointment: AppointmentResponse): number {
  return new Date(appointment.startTime).getTime();
}

export function isInRange(appointment: AppointmentResponse, range: PeriodRange): boolean {
  const time = appointmentTime(appointment);
  return Number.isFinite(time) && time >= range.start.getTime() && time < range.end.getTime();
}

export function priceOf(appointment: AppointmentResponse): number {
  const value = Number(appointment.totalPrice);
  return Number.isFinite(value) ? value : 0;
}

export function isActive(appointment: AppointmentResponse): boolean {
  return appointment.status === 'PENDING' || appointment.status === 'CONFIRMED';
}

export function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatPrice(price: number): string {
  const amount = Number(price);

  return new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: 'EUR',
  }).format(Number.isFinite(amount) ? amount : 0);
}
