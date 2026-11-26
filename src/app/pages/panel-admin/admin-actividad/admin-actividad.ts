import { Component, computed, inject, input, output, signal } from '@angular/core';
import {
  ActivityEvent,
  AppointmentResponse,
  PaymentMethod,
  SalonServiceApi,
} from '../../../core/services/salon-service';
import { Icon, IconName } from '../../../shared/panel/icon';
import { formatPrice, toDateKey } from '../admin-stats';

type Category = 'booking' | 'change' | 'cancel' | 'attendance' | 'payment' | 'other';
type Actor = 'client' | 'salon' | 'system';

interface EventType {
  category: Category;
  actor: Actor;
  icon: IconName;
  tone: 'blue' | 'amber' | 'red' | 'green' | 'gold' | 'gray';
  /** Lo que pasó, detrás del nombre del cliente. */
  text?: string;
  /** Si hay varios seguidos se enseñan en una línea: «12 cobros apuntados». */
  group?: string;
}

/** Cómo se enseña cada tipo de movimiento. Si no tiene `text`, se usa la descripción del servidor. */
const TYPES: Record<string, EventType> = {
  APPOINTMENT_CREATED: { category: 'booking', actor: 'client', icon: 'plus', tone: 'blue', text: 'ha reservado' },
  APPOINTMENT_CREATED_IN_PERSON: { category: 'booking', actor: 'salon', icon: 'plus', tone: 'blue', text: 'tiene cita nueva, creada en la barbería' },
  APPOINTMENT_CONFIRMED: { category: 'other', actor: 'salon', icon: 'check', tone: 'blue', text: 'tiene la cita confirmada' },
  APPOINTMENT_AUTO_CONFIRMED: { category: 'other', actor: 'system', icon: 'check', tone: 'blue', text: 'tiene la cita confirmada' },
  APPOINTMENT_RESCHEDULED_BY_CLIENT: { category: 'change', actor: 'client', icon: 'clock', tone: 'amber', text: 'ha cambiado su cita' },
  APPOINTMENT_RESCHEDULED_BY_ADMIN: { category: 'change', actor: 'salon', icon: 'clock', tone: 'amber', text: 'tiene la cita a otra hora' },
  APPOINTMENT_CANCELLED_BY_CLIENT: { category: 'cancel', actor: 'client', icon: 'close', tone: 'red', text: 'ha cancelado' },
  APPOINTMENT_CANCELLED_BY_ADMIN: { category: 'cancel', actor: 'salon', icon: 'close', tone: 'red', text: 'tiene la cita cancelada por la barbería' },
  APPOINTMENT_COMPLETED_BY_ADMIN: { category: 'attendance', actor: 'salon', icon: 'check', tone: 'green', text: 'vino a su cita' },
  APPOINTMENT_AUTO_COMPLETED: { category: 'attendance', actor: 'system', icon: 'check', tone: 'green', text: 'tiene la cita completada sola al acabar el día', group: 'citas completadas solas al acabar el día' },
  APPOINTMENT_NO_SHOW: { category: 'attendance', actor: 'salon', icon: 'ban', tone: 'red', text: 'no se presentó' },
  APPOINTMENT_PAYMENT_REGISTERED: { category: 'payment', actor: 'salon', icon: 'euro', tone: 'gold', text: 'ha pagado', group: 'cobros apuntados' },
  APPOINTMENT_PAYMENT_REMOVED: { category: 'payment', actor: 'salon', icon: 'euro', tone: 'gray', text: 'ya no tiene el cobro apuntado' },
  APPOINTMENT_NO_SHOW_REMOVED: { category: 'attendance', actor: 'salon', icon: 'check', tone: 'green', text: 'sí vino: falta quitada' },
  APPOINTMENT_REFUNDED: { category: 'payment', actor: 'system', icon: 'euro', tone: 'gray', text: 'ha recibido una devolución' },
  CLIENT_PENALTY_LIFTED: { category: 'other', actor: 'salon', icon: 'user', tone: 'gray' },
  CLIENT_CREATED_IN_PERSON: { category: 'other', actor: 'salon', icon: 'user', tone: 'gray' },
  CLIENT_RENAMED: { category: 'other', actor: 'salon', icon: 'edit', tone: 'gray' },
  CLIENT_BLOCKED: { category: 'other', actor: 'salon', icon: 'lock', tone: 'gray' },
  CLIENT_UNBLOCKED: { category: 'other', actor: 'salon', icon: 'user', tone: 'gray' },
  CLIENT_DELETED: { category: 'other', actor: 'salon', icon: 'trash', tone: 'gray' },
  GALLERY_IMAGE_UPLOADED: { category: 'other', actor: 'salon', icon: 'image', tone: 'gray' },
  GALLERY_IMAGE_DELETED: { category: 'other', actor: 'salon', icon: 'image', tone: 'gray' },
};

