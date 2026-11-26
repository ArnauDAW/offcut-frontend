import { Icon } from '../../../shared/panel/icon';
import { Dialogs } from '../../../shared/panel/dialogs';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { EvolucionChart, EvolutionPoint } from './evolucion-chart';
import {
  AppointmentResponse,
  Expense,
  ExpenseCategory,
  ExpenseRequest,
  PaymentMethod,
  RecurringExpense,
  RecurringExpenseRequest,
  SalonServiceApi,
} from '../../../core/services/salon-service';
import {
  PeriodRange,
  StatisticsPeriod,
  formatPrice,
  isActive,
  isInRange,
  periodRange,
  priceOf,
  roundMoney,
  toDateKey,
} from '../admin-stats';

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  RENT: 'Alquiler',
  SUPPLIES: 'Suministros (luz, agua, internet)',
  PRODUCTS: 'Productos de barbería',
  SALARIES: 'Personal',
  TAXES: 'Impuestos y gestoría',
  EQUIPMENT: 'Equipamiento',
  MARKETING: 'Publicidad',
  OTHER: 'Otros',
};

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  BIZUM: 'Bizum',
  ONLINE: 'En la web',
};

/** Periodo de Finanzas: uno de los habituales o unas fechas elegidas a mano. */
type FinancePeriod = StatisticsPeriod | 'custom';

const PERIOD_NAMES: Record<FinancePeriod, string> = {
  week: 'semana',
  month: 'mes',
  quarter: 'trimestre',
  year: 'año',
  custom: 'fechas elegidas',
};

const FMT_DAY = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const FMT_DAY_MONTH = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
const FMT_FULL_DAY = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const FMT_WEEKDAY = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric' });
const FMT_MONTH = new Intl.DateTimeFormat('es-ES', { month: 'short' });
const FMT_FULL_MONTH = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' });

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Las citas del panel llegan hasta hace 13 meses; para lo anterior se pide el historial. */
const HISTORY_MONTHS = 6;

const GOAL_STORAGE_KEY = 'offcut_finance_goals';

/** Los últimos `count` trimestres (el actual primero), para exportar a la gestoría. */
function lastQuarters(count: number): { key: string; label: string; start: Date; end: Date }[] {
  const now = new Date();
  let year = now.getFullYear();
  let quarter = Math.floor(now.getMonth() / 3);
  const result = [];
  for (let i = 0; i < count; i++) {
    const start = new Date(year, quarter * 3, 1);
    const end = new Date(year, quarter * 3 + 3, 1);
    result.push({
      key: `${year}-T${quarter + 1}`,
      label: `${quarter + 1}.º trimestre ${year}${i === 0 ? ' (en curso)' : ''}`,
      start,
      end,
    });
    quarter--;
    if (quarter < 0) {
      quarter = 3;
      year--;
    }
  }
  return result;
}

/** Activos primero y, dentro de cada grupo, por orden alfabético. */
function byActiveThenConcept(a: RecurringExpense, b: RecurringExpense): number {
  return Number(b.active) - Number(a.active) || a.concept.localeCompare(b.concept, 'es');
}

@Component({
  selector: 'app-admin-finanzas',
  imports: [FormsModule, DecimalPipe, NgTemplateOutlet, Icon, EvolucionChart],
  templateUrl: './admin-finanzas.html',
  styleUrl: './admin-finanzas.css',
})
export class AdminFinanzas {
  private readonly dialogs = inject(Dialogs);
  readonly tab = signal<'resumen' | 'cobros' | 'gastos' | 'gestoria'>('resumen');
  private readonly api = inject(SalonServiceApi);

  readonly appointments = input<AppointmentResponse[]>([]);
  readonly loading = input(false);
  readonly appointmentUpdated = output<AppointmentResponse>();

  readonly formatPrice = formatPrice;
  readonly categoryOptions = Object.entries(EXPENSE_CATEGORY_LABELS) as [ExpenseCategory, string][];
  readonly categoryLabels = EXPENSE_CATEGORY_LABELS;

  readonly period = signal<FinancePeriod>('month');
  /** Un día del periodo que se está viendo: con las flechas se mueve atrás o adelante. */
  private readonly anchor = signal(new Date());
  readonly customFrom = signal('');
  readonly customTo = signal('');
  readonly todayKey = toDateKey(new Date());

  readonly periodName = computed(() => PERIOD_NAMES[this.period()]);

  readonly range = computed<PeriodRange>(() => {
    const period = this.period();
    if (period !== 'custom') return periodRange(period, this.anchor());
    const day = (key: string, extra = 0) => {
      const [year, month, date] = key.split('-').map(Number);
      return new Date(year, month - 1, date + extra);
    };
    return { start: day(this.customFrom()), end: day(this.customTo(), 1) };
  });

  readonly rangeText = computed(() => {
    const { start, end } = this.range();
    return `${FMT_DAY.format(start)} – ${FMT_DAY.format(new Date(end.getTime() - 1))}`;
  });

