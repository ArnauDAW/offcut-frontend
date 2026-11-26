import { Component, computed, input, output, signal } from '@angular/core';
import { AdminClient, AppointmentResponse } from '../../../core/services/salon-service';
import { Icon } from '../../../shared/panel/icon';
import { formatPrice, isActive, priceOf } from '../admin-stats';
import { formatPhone, initials } from '../client-format';

type Filter = 'all' | 'upcoming' | 'new' | 'away' | 'noshow' | 'penalized' | 'pending' | 'blocked';
type Sort = 'name' | 'last' | 'visits' | 'spent' | 'newest';

export interface ClientRow {
  client: AdminClient;
  initials: string;
  phone: string;
  visits: number;
  spent: number;
  noShows: number;
  /** Fecha (AAAA-MM-DDTHH:mm) de la última visita y de la próxima cita */
  last: string;
  next: string;
  lastText: string;
  nextText: string;
  searchText: string;
}

const PAGE_SIZE = 40;
/** Sin venir desde hace más de estos días (y sin cita): «Hace tiempo que no vienen». */
const AWAY_DAYS = 60;
const NEW_DAYS = 30;
const DAY_MS = 86_400_000;

const FMT_DAY = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
const FMT_DATE = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const COLLATOR = new Intl.Collator('es');

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Días de calendario entre esa fecha y hoy (positivo si ya pasó). */
function daysAgo(value: string): number {
  return Math.round((startOfDay(new Date()) - startOfDay(new Date(value))) / DAY_MS);
}

function pastText(value: string): string {
  const days = daysAgo(value);
  if (days <= 0) return 'Hoy';
  if (days === 1) return 'Ayer';
  if (days < 31) return `Hace ${days} días`;
  return FMT_DATE.format(new Date(value));
}

function nextText(value: string): string {
  const days = -daysAgo(value);
  const day = days === 0 ? 'Hoy' : days === 1 ? 'Mañana' : FMT_DAY.format(new Date(value)).replace(',', '');
  return `${day}, ${value.substring(11, 16)}`;
}

/** Admin → Clientes: la lista, con lo que hace falta saber de cada uno sin abrir su ficha. */
@Component({
  selector: 'app-admin-clientes',
  imports: [Icon],
  templateUrl: './admin-clientes.html',
  styleUrl: './admin-clientes.css',
})
export class AdminClientes {
  readonly clients = input<AdminClient[]>([]);
  /** Citas del panel (últimos 13 meses) */
  readonly appointments = input<AppointmentResponse[]>([]);
  readonly loading = input(false);
  readonly error = input('');
  readonly refresh = output<void>();
  readonly create = output<void>();
  readonly openClient = output<AdminClient>();

  readonly search = signal('');
  readonly filter = signal<Filter>('all');
  readonly sort = signal<Sort>('name');
  readonly shown = signal(PAGE_SIZE);
  readonly formatPrice = formatPrice;

  readonly filters: { id: Filter; label: string }[] = [
    { id: 'all', label: 'Todos' },
    { id: 'upcoming', label: 'Con cita' },
    { id: 'new', label: 'Nuevos' },
    { id: 'away', label: 'Hace tiempo que no vienen' },
    { id: 'noshow', label: 'Con faltas' },
    { id: 'penalized', label: 'Pagan por adelantado' },
    { id: 'pending', label: 'Sin activar' },
    { id: 'blocked', label: 'Bloqueados' },
  ];

  readonly hints: Partial<Record<Filter, string>> = {
    new: `Dados de alta en los últimos ${NEW_DAYS} días.`,
    away: `Más de ${AWAY_DAYS} días sin venir y sin cita reservada.`,
    noshow: 'No se presentaron a alguna cita.',
    penalized: 'Faltaron dos veces sin avisar: reservan pagando por adelantado, con recargo.',
    pending: 'Aún no han activado su cuenta en la web: solo puedes reservarles tú.',
    blocked: 'No pueden iniciar sesión ni reservar.',
  };