const UNKNOWN: EventType = { category: 'other', actor: 'system', icon: 'activity', tone: 'gray' };

const PAYMENTS: Record<PaymentMethod, string> = { CASH: 'en efectivo', CARD: 'con tarjeta', BIZUM: 'por Bizum', ONLINE: 'por la web' };

/** Como se nombra cada categoría en el resumen del día: [una, varias]. */
const COUNT_LABELS: [Category, string, string][] = [
  ['booking', 'reserva', 'reservas'],
  ['change', 'cambio', 'cambios'],
  ['cancel', 'cancelación', 'cancelaciones'],
];

const FMT_DAY = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const FMT_DAY_YEAR = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
const FMT_SHORT = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });

const SEEN_KEY = 'offcut_activity_seen';

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

export interface ActivityRow {
  id: number;
  type: EventType;
  /** Nombre del cliente, en negrita (si se sabe) */
  who: string;
  text: string;
  detail: string;
  time: string;
  createdAt: string;
  isNew: boolean;
  appointment: AppointmentResponse | null;
  /** Movimientos iguales y seguidos que se enseñan juntos */
  grouped: ActivityRow[];
}

interface ActivityDay {
  key: string;
  title: string;
  summary: string;
  rows: ActivityRow[];
}

/** Admin → Actividad: lo que ha pasado, agrupado por días, con filtros y buscador. */
@Component({
  selector: 'app-admin-actividad',
  imports: [Icon],
  templateUrl: './admin-actividad.html',
  styleUrl: './admin-actividad.css',
})
export class AdminActividad {
  private readonly api = inject(SalonServiceApi);

  readonly appointments = input<AppointmentResponse[]>([]);
  readonly openAppointment = output<AppointmentResponse>();

  readonly events = signal<ActivityEvent[]>([]);
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  readonly hasMore = signal(false);
  readonly error = signal('');

  readonly category = signal<Category | 'all'>('all');
  readonly onlyClients = signal(false);
  readonly search = signal('');
  readonly expanded = signal<ReadonlySet<number>>(new Set());

  /** Hasta dónde se había visto la última vez; null la primera vez. */
  private readonly seenUntil = this.readSeen();
  private page = 0;

  readonly filters: { id: Category | 'all'; label: string }[] = [
    { id: 'all', label: 'Todo' },
    { id: 'booking', label: 'Reservas' },
    { id: 'change', label: 'Cambios' },
    { id: 'cancel', label: 'Cancelaciones' },
    { id: 'attendance', label: 'Asistencia' },
    { id: 'payment', label: 'Cobros' },
    { id: 'other', label: 'Otros' },
  ];

  private readonly rows = computed<ActivityRow[]>(() => {
    const byId = new Map(this.appointments().map((item) => [item.id, item]));
    return this.events().map((event) =>
      this.toRow(event, event.appointmentId === null ? null : (byId.get(event.appointmentId) ?? null)),
    );
  });

  readonly newCount = computed(() => this.rows().filter((row) => row.isNew).length);

