import { Component, computed, effect, input, signal } from '@angular/core';
import { formatPrice, roundMoney } from '../admin-stats';

export interface EvolutionPoint {
  /** Texto del eje */
  label: string;
  /** Texto completo, para la etiqueta flotante y la tabla */
  title: string;
  /** Comienzo del tramo (ms) */
  start: number;
  revenue: number;
  expenses: number;
}

/** Escala «limpia»: cinco divisiones como mucho, en 1, 2, 2,5 o 5 × 10ⁿ. */
function niceTicks(max: number): number[] {
  const top = Math.max(max, 1);
  const raw = top / 5;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * magnitude).find((n) => n >= raw)!;
  return Array.from({ length: Math.ceil(top / step) + 1 }, (_, i) => i * step);
}

/** Ingresos y gastos: acumulados (líneas) o por tramo (columnas). */
@Component({
  selector: 'app-evolucion-chart',
  templateUrl: './evolucion-chart.html',
  styleUrl: './evolucion-chart.css',
})
export class EvolucionChart {
  readonly points = input.required<EvolutionPoint[]>();
  /** Nombre del tramo: «día», «semana», «mes» */
  readonly unit = input('día');

  readonly mode = signal<'total' | 'each'>('total');
  readonly active = signal<number | null>(null);
  readonly formatPrice = formatPrice;

  readonly series = computed(() => {
    const total = this.mode() === 'total';
    let revenue = 0;
    let expenses = 0;
    return this.points().map((point) => {
      revenue = total ? roundMoney(revenue + point.revenue) : point.revenue;
      expenses = total ? roundMoney(expenses + point.expenses) : point.expenses;
      return { ...point, revenue, expenses };
    });
  });

  /** Los tramos que aún no han empezado no se dibujan (salvo que ya tengan datos). */
  readonly drawn = computed(() => {
    const now = Date.now();
    const last = this.points().reduce(
      (index, point, i) => (point.start <= now || point.revenue > 0 || point.expenses > 0 ? i : index),
      0,
    );
    return this.series().slice(0, last + 1);
  });

  readonly ticks = computed(() =>
    niceTicks(Math.max(0, ...this.series().flatMap((item) => [item.revenue, item.expenses]))),
  );
  readonly max = computed(() => this.ticks()[this.ticks().length - 1]);

  readonly revenueLine = computed(() => this.path('revenue'));
  readonly expensesLine = computed(() => this.path('expenses'));
  readonly revenueArea = computed(() => {
    const last = this.drawn().length - 1;
    return last < 0 ? '' : `${this.revenueLine()} L${this.x(last)} 100 L${this.x(0)} 100 Z`;
  });

  /** Punto resaltado: el que se señala o, si no, el último. */
  readonly markerIndex = computed(() => this.active() ?? this.drawn().length - 1);
  readonly marker = computed(() => this.drawn()[this.markerIndex()] ?? null);
  readonly activePoint = computed(() => {
    const index = this.active();
    return index === null ? null : (this.drawn()[index] ?? null);
  });

  readonly chartLabel = computed(() => {
    const last = this.drawn()[this.drawn().length - 1];
    return this.mode() === 'total' && last
      ? `Acumulado del periodo: ingresos ${formatPrice(last.revenue)}, gastos ${formatPrice(last.expenses)}. Usa las flechas para recorrerlo.`
      : `Ingresos y gastos por ${this.unit()}. Usa las flechas para recorrerlos.`;
  });

  constructor() {
    // Al cambiar de periodo, la etiqueta flotante ya no corresponde a ningún punto
    effect(() => {
      this.points();
      this.active.set(null);
    });
  }

  x(index: number): number {
    return ((index + 0.5) / this.points().length) * 100;
  }

  y(value: number): number {
    return 100 - (value / this.max()) * 100;
  }

  axis(value: number): string {
    return `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(value)} €`;
  }

  /** En el eje del mes: 1, 5, 10…; con muchas semanas, una de cada dos. */
  showLabel(index: number): boolean {
    const count = this.points().length;
    if (count > 20) return index === 0 || (index + 1) % 5 === 0;
    return count <= 12 || index % 2 === 0;
  }

  private path(key: 'revenue' | 'expenses'): string {
    return this.drawn()
      .map((item, i) => `${i ? 'L' : 'M'}${this.x(i).toFixed(3)} ${this.y(item[key]).toFixed(3)}`)
      .join(' ');
  }

  onMove(event: PointerEvent): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const index = Math.floor(((event.clientX - box.left) / box.width) * this.points().length);
    this.active.set(Math.min(Math.max(index, 0), this.drawn().length - 1));
  }

  onFocus(): void {
    if (this.active() === null) this.active.set(this.drawn().length - 1);
  }

  onKey(event: KeyboardEvent): void {
    const last = this.drawn().length - 1;
    const current = this.markerIndex();
    let next: number;
    if (event.key === 'ArrowLeft') next = current - 1;
    else if (event.key === 'ArrowRight') next = current + 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    else {
      if (event.key === 'Escape') this.active.set(null);
      return;
    }
    event.preventDefault();
    this.active.set(Math.min(Math.max(next, 0), last));
  }
}