  private readonly rows = computed<ClientRow[]>(() => {
    const now = Date.now();
    const stats = new Map<number, { visits: number; spent: number; noShows: number; last: string; next: string }>();
    for (const item of this.appointments()) {
      let entry = stats.get(item.clientId);
      if (!entry) stats.set(item.clientId, (entry = { visits: 0, spent: 0, noShows: 0, last: '', next: '' }));
      if (item.status === 'COMPLETED') {
        entry.visits++;
        entry.spent += priceOf(item);
        if (item.startTime > entry.last) entry.last = item.startTime;
      } else if (item.status === 'NO_SHOW') {
        entry.noShows++;
      } else if (isActive(item) && new Date(item.endTime).getTime() > now && (!entry.next || item.startTime < entry.next)) {
        entry.next = item.startTime;
      }
    }

    return this.clients().map((client) => {
      const entry = stats.get(client.id);
      const last = entry?.last ?? '';
      const next = entry?.next ?? '';
      return {
        client,
        initials: initials(client.name),
        phone: formatPhone(client.phone),
        visits: entry?.visits ?? 0,
        spent: entry?.spent ?? 0,
        noShows: Math.max(client.noShowCount ?? 0, entry?.noShows ?? 0),
        last,
        next,
        lastText: last ? pastText(last) : '',
        nextText: next ? nextText(next) : '',
        searchText: plain(`${client.name} ${client.email ?? ''} ${client.phone}`),
      };
    });
  });

  private matches(row: ClientRow, filter: Filter): boolean {
    switch (filter) {
      case 'upcoming':
        return !!row.next;
      case 'new':
        return daysAgo(row.client.createdAt) <= NEW_DAYS;
      case 'away':
        return !row.next && !!row.last && !row.client.blocked && daysAgo(row.last) > AWAY_DAYS;
      case 'noshow':
        return row.noShows > 0;
      case 'penalized':
        return !!row.client.penalized;
      case 'pending':
        return !row.client.active && !row.client.blocked;
      case 'blocked':
        return !!row.client.blocked;
      default:
        return true;
    }
  }

  private readonly found = computed(() => {
    const text = plain(this.search()).trim();
    if (!text) return this.rows();
    // Un teléfono se puede escribir con espacios o sin ellos
    const digits = /^[+\d\s().-]+$/.test(text) ? text.replace(/[\s().-]/g, '') : '';
    const words = text.split(/\s+/);
    return this.rows().filter((row) =>
      digits ? row.searchText.includes(digits) : words.every((word) => row.searchText.includes(word)),
    );
  });

  readonly counts = computed(() => {
    const counts = {} as Record<Filter, number>;
    for (const { id } of this.filters) counts[id] = this.found().filter((row) => this.matches(row, id)).length;
    return counts;
  });

  readonly visible = computed(() => {
    const filter = this.filter();
    const byName = (a: ClientRow, b: ClientRow) => COLLATOR.compare(a.client.name, b.client.name);
    const list = this.found().filter((row) => this.matches(row, filter));
    switch (this.sort()) {
      case 'last':
        return list.sort((a, b) => b.last.localeCompare(a.last) || byName(a, b));
      case 'visits':
        return list.sort((a, b) => b.visits - a.visits || byName(a, b));
      case 'spent':
        return list.sort((a, b) => b.spent - a.spent || byName(a, b));
      case 'newest':
        return list.sort((a, b) => b.client.createdAt.localeCompare(a.client.createdAt));
      default:
        return list.sort(byName);
    }
  });

  setFilter(filter: Filter): void {
    this.filter.set(filter);
    this.shown.set(PAGE_SIZE);
  }

  setSearch(text: string): void {
    this.search.set(text);
    this.shown.set(PAGE_SIZE);
  }

  showMore(): void {
    this.shown.update((count) => count + PAGE_SIZE);
  }

  clear(): void {
    this.setSearch('');
    this.setFilter('all');
  }
}