  /** Los que pasan el buscador y «Solo clientes», sin contar el tipo: para los números de los filtros. */
  private readonly matching = computed(() => {
    const words = plain(this.search()).split(/\s+/).filter(Boolean);
    return this.rows().filter((row) => {
      if (this.onlyClients() && row.type.actor !== 'client') return false;
      if (words.length === 0) return true;
      const text = plain(`${row.who} ${row.text} ${row.detail} ${row.appointment ? `#${row.appointment.id}` : ''}`);
      return words.every((word) => text.includes(word));
    });
  });

  readonly counts = computed(() => {
    const counts: Partial<Record<Category | 'all', number>> = { all: this.matching().length };
    for (const row of this.matching()) {
      counts[row.type.category] = (counts[row.type.category] ?? 0) + 1;
    }
    return counts;
  });

  readonly filtering = computed(
    () => this.category() !== 'all' || this.onlyClients() || this.search().trim() !== '',
  );

  readonly days = computed<ActivityDay[]>(() => {
    const category = this.category();
    const days: ActivityDay[] = [];

    for (const row of this.matching()) {
      if (category !== 'all' && row.type.category !== category) continue;

      const key = row.createdAt.substring(0, 10);
      let day = days[days.length - 1];
      if (day?.key !== key) {
        day = { key, title: this.dayTitle(key), summary: '', rows: [] };
        days.push(day);
      }

      // Los cobros o las citas completadas solas, si van seguidos, ocupan una sola línea
      const last = day.rows[day.rows.length - 1];
      if (row.type.group && last?.type === row.type) {
        day.rows[day.rows.length - 1] = {
          ...last,
          grouped: [...(last.grouped.length ? last.grouped : [last]), row],
        };
      } else {
        day.rows.push(row);
      }
    }

    for (const day of days) {
      day.summary = COUNT_LABELS.map(([id, one, many]) => {
        const count = day.rows.filter((row) => row.type.category === id).length;
        return count ? `${count} ${count === 1 ? one : many}` : '';
      })
        .filter(Boolean)
        .join(' · ');
    }
    return days;
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.api.getAdminActivity(0).subscribe({
      next: (events) => {
        const list = events ?? [];
        this.page = 0;
        this.events.set(list);
        this.hasMore.set(list.length >= 100);
        this.loading.set(false);
        this.saveSeen(list[0]?.createdAt);
      },
      error: (error) => {
        this.error.set(
          error.status === 401 || error.status === 403
            ? 'No tienes permisos para consultar la actividad.'
            : 'No se ha podido cargar la actividad.',
        );
        this.loading.set(false);
      },
    });
  }

  loadMore(): void {
    if (this.loadingMore()) return;
    this.loadingMore.set(true);
    this.error.set('');
    this.api.getAdminActivity(this.page + 1).subscribe({
      next: (events) => {
        const list = events ?? [];
        // Si mientras tanto ha pasado algo, la página se desplaza y se repite alguno
        const known = new Set(this.events().map((event) => event.id));
        const older = list.filter((event) => !known.has(event.id));
        this.page++;
        this.events.update((items) => [...items, ...older]);
        this.hasMore.set(list.length >= 100 && older.length > 0);
        this.loadingMore.set(false);
      },
      error: () => {
        this.error.set('No se ha podido cargar la actividad anterior.');
        this.loadingMore.set(false);
      },
    });
  }

  clearFilters(): void {
    this.category.set('all');
    this.onlyClients.set(false);
    this.search.set('');
  }

  toggleGroup(row: ActivityRow): void {
    this.expanded.update((ids) => {
      const next = new Set(ids);
      if (!next.delete(row.id)) next.add(row.id);
      return next;
    });
  }

  private toRow(event: ActivityEvent, appointment: AppointmentResponse | null): ActivityRow {
    const type = TYPES[event.eventType] ?? UNKNOWN;
    const byClient = type.actor === 'client';
    const who = appointment?.clientName ?? (byClient ? (event.actorName ?? '') : '');

    let text = type.text && who ? type.text : event.description;
    const moved = /movida al (\d{4}-\d{2}-\d{2}) a las (\d{2}:\d{2})/.exec(event.description);
    if (who && moved) text += ` al ${this.shortDate(moved[1])}, ${moved[2]}`;
    const method = /\((CASH|CARD|BIZUM)\)/.exec(event.description)?.[1] as PaymentMethod | undefined;
    if (who && method) text += ` ${PAYMENTS[method]}`;
    if (who && event.description.includes('pagada por adelantado')) text += ' y pagado por adelantado';
    const refund = /Devolución de ([\d,.]+ €)/.exec(event.description)?.[1];
    if (who && refund) text += ` de ${refund}`;

    const detail: string[] = [];
    if (appointment) {
      const supplement = appointment.beardSupplementName;
      const extra = supplement && supplement !== 'NONE' && supplement !== 'Sin complemento' ? ` + ${supplement}` : '';
      detail.push(appointment.serviceName + extra);
      // Al moverla, la hora nueva ya va en el texto
      if (!moved) detail.push(`${this.shortDate(appointment.startTime)}, ${appointment.startTime.substring(11, 16)}`);
      detail.push(formatPrice(appointment.totalPrice));
    }

    return {
      id: event.id,
      type,
      who: text === event.description ? '' : who,
      text,
      detail: detail.join(' · '),
      time: event.createdAt.substring(11, 16),
      createdAt: event.createdAt,
      isNew: byClient && this.seenUntil !== null && event.createdAt > this.seenUntil,
      appointment,
      grouped: [],
    };
  }

  private parseDay(key: string): Date {
    const [year, month, day] = key.substring(0, 10).split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  private shortDate(key: string): string {
    return FMT_SHORT.format(this.parseDay(key)).replace(',', '');
  }

  private dayTitle(key: string): string {
    const today = new Date();
    if (key === toDateKey(today)) return 'Hoy';
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    if (key === toDateKey(yesterday)) return 'Ayer';
    const date = this.parseDay(key);
    const title = (date.getFullYear() === today.getFullYear() ? FMT_DAY : FMT_DAY_YEAR).format(date);
    return title.charAt(0).toUpperCase() + title.slice(1);
  }

  private readSeen(): string | null {
    try {
      return localStorage.getItem(SEEN_KEY);
    } catch {
      return null;
    }
  }

  private saveSeen(createdAt: string | undefined): void {
    if (!createdAt) return;
    try {
      localStorage.setItem(SEEN_KEY, createdAt);
    } catch {
      // Solo sirve para marcar lo nuevo; si no se puede guardar no pasa nada
    }
  }
}
