import { Component, computed, inject, input, output, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  AppointmentResponse,
  Expense,
  ExpenseCategory,
  ExpenseRequest,
  PaymentMethod,
  SalonServiceApi,
} from '../../../core/services/salon-service';
import {
  PERIOD_LABELS,
  StatisticsPeriod,
  formatPrice,
  isActive,
  isInRange,
  periodBuckets,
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
};

const GOAL_STORAGE_KEY = 'offcut_finance_goals';

@Component({
  selector: 'app-admin-finanzas',
  imports: [FormsModule, DecimalPipe],
  templateUrl: './admin-finanzas.html',
  styleUrls: ['../admin-shared.css', './admin-finanzas.css'],
})
export class AdminFinanzas {
  private readonly api = inject(SalonServiceApi);

  readonly appointments = input<AppointmentResponse[]>([]);
  readonly loading = input(false);
  readonly appointmentUpdated = output<AppointmentResponse>();

  readonly formatPrice = formatPrice;
  readonly categoryOptions = Object.entries(EXPENSE_CATEGORY_LABELS) as [ExpenseCategory, string][];
  readonly categoryLabels = EXPENSE_CATEGORY_LABELS;

  readonly period = signal<StatisticsPeriod>('month');
  readonly periodLabel = computed(() => PERIOD_LABELS[this.period()]);
  readonly range = computed(() => periodRange(this.period()));

  readonly rangeText = computed(() => {
    const { start, end } = this.range();
    const last = new Date(end.getTime() - 1);
    const format = new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    return `${format.format(start)} – ${format.format(last)}`;
  });

  // GASTOS
  readonly expenses = signal<Expense[]>([]);
  readonly loadingExpenses = signal(false);
  readonly expensesError = signal('');
  readonly expenseMessage = signal('');
  readonly savingExpense = signal(false);
  editingExpenseId: number | null = null;
  expenseForm = this.emptyExpenseForm();

  // COBROS
  readonly processingPaymentId = signal<number | null>(null);
  readonly paymentError = signal('');

  // OBJETIVO
  readonly goals = signal<Partial<Record<StatisticsPeriod, number>>>(this.readGoals());
  readonly goal = computed(() => this.goals()[this.period()] ?? 0);

  // ESTADÍSTICAS

  readonly periodAppointments = computed(() => {
    const range = this.range();
    return this.appointments().filter((appointment) => isInRange(appointment, range));
  });

  readonly completed = computed(() =>
    this.periodAppointments()
      .filter((appointment) => appointment.status === 'COMPLETED')
      .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()),
  );

  readonly revenue = computed(() =>
    roundMoney(this.completed().reduce((sum, item) => sum + priceOf(item), 0)),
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

    for (const method of ['CASH', 'CARD', 'BIZUM'] as PaymentMethod[]) {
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

  readonly chart = computed(() => {
    const buckets = periodBuckets(this.period(), this.range()).map((bucket) => ({
      ...bucket,
      revenue: 0,
      expenses: 0,
    }));

    const findBucket = (time: number) =>
      buckets.find((bucket) => time >= bucket.start && time < bucket.end);

    for (const item of this.completed()) {
      const bucket = findBucket(new Date(item.startTime).getTime());
      if (bucket) bucket.revenue += priceOf(item);
    }

    for (const expense of this.expenses()) {
      const [year, month, day] = expense.expenseDate.split('-').map(Number);
      const bucket = findBucket(new Date(year, month - 1, day).getTime());
      if (bucket) bucket.expenses += Number(expense.amount || 0);
    }

    const max = Math.max(1, ...buckets.map((bucket) => Math.max(bucket.revenue, bucket.expenses)));

    return buckets.map((bucket) => ({
      label: bucket.label,
      revenue: roundMoney(bucket.revenue),
      expenses: roundMoney(bucket.expenses),
      revenueHeight: (bucket.revenue / max) * 100,
      expensesHeight: (bucket.expenses / max) * 100,
    }));
  });

  constructor() {
    this.loadExpenses();
  }

  setPeriod(period: StatisticsPeriod): void {
    this.period.set(period);
    this.loadExpenses();
  }

  // GASTOS

  loadExpenses(): void {
    const { start, end } = this.range();
    const last = new Date(end.getTime() - 1);

    this.loadingExpenses.set(true);
    this.expensesError.set('');

    this.api.getExpenses(toDateKey(start), toDateKey(last)).subscribe({
      next: (expenses) => {
        this.expenses.set(expenses ?? []);
        this.loadingExpenses.set(false);
      },
      error: (error) => {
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

  deleteExpense(expense: Expense): void {
    if (!window.confirm(`¿Eliminar el gasto «${expense.concept}» de ${formatPrice(expense.amount)}?`)) {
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

  // COBROS

  registerPayment(appointment: AppointmentResponse, value: string): void {
    if (!value || this.processingPaymentId() !== null) return;

    this.processingPaymentId.set(appointment.id);
    this.paymentError.set('');

    this.api.registerPayment(appointment.id, value as PaymentMethod).subscribe({
      next: (updated) => {
        this.appointmentUpdated.emit(updated);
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
    const amount = Number(value);
    const goals = { ...this.goals(), [this.period()]: amount > 0 ? amount : undefined };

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