  /** Nombre del periodo que se está viendo: «Octubre de 2026», «3.er trimestre de 2026»… */
  readonly periodTitle = computed(() => {
    const { start, end } = this.range();
    const last = new Date(end.getTime() - 1);
    switch (this.period()) {
      case 'month':
        return capitalize(FMT_FULL_MONTH.format(start));
      case 'quarter': {
        const quarter = Math.floor(start.getMonth() / 3) + 1;
        return `${quarter}.${quarter === 1 || quarter === 3 ? 'er' : 'º'} trimestre de ${start.getFullYear()}`;
      }
      case 'year':
        return String(start.getFullYear());
      default:
        return `${FMT_DAY_MONTH.format(start)} – ${FMT_DAY.format(last)}`;
    }
  });

  readonly isCurrent = computed(() => {
    const now = new Date();
    return now >= this.range().start && now < this.range().end;
  });

  /** Se puede ir un periodo más allá del actual, para ver lo ya reservado. */
  readonly canGoForward = computed(() => this.range().start <= new Date());

  // HISTORIAL (citas de hace más de 13 meses; solo se pide si hace falta)
  private readonly history = signal<AppointmentResponse[] | null>(null);
  readonly loadingHistory = signal(false);
  readonly historyError = signal(false);

  /** Las del panel, que son las más recientes, y las antiguas del historial. */
  private readonly allAppointments = computed(() => {
    const history = this.history();
    if (!history) return this.appointments();
    const current = new Set(this.appointments().map((item) => item.id));
    return [...history.filter((item) => !current.has(item.id)), ...this.appointments()];
  });

  // GASTOS
  readonly expenses = signal<Expense[]>([]);
  readonly loadingExpenses = signal(false);
  readonly expensesError = signal('');
  readonly expenseMessage = signal('');
  readonly savingExpense = signal(false);
  editingExpenseId: number | null = null;
  expenseForm = this.emptyExpenseForm();

  // GASTOS FIJOS MENSUALES
  readonly recurring = signal<RecurringExpense[]>([]);
  readonly recurringError = signal('');
  readonly recurringMessage = signal('');
  readonly savingRecurring = signal(false);
  editingRecurringId: number | null = null;
  recurringForm = this.emptyRecurringForm();

  // COBROS
  readonly processingPaymentId = signal<number | null>(null);
  readonly paymentError = signal('');

  // OBJETIVO
  readonly goals = signal<Partial<Record<StatisticsPeriod, number>>>(this.readGoals());
  readonly goal = computed(() => {
    const period = this.period();
    return period === 'custom' ? 0 : (this.goals()[period] ?? 0);
  });

  // ESTADÍSTICAS

  readonly periodAppointments = computed(() => {
    const range = this.range();
    return this.allAppointments().filter((appointment) => isInRange(appointment, range));
  });

  readonly completed = computed(() =>
    this.periodAppointments()
      .filter((appointment) => appointment.status === 'COMPLETED')
      .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()),
  );

  /**
   * Citas pagadas por la web que no se hicieron: lo que se queda la barbería
   * (el recargo si el cliente canceló, o todo si no se presentó).
   */
  readonly kept = computed(() =>
    roundMoney(this.periodAppointments().reduce((sum, item) => sum + Number(item.keptAmount ?? 0), 0)),
  );

  readonly revenue = computed(() =>
    roundMoney(this.completed().reduce((sum, item) => sum + priceOf(item), 0) + this.kept()),
  );

  readonly forecast = computed(() =>
    roundMoney(
      this.periodAppointments()
        .filter(isActive)
        .reduce((sum, item) => sum + priceOf(item), 0),
    ),
  );

  readonly forecastCount = computed(() => this.periodAppointments().filter(isActive).length);

  readonly cancelledCount = computed(
    () => this.periodAppointments().filter((item) => item.status === 'CANCELLED').length,
  );

  readonly noShowCount = computed(
    () => this.periodAppointments().filter((item) => item.status === 'NO_SHOW').length,
  );

  readonly averageTicket = computed(() =>
    this.completed().length ? roundMoney(this.revenue() / this.completed().length) : 0,
  );

  readonly expensesTotal = computed(() =>
    roundMoney(this.expenses().reduce((sum, item) => sum + Number(item.amount || 0), 0)),
  );

  readonly netProfit = computed(() => roundMoney(this.revenue() - this.expensesTotal()));

  readonly margin = computed(() =>
    this.revenue() > 0 ? (this.netProfit() / this.revenue()) * 100 : 0,
  );

  readonly registeredPayments = computed(() =>
    roundMoney(
      this.completed()
        .filter((item) => item.paymentMethod)
        .reduce((sum, item) => sum + priceOf(item), 0),
    ),
  );

  readonly unregistered = computed(() => this.completed().filter((item) => !item.paymentMethod));

  readonly paymentBreakdown = computed(() => {
    const totals = new Map<string, { label: string; amount: number; count: number }>();

    for (const method of ['CASH', 'CARD', 'BIZUM', 'ONLINE'] as PaymentMethod[]) {
      totals.set(method, { label: PAYMENT_LABELS[method], amount: 0, count: 0 });
    }
    totals.set('NONE', { label: 'Sin registrar', amount: 0, count: 0 });

    for (const item of this.completed()) {
      const entry = totals.get(item.paymentMethod ?? 'NONE')!;
      entry.amount += priceOf(item);
      entry.count++;
    }

    const revenue = this.revenue();

    return [...totals.values()].map((entry) => ({
      ...entry,
      amount: roundMoney(entry.amount),
      share: revenue > 0 ? (entry.amount / revenue) * 100 : 0,
    }));
  });

  readonly serviceBreakdown = computed(() => {
    const totals = new Map<string, { name: string; amount: number; count: number }>();

    for (const item of this.completed()) {
      const entry = totals.get(item.serviceName) ?? { name: item.serviceName, amount: 0, count: 0 };
      entry.amount += priceOf(item);
      entry.count++;
      totals.set(item.serviceName, entry);
    }

    return [...totals.values()]
      .map((entry) => ({ ...entry, amount: roundMoney(entry.amount) }))
      .sort((a, b) => b.amount - a.amount);
  });

  /**
   * Clientes con alguna cita completada en el periodo: nuevos (su primera cita
   * completada cae en el periodo) o recurrentes (ya habían venido antes).
   * Se basa en las citas cargadas en el panel (los últimos 13 meses).
   */
  readonly clientMix = computed(() => {
    const range = this.range();
    const firstVisit = new Map<number, number>();
    for (const item of this.allAppointments()) {
      if (item.status !== 'COMPLETED') continue;
      const time = new Date(item.startTime).getTime();
      const current = firstVisit.get(item.clientId);
      if (current === undefined || time < current) firstVisit.set(item.clientId, time);
    }

    const inPeriod = new Set(this.completed().map((item) => item.clientId));
    let newClients = 0;
    for (const clientId of inPeriod) {
      if ((firstVisit.get(clientId) ?? 0) >= range.start.getTime()) newClients++;
    }
    return { newClients, returning: inPeriod.size - newClients };
  });

  /** Porcentaje de citas cerradas (completadas o no presentadas) en las que no vino. */
  readonly noShowStats = computed(() => {
    const closed = this.periodAppointments().filter(
      (item) => item.status === 'COMPLETED' || item.status === 'NO_SHOW',
    );
    const noShows = closed.filter((item) => item.status === 'NO_SHOW').length;
    return {
      total: closed.length,
      noShows,
      rate: closed.length === 0 ? 0 : Math.round((noShows / closed.length) * 1000) / 10,
    };
  });

  /**
   * Citas no canceladas por día de la semana y hora de inicio. Las columnas son las
   * horas habituales (no horas en punto: en algunas caben dos citas y saldrían el
   * doble de cargadas); una cita a otra hora cuenta en la columna más cercana.
   */
  readonly demand = computed(() => {
    const names = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
    const minutesOf = (time: string) => Number(time.substring(0, 2)) * 60 + Number(time.substring(3, 5));
    const items = this.periodAppointments().filter((item) => item.status !== 'CANCELLED');

    const byTime = new Map<string, number>();
    for (const item of items) {
      const time = item.startTime.substring(11, 16);
      byTime.set(time, (byTime.get(time) ?? 0) + 1);
    }

    const ranked = [...byTime.entries()].sort((a, b) => b[1] - a[1]);
    const usual = ranked.filter(([, count]) => count * 10 >= (ranked[0]?.[1] ?? 0)).slice(0, 14);
    const times = usual.map(([time]) => time).sort();

    const byCell = new Map<string, number>();
    for (const item of items) {
      const minutes = minutesOf(item.startTime.substring(11, 16));
      const column = times.reduce((best, time) =>
        Math.abs(minutesOf(time) - minutes) < Math.abs(minutesOf(best) - minutes) ? time : best,
      );
      const key = `${(new Date(item.startTime).getDay() + 6) % 7}-${column}`;
      byCell.set(key, (byCell.get(key) ?? 0) + 1);
    }

    const max = Math.max(1, ...byCell.values());
    return {
      total: items.length,
      times,
      grouped: ranked.length > times.length,
      weekdays: names
        .map((name, day) => {
          const cells = times.map((time) => {
            const count = byCell.get(`${day}-${time}`) ?? 0;
            return {
              count,
              // Cinco tonos, del más claro al más oscuro; 0 = sin citas
              level: Math.ceil((count / max) * 5),
              title: `${name} a las ${time}: ${count} ${count === 1 ? 'cita' : 'citas'}`,
            };
          });
          return { name, cells, count: cells.reduce((sum, cell) => sum + cell.count, 0) };
        })
        .filter((day, index) => day.count > 0 || index < 6),
      topHours: ranked.slice(0, 3).map(([label, count]) => ({ label, count })),
    };
  });

  readonly expenseBreakdown = computed(() => {
    const totals = new Map<ExpenseCategory, number>();
    for (const item of this.expenses()) {
      totals.set(item.category, (totals.get(item.category) ?? 0) + Number(item.amount || 0));
    }
    return [...totals.entries()]
      .map(([category, amount]) => ({ name: EXPENSE_CATEGORY_LABELS[category], amount: roundMoney(amount) }))
      .filter((entry) => entry.amount > 0)
      .sort((a, b) => b.amount - a.amount);
  });

  /** Porcentaje de `value` sobre `total`, con tope en 100 para dibujar barras. */
  percentOf(value: number, total: number): number {
    return total > 0 ? Math.min(100, (value / total) * 100) : 0;
  }

  // EXPORTACIÓN TRIMESTRAL PARA LA GESTORÍA

  /** IVA de los servicios de peluquería y barbería en España. */
  readonly vatPercent = 21;
  readonly quarterOptions = lastQuarters(6);
  exportQuarter = this.quarterOptions[0].key;
  readonly exportingQuarter = signal(false);
  readonly quarterExportNote = signal('');

  readonly topClients = computed(() => {
    const totals = new Map<number, { name: string; amount: number; count: number }>();

    for (const item of this.completed()) {
      const entry = totals.get(item.clientId) ?? { name: item.clientName, amount: 0, count: 0 };
      entry.amount += priceOf(item);
      entry.count++;
      totals.set(item.clientId, entry);
    }

    return [...totals.values()]
      .map((entry) => ({ ...entry, amount: roundMoney(entry.amount) }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5);
  });

  /** Servicios que hay que completar para cubrir los gastos del periodo. */
  readonly breakEvenServices = computed(() =>
    this.averageTicket() > 0 ? Math.ceil(this.expensesTotal() / this.averageTicket()) : null,
  );

  /** Tramos de la gráfica: días, semanas o meses, según lo largo que sea el periodo. */
  readonly chartUnit = computed<'día' | 'semana' | 'mes'>(() => {
    const { start, end } = this.range();
    const days = Math.round((end.getTime() - start.getTime()) / 86_400_000);
    return days <= 31 ? 'día' : days <= 125 ? 'semana' : 'mes';
  });

  readonly chart = computed<EvolutionPoint[]>(() => {
    const unit = this.chartUnit();
    const range = this.range();
    const lastDay = new Date(range.end.getTime() - 1);
    const sameMonth =
      range.start.getMonth() === lastDay.getMonth() && range.start.getFullYear() === lastDay.getFullYear();
    const sameYear = range.start.getFullYear() === lastDay.getFullYear();
    const weekdays = this.period() === 'week';
    const buckets: (EvolutionPoint & { end: number })[] = [];

    for (let from = range.start; from < range.end; ) {
      const [y, m, d] = [from.getFullYear(), from.getMonth(), from.getDate()];
      const next =
        unit === 'día'
          ? new Date(y, m, d + 1)
          : unit === 'semana'
            ? new Date(y, m, d + 7 - ((from.getDay() + 6) % 7))
            : new Date(y, m + 1, 1);
      const to = next < range.end ? next : range.end;

      let label: string;
      let title: string;
      if (unit === 'día') {
        label = weekdays ? FMT_WEEKDAY.format(from) : sameMonth ? String(d) : FMT_DAY_MONTH.format(from);
        title = capitalize(FMT_FULL_DAY.format(from));
      } else if (unit === 'semana') {
        label = FMT_DAY_MONTH.format(from);
        title = `${label} – ${FMT_DAY_MONTH.format(new Date(to.getTime() - 1))}`;
      } else {
        label = FMT_MONTH.format(from).substring(0, 3) + (sameYear ? '' : ` ${String(y).slice(2)}`);
        title = capitalize(FMT_FULL_MONTH.format(from));
      }

      buckets.push({ label, title, start: from.getTime(), end: to.getTime(), revenue: 0, expenses: 0 });
      from = to;
    }

    const findBucket = (time: number) =>
      buckets.find((bucket) => time >= bucket.start && time < bucket.end);

    for (const item of this.periodAppointments()) {
      const income = item.status === 'COMPLETED' ? priceOf(item) : Number(item.keptAmount ?? 0);
      if (income <= 0) continue;
      const bucket = findBucket(new Date(item.startTime).getTime());
      if (bucket) bucket.revenue += income;
    }

    for (const expense of this.expenses()) {
      const [year, month, day] = expense.expenseDate.split('-').map(Number);
      const bucket = findBucket(new Date(year, month - 1, day).getTime());
      if (bucket) bucket.expenses += Number(expense.amount || 0);
    }

    return buckets.map((bucket) => ({
      ...bucket,
      revenue: roundMoney(bucket.revenue),
      expenses: roundMoney(bucket.expenses),
    }));
  });

  constructor() {
    this.loadExpenses();
    this.loadRecurring();
  }

  // PERIODO

  setPeriod(period: FinancePeriod): void {
    if (period === 'custom') {
      // Se parte de lo que se estaba viendo
      const { start, end } = this.range();
      this.customFrom.set(toDateKey(start));
      this.customTo.set(toDateKey(new Date(end.getTime() - 1)));
    } else if (this.period() === 'custom') {
      this.anchor.set(new Date());
    } else if (this.isCurrent()) {
      // Viendo lo actual se sigue en lo actual: del año en curso se pasa a este mes
      this.anchor.set(new Date());
    } else {
      this.anchor.set(this.range().start);
    }
    this.period.set(period);
    this.loadPeriod();
  }

  movePeriod(direction: 1 | -1): void {
    const { start, end } = this.range();
    this.anchor.set(direction === 1 ? end : new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1));
    this.loadPeriod();
  }

  goToCurrent(): void {
    this.anchor.set(new Date());
    this.loadPeriod();
  }

  setCustomDate(which: 'from' | 'to', value: string): void {
    // Una fecha a medias o imposible se ignora y se queda la anterior
    if (!/^20\d\d-\d\d-\d\d$/.test(value)) return;
    (which === 'from' ? this.customFrom : this.customTo).set(value);
    // Si se cruzan, la otra fecha se ajusta
    if (this.customFrom() > this.customTo()) {
      (which === 'from' ? this.customTo : this.customFrom).set(value);
    }
    this.loadPeriod();
  }

  private loadPeriod(): void {
    this.loadExpenses();
    this.loadHistoryIfNeeded();
  }

  /**
   * Las citas del panel son las de los últimos 13 meses. Para periodos más antiguos, y para
   * saber si un cliente era nuevo entonces, hace falta todo el historial: se pide una vez.
   */
  loadHistoryIfNeeded(): void {
    const limit = new Date();
    limit.setMonth(limit.getMonth() - HISTORY_MONTHS);
    if (this.history() || this.loadingHistory() || this.range().start >= limit) return;

    this.loadingHistory.set(true);
    this.historyError.set(false);
    this.api.getAllAppointments(null).subscribe({
      next: (appointments) => {
        this.history.set(appointments ?? []);
        this.loadingHistory.set(false);
      },
      error: () => {
        this.historyError.set(true);
        this.loadingHistory.set(false);
      },
    });
  }

  // GASTOS

  /** Al pasar rápido de un periodo a otro solo vale la última respuesta. */
  private expensesRequest = 0;

  loadExpenses(): void {
    const { start, end } = this.range();
    const last = new Date(end.getTime() - 1);

    // Los del periodo anterior no valen para este
    const request = ++this.expensesRequest;
    this.expenses.set([]);
    this.loadingExpenses.set(true);
    this.expensesError.set('');

    this.api.getExpenses(toDateKey(start), toDateKey(last)).subscribe({
      next: (expenses) => {
        if (request !== this.expensesRequest) return;
        this.expenses.set(expenses ?? []);
        this.loadingExpenses.set(false);
      },
      error: (error) => {
        if (request !== this.expensesRequest) return;
        this.expensesError.set(
          error.status === 401 || error.status === 403
            ? 'No tienes permisos para consultar los gastos.'
            : 'No se han podido cargar los gastos.',
        );
        this.loadingExpenses.set(false);
      },
    });
  }

  editExpense(expense: Expense): void {
    this.editingExpenseId = expense.id;
    this.expenseForm = {
      concept: expense.concept,
      category: expense.category,
      amount: Number(expense.amount),
      expenseDate: expense.expenseDate,
      notes: expense.notes ?? '',
    };
    this.expenseMessage.set('');
    this.expensesError.set('');
  }

  resetExpenseForm(): void {
    this.editingExpenseId = null;
    this.expenseForm = this.emptyExpenseForm();
  }

  saveExpense(): void {
    if (this.savingExpense()) return;

    const request: ExpenseRequest = {
      concept: this.expenseForm.concept.trim(),
      category: this.expenseForm.category,
      amount: Math.round(Number(this.expenseForm.amount) * 100) / 100,
      expenseDate: this.expenseForm.expenseDate,
      notes: this.expenseForm.notes?.trim() || null,
    };

    if (!request.concept || !request.expenseDate || !(request.amount > 0)) {
      this.expensesError.set('Indica concepto, fecha y un importe mayor que 0.');
      return;
    }

    this.savingExpense.set(true);
    this.expensesError.set('');

    const editingId = this.editingExpenseId;
    const request$ =
      editingId === null
        ? this.api.createExpense(request)
        : this.api.updateExpense(editingId, request);

    request$.subscribe({
      next: (saved) => {
        const { start, end } = this.range();
        const [year, month, day] = saved.expenseDate.split('-').map(Number);
        const time = new Date(year, month - 1, day).getTime();
        const inPeriod = time >= start.getTime() && time < end.getTime();

        // Se actualiza solo el gasto afectado, sin volver a pedir la lista.
        this.expenses.update((items) => {
          const rest = items.filter((item) => item.id !== saved.id);
          return (inPeriod ? [saved, ...rest] : rest).sort((a, b) =>
            b.expenseDate.localeCompare(a.expenseDate),
          );
        });

        this.expenseMessage.set(
          editingId === null
            ? inPeriod
              ? 'Gasto registrado.'
              : 'Gasto registrado (fuera del periodo que estás viendo).'
            : 'Gasto actualizado.',
        );
        this.savingExpense.set(false);
        this.resetExpenseForm();
      },
      error: (error) => {
        this.expensesError.set(error.error?.message ?? 'No se ha podido guardar el gasto.');
        this.savingExpense.set(false);
      },
    });
  }

  async deleteExpense(expense: Expense): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      title: '¿Eliminar el gasto?',
      message: `${expense.concept} · ${formatPrice(expense.amount)}`,
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!confirmed) {
      return;
    }

    this.api.deleteExpense(expense.id).subscribe({
      next: () => {
        this.expenses.update((items) => items.filter((item) => item.id !== expense.id));
        this.expenseMessage.set('Gasto eliminado.');
        if (this.editingExpenseId === expense.id) this.resetExpenseForm();
      },
      error: (error) =>
        this.expensesError.set(error.error?.message ?? 'No se ha podido eliminar el gasto.'),
    });
  }

  // GASTOS FIJOS MENSUALES

  loadRecurring(): void {
    this.api.getRecurringExpenses().subscribe({
      next: (items) => this.recurring.set(items ?? []),
      error: () => this.recurringError.set('No se han podido cargar los gastos fijos.'),
    });
  }

  editRecurring(item: RecurringExpense): void {
    this.editingRecurringId = item.id;
    this.recurringForm = {
      concept: item.concept,
      category: item.category,
      amount: Number(item.amount),
      dayOfMonth: item.dayOfMonth,
      startMonth: item.startMonth ?? '',
      endMonth: item.endMonth ?? '',
      notes: item.notes ?? '',
    };
    this.recurringMessage.set('');
    this.recurringError.set('');
  }

  resetRecurringForm(): void {
    this.editingRecurringId = null;
    this.recurringForm = this.emptyRecurringForm();
  }

  saveRecurring(): void {
    if (this.savingRecurring()) return;

    const form = this.recurringForm;
    const request: RecurringExpenseRequest = {
      concept: form.concept.trim(),
      category: form.category,
      amount: Math.round(Number(form.amount) * 100) / 100,
      dayOfMonth: Math.trunc(Number(form.dayOfMonth)),
      startMonth: form.startMonth || null,
      endMonth: form.endMonth || null,
      notes: form.notes?.trim() || null,
    };

    if (!request.concept || !(request.amount > 0)) {
      this.recurringError.set('Indica el concepto y un importe mayor que 0.');
      return;
    }
    if (!(request.dayOfMonth >= 1 && request.dayOfMonth <= 31)) {
      this.recurringError.set('El día de cargo tiene que estar entre 1 y 31.');
      return;
    }

    this.savingRecurring.set(true);
    this.recurringError.set('');

    const editingId = this.editingRecurringId;
    const request$ =
      editingId === null
        ? this.api.createRecurringExpense(request)
        : this.api.updateRecurringExpense(editingId, request);

    request$.subscribe({
      next: (saved) => {
        this.recurring.update((items) =>
          [saved, ...items.filter((item) => item.id !== saved.id)].sort(byActiveThenConcept),
        );
        this.recurringMessage.set(
          editingId === null
            ? `Gasto fijo añadido. ${saved.nextChargeDate ? 'Próximo cargo: ' + this.formatDay(saved.nextChargeDate) + '.' : ''}`
            : 'Gasto fijo actualizado. Los cambios se aplican a partir del próximo cargo.',
        );
        this.savingRecurring.set(false);
        this.resetRecurringForm();
        // Puede haber creado ya los gastos de este mes o de meses anteriores
        this.loadExpenses();
      },
      error: (error) => {
        this.recurringError.set(error.error?.message ?? 'No se ha podido guardar el gasto fijo.');
        this.savingRecurring.set(false);
      },
    });
  }

  async deactivateRecurring(item: RecurringExpense): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      title: `¿Dejar de añadir «${item.concept}» cada mes?`,
      message: 'Los gastos ya creados se conservan.',
      confirmLabel: 'Desactivar',
      danger: true,
    });
    if (!confirmed) {
      return;
    }

    this.api.deactivateRecurringExpense(item.id).subscribe({
      next: () => {
        this.recurring.update((items) =>
          items
            .map((r) => (r.id === item.id ? { ...r, active: false, nextChargeDate: null } : r))
            .sort(byActiveThenConcept),
        );
        this.recurringMessage.set(`«${item.concept}» ya no se añadirá cada mes.`);
        if (this.editingRecurringId === item.id) this.resetRecurringForm();
      },
      error: (error) =>
        this.recurringError.set(error.error?.message ?? 'No se ha podido desactivar el gasto fijo.'),
    });
  }

  reactivateRecurring(item: RecurringExpense): void {
    this.api.reactivateRecurringExpense(item.id).subscribe({
      next: (saved) => {
        this.recurring.update((items) =>
          items.map((r) => (r.id === saved.id ? saved : r)).sort(byActiveThenConcept),
        );
        this.recurringMessage.set(`«${saved.concept}» vuelve a añadirse cada mes.`);
        this.loadExpenses();
      },
      error: (error) =>
        this.recurringError.set(error.error?.message ?? 'No se ha podido reactivar el gasto fijo.'),
    });
  }

  private emptyRecurringForm() {
    return {
      concept: '',
      category: 'RENT' as ExpenseCategory,
      amount: null as number | null,
      dayOfMonth: 1 as number | null,
      startMonth: toDateKey(new Date()).slice(0, 7),
      endMonth: '',
      notes: '' as string | null,
    };
  }

  // COBROS

  registerPayment(appointment: AppointmentResponse, value: string): void {
    if (!value || this.processingPaymentId() !== null) return;

    this.processingPaymentId.set(appointment.id);
    this.paymentError.set('');

    this.api.registerPayment(appointment.id, value as PaymentMethod).subscribe({
      next: (updated) => {
        this.appointmentUpdated.emit(updated);
        // Las antiguas no están en la lista del panel
        this.history.update(
          (items) => items?.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)) ?? null,
        );
        this.processingPaymentId.set(null);
      },
      error: (error) => {
        this.paymentError.set(error.error?.message ?? 'No se ha podido registrar el cobro.');
        this.processingPaymentId.set(null);
      },
    });
  }

  // OBJETIVO

  setGoal(value: number | string | null): void {
    const period = this.period();
    if (period === 'custom') return;
    const amount = Number(value);
    const goals = { ...this.goals(), [period]: amount > 0 ? amount : undefined };

    this.goals.set(goals);

    try {
      localStorage.setItem(GOAL_STORAGE_KEY, JSON.stringify(goals));
    } catch {
      // El objetivo es solo una preferencia del navegador; si no se puede guardar no pasa nada.
    }
  }

  // EXPORTACIÓN

  exportCsv(): void {
    const money = (value: number) => value.toFixed(2).replace('.', ',');
    const escape = (value: string | number | null | undefined) =>
      `"${String(value ?? '').replaceAll('"', '""')}"`;
    const rows: (string | number)[][] = [
      ['OFFCUT - Informe financiero'],
      ['Periodo', this.rangeText()],
      [],
      ['Ingresos (citas completadas)', money(this.revenue())],
      ['Cobros con método registrado', money(this.registeredPayments())],
      ['Gastos', money(this.expensesTotal())],
      ['Beneficio neto', money(this.netProfit())],
      ['Margen (%)', money(this.margin())],
      ['Citas completadas', this.completed().length],
      ['Ticket medio', money(this.averageTicket())],
      ['Previsión (citas pendientes/confirmadas)', money(this.forecast())],
      [],
      ['CITAS COMPLETADAS'],
      ['Fecha', 'Hora', 'Cita', 'Cliente', 'Servicio', 'Complemento', 'Importe', 'Método de cobro'],
      ...this.completed().map((item) => [
        item.startTime.substring(0, 10),
        item.startTime.substring(11, 16),
        item.id,
        item.clientName,
        item.serviceName,
        item.beardSupplementName,
        money(priceOf(item)),
        item.paymentMethod ? PAYMENT_LABELS[item.paymentMethod] : 'Sin registrar',
      ]),
      [],
      ['GASTOS'],
      ['Fecha', 'Concepto', 'Categoría', 'Importe', 'Notas'],
      ...this.expenses().map((expense) => [
        expense.expenseDate,
        expense.concept,
        EXPENSE_CATEGORY_LABELS[expense.category],
        money(Number(expense.amount)),
        expense.notes ?? '',
      ]),
    ];

    // Separador «;» y BOM para que Excel en español lo abra correctamente.
    const csv = '﻿' + rows.map((row) => row.map(escape).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');

    link.href = url;
    link.download = `offcut-finanzas-${toDateKey(this.range().start)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  /**
   * Excel (CSV con «;») de un trimestre para la gestoría: resumen, ingresos de las
   * citas completadas con base imponible e IVA, y gastos del trimestre.
   */
  exportQuarterCsv(): void {
    if (this.exportingQuarter()) return;
    const option = this.quarterOptions.find((q) => q.key === this.exportQuarter) ?? this.quarterOptions[0];
    const from = toDateKey(option.start);
    const to = toDateKey(new Date(option.end.getTime() - 1));
    const oldest = this.allAppointments().reduce(
      (min, item) => Math.min(min, new Date(item.startTime).getTime()),
      Number.POSITIVE_INFINITY,
    );

    this.exportingQuarter.set(true);
    this.quarterExportNote.set('');

    this.api.getExpenses(from, to).subscribe({
      next: (expenses) => {
        const money = (value: number) => value.toFixed(2).replace('.', ',');
        const escape = (value: string | number | null | undefined) =>
          `"${String(value ?? '').replaceAll('"', '""')}"`;
        const factor = 1 + this.vatPercent / 100;

        // Citas hechas y lo cobrado por la web de las que no se hicieron (recargos y faltas)
        const incomeOf = (item: AppointmentResponse) =>
          item.status === 'COMPLETED' ? priceOf(item) : Number(item.keptAmount ?? 0);
        const income = this.allAppointments()
          .filter((item) => incomeOf(item) > 0)
          .filter((item) => {
            const time = new Date(item.startTime).getTime();
            return time >= option.start.getTime() && time < option.end.getTime();
          })
          .sort((a, b) => a.startTime.localeCompare(b.startTime));

        const total = roundMoney(income.reduce((sum, item) => sum + incomeOf(item), 0));
        const base = roundMoney(total / factor);
        const expensesTotal = roundMoney(expenses.reduce((sum, e) => sum + Number(e.amount), 0));

        const rows: (string | number)[][] = [
          ['OFFCUT - Datos para la gestoría'],
          ['Trimestre', option.label],
          ['Periodo', `${from} a ${to}`],
          [],
          ['RESUMEN'],
          ['Ingresos: base imponible', money(base)],
          [`Ingresos: IVA repercutido (${this.vatPercent}%)`, money(roundMoney(total - base))],
          ['Ingresos: total cobrado', money(total)],
          ['Número de servicios', income.length],
          ['Gastos registrados (IVA incluido)', money(expensesTotal)],
          [],
          ['INGRESOS (citas completadas y cobros por adelantado no devueltos)'],
          ['Fecha', 'Cita', 'Servicio', 'Complemento', 'Base imponible', `IVA ${this.vatPercent}%`, 'Total', 'Método de cobro'],
          ...income.map((item) => {
            const price = incomeOf(item);
            const itemBase = roundMoney(price / factor);
            return [
              item.startTime.substring(0, 10),
              item.id,
              item.status === 'COMPLETED' ? item.serviceName : `${item.serviceName} (no realizada: ${item.status === 'NO_SHOW' ? 'no se presentó' : 'cancelada, recargo'})`,
              item.beardSupplementName,
              money(itemBase),
              money(roundMoney(price - itemBase)),
              money(price),
              item.paymentMethod ? PAYMENT_LABELS[item.paymentMethod] : 'Sin registrar',
            ];
          }),
          [],
          ['GASTOS'],
          ['Fecha', 'Concepto', 'Categoría', 'Importe (IVA incluido)', 'Notas'],
          ...expenses
            .slice()
            .sort((a, b) => a.expenseDate.localeCompare(b.expenseDate))
            .map((expense) => [
              expense.expenseDate,
              expense.concept,
              EXPENSE_CATEGORY_LABELS[expense.category],
              money(Number(expense.amount)),
              expense.notes ?? '',
            ]),
        ];

        // Separador «;» y BOM para que Excel en español lo abra correctamente.
        const csv = '﻿' + rows.map((row) => row.map(escape).join(';')).join('\r\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `offcut-gestoria-${option.key}.csv`;
        link.click();
        URL.revokeObjectURL(url);

        this.exportingQuarter.set(false);
        this.quarterExportNote.set(
          option.start.getTime() < oldest
            ? 'Aviso: el panel solo tiene cargadas las citas de los últimos 13 meses; los ingresos de ese trimestre pueden estar incompletos.'
            : `Descargado: ${income.length} servicios y ${expenses.length} gastos.`,
        );
      },
      error: () => {
        this.exportingQuarter.set(false);
        this.quarterExportNote.set('No se han podido cargar los gastos del trimestre.');
      },
    });
  }

  exportPdf(): void {
    const report = window.open('', '_blank', 'width=900,height=1000');

    if (!report) {
      this.expensesError.set('Permite las ventanas emergentes para generar el PDF.');
      return;
    }

    const html = (value: string | number | null | undefined) =>
      String(value ?? '').replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

    const summary = [
      ['Ingresos (citas completadas)', formatPrice(this.revenue())],
      ['Cobros con método registrado', formatPrice(this.registeredPayments())],
      ['Gastos', formatPrice(this.expensesTotal())],
      ['Beneficio neto', formatPrice(this.netProfit())],
      ['Margen', `${this.margin().toFixed(1).replace('.', ',')} %`],
      ['Citas completadas', String(this.completed().length)],
      ['Ticket medio', formatPrice(this.averageTicket())],
    ];

    report.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8">
      <title>OFFCUT - Informe ${html(this.rangeText())}</title>
      <style>
        body{font-family:Arial,sans-serif;color:#102b40;margin:32px}
        h1{margin:0 0 4px;font-size:22px} h2{margin:28px 0 8px;font-size:15px}
        p{margin:0;color:#64748b;font-size:12px}
        table{width:100%;border-collapse:collapse;font-size:11px}
        th,td{padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:left}
        th{background:#f8fafc} td.n{text-align:right;font-variant-numeric:tabular-nums}
      </style></head><body>
      <h1>OFFCUT · Informe financiero</h1>
      <p>${html(this.rangeText())} · Generado el ${html(new Date().toLocaleString('es-ES'))}</p>
      <h2>Resumen</h2>
      <table>${summary.map(([k, v]) => `<tr><td>${html(k)}</td><td class="n">${html(v)}</td></tr>`).join('')}</table>
      <h2>Citas completadas (${this.completed().length})</h2>
      <table><tr><th>Fecha</th><th>Cliente</th><th>Servicio</th><th>Cobro</th><th class="n">Importe</th></tr>
      ${this.completed()
        .map(
          (item) =>
            `<tr><td>${html(item.startTime.substring(0, 16).replace('T', ' '))}</td><td>${html(item.clientName)}</td><td>${html(item.serviceName)}</td><td>${html(item.paymentMethod ? PAYMENT_LABELS[item.paymentMethod] : 'Sin registrar')}</td><td class="n">${html(formatPrice(priceOf(item)))}</td></tr>`,
        )
        .join('')}</table>
      <h2>Gastos (${this.expenses().length})</h2>
      <table><tr><th>Fecha</th><th>Concepto</th><th>Categoría</th><th class="n">Importe</th></tr>
      ${this.expenses()
        .map(
          (expense) =>
            `<tr><td>${html(expense.expenseDate)}</td><td>${html(expense.concept)}</td><td>${html(EXPENSE_CATEGORY_LABELS[expense.category])}</td><td class="n">${html(formatPrice(Number(expense.amount)))}</td></tr>`,
        )
        .join('')}</table>
      </body></html>`);
    report.document.close();
    report.focus();
    report.print();
  }

  paymentLabel(method: PaymentMethod | null | undefined): string {
    return method ? PAYMENT_LABELS[method] : 'Sin registrar';
  }

  formatDateTime(dateTime: string): string {
    const [year, month, day] = dateTime.substring(0, 10).split('-').map(Number);
    const date = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short' }).format(
      new Date(year, month - 1, day),
    );

    return `${date} · ${dateTime.substring(11, 16)}`;
  }

  formatDay(date: string): string {
    const [year, month, day] = date.split('-').map(Number);
    return new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }).format(
      new Date(year, month - 1, day),
    );
  }

  private emptyExpenseForm() {
    return {
      concept: '',
      category: 'OTHER' as ExpenseCategory,
      amount: null as number | null,
      expenseDate: toDateKey(new Date()),
      notes: '' as string | null,
    };
  }

  private readGoals(): Partial<Record<StatisticsPeriod, number>> {
    try {
      return JSON.parse(localStorage.getItem(GOAL_STORAGE_KEY) ?? '{}');
    } catch {
      return {};
    }
  }
}
