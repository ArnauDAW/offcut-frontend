import { ChangeDetectorRef, Component, ViewEncapsulation, inject } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  AdminClient,
  AdminSchedule,
  AppointmentResponse,
  SalonService,
  SalonServiceRequest,
  SalonServiceApi,
  BeardSupplement,
  CreateAdminAppointmentRequest,
  PaymentMethod,
  freeStartTimes,
} from '../../core/services/salon-service';
import { Auth } from '../../core/services/auth';
import { DecimalPipe } from '@angular/common';
import { refreshView } from '../../core/utils/refresh-view';
import { Observable, forkJoin } from 'rxjs';
import {
  PERIOD_LABELS,
  StatisticsPeriod,
  isInRange,
  periodBuckets,
  periodRange,
  priceOf,
  roundMoney,
} from './admin-stats';
import { AdminActividad } from './admin-actividad/admin-actividad';
import { AdminClientes } from './admin-clientes/admin-clientes';
import { formatPhone, initials } from './client-format';
import { AdminFinanzas } from './admin-finanzas/admin-finanzas';
import { AdminGaleria } from './admin-galeria/admin-galeria';
import { RescheduleDialog } from '../../shared/components/reschedule-dialog/reschedule-dialog';
import { AdminHorario } from './admin-horario/admin-horario';
import { DialogHost, Dialogs } from '../../shared/panel/dialogs';
import { Icon, IconName } from '../../shared/panel/icon';
import { Modal } from '../../shared/panel/modal';

// Formateadores creados una sola vez: crear uno nuevo en cada llamada es caro y
// el panel formatea fechas y precios de cada cita en cada repintado.
const FMT_FULL_DAY = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const FMT_DAY_MONTH = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
const FMT_DAY_MONTH_YEAR = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const FMT_TODAY = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const FMT_SHORT_DATE = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const FMT_MONTH = new Intl.DateTimeFormat('es-ES', { month: 'short' });
const FMT_WEEKDAY = new Intl.DateTimeFormat('es-ES', { weekday: 'short' });
const FMT_DATE = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });
const FMT_EUR = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });

type AdminSection =
  'resumen' | 'citas' | 'clientes' | 'servicios' | 'horario' | 'actividad' | 'galeria' | 'finanzas' | 'cuenta';

const SECTIONS: AdminSection[] = [
  'resumen', 'citas', 'clientes', 'servicios', 'horario', 'actividad', 'galeria', 'finanzas', 'cuenta',
];

/** Alto de una hora en el calendario. */
const HOUR_PX = 76;
/** Filas que se pintan de golpe en los listados largos. */
const PAGE_SIZE = 30;

/** Franja sombreada del calendario: cerrado o bloqueado. */
interface CalendarBand {
  top: number;
  height: number;
  label: string;
  blocked: boolean;
}

interface ChartBucket {
  label: string;
  appointments: number;
  revenue: number;
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  BIZUM: 'Bizum',
  ONLINE: 'Pagada en la web',
};

@Component({
  selector: 'app-panel-admin',
  standalone: true,
  imports: [
    RouterLink,
    FormsModule,
    DecimalPipe,
    NgTemplateOutlet,
    AdminActividad,
    AdminClientes,
    AdminFinanzas,
    AdminGaleria,
    AdminHorario,
    RescheduleDialog,
    DialogHost,
    Icon,
    Modal,
  ],
  templateUrl: './panel-admin.html',
  styleUrls: ['../../shared/panel/panel-ui.css', './panel-admin.css'],
  // Todo cuelga de .pui / .admin: ver shared/panel/panel-ui.css
  encapsulation: ViewEncapsulation.None,
})
export class PanelAdmin {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly salonService = inject(SalonServiceApi);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly route = inject(ActivatedRoute);
  private readonly dialogs = inject(Dialogs);

  get user() {
    return this.auth.getUser();
  }

  activeSection: AdminSection = 'resumen';

  // Las estadísticas se recalculan solo cuando cambian las citas o el periodo,
  // no en cada ciclo de detección de cambios.
  private _statisticsPeriod: StatisticsPeriod = 'month';
  private _appointments: AppointmentResponse[] = [];

  get statisticsPeriod(): StatisticsPeriod {
    return this._statisticsPeriod;
  }

  set statisticsPeriod(period: StatisticsPeriod) {
    this._statisticsPeriod = period;
    this.recomputeStatistics();
  }

  // CACHÉ DE CÁLCULOS DE LA VISTA
  //
  // Angular vuelve a evaluar el template en cada interacción. Los listados y
  // contadores se guardan y solo se recalculan cuando cambian sus datos de
  // entrada (las citas, los filtros o, si dependen de la hora, el minuto).
  private readonly memoCache = new Map<string, { deps: unknown[]; value: unknown }>();

  private memo<T>(key: string, deps: unknown[], compute: () => T): T {
    const hit = this.memoCache.get(key);

    if (hit && hit.deps.length === deps.length && hit.deps.every((dep, i) => dep === deps[i])) {
      return hit.value as T;
    }

    const value = compute();
    this.memoCache.set(key, { deps, value });
    return value;
  }

  private get minute(): number {
    return Math.floor(Date.now() / 60000);
  }

  get appointments(): AppointmentResponse[] {
    return this._appointments;
  }

  set appointments(appointments: AppointmentResponse[]) {
    this._appointments = appointments;
    this.recomputeStatistics();
  }

  periodAppointments: AppointmentResponse[] = [];
  chartData: ChartBucket[] = [];
  maxChartAppointments = 1;
  maxChartRevenue = 1;

  loadingAppointments = false;
  appointmentsError = '';

  // GESTIÓN DE CLIENTES
  clients: AdminClient[] = [];
  loadingClients = false;
  clientsError = '';

  // CATÁLOGO DE SERVICIOS
  services: SalonService[] = [];
  loadingServices = false;
  servicesError = '';
  serviceSuccess = '';
  editingServiceId: number | null = null;
  showServiceForm = false;
  serviceForm: SalonServiceRequest = this.emptyServiceForm();


  appointmentSearch = '';
  appointmentStatusFilter = 'ALL';
  appointmentDateFilter = '';

  // FICHA DE CLIENTE E HISTORIAL
  selectedClient: AdminClient | null = null;
  clientAppointments: AppointmentResponse[] = [];
  loadingClientAppointments = false;
  clientAppointmentsError = false;
  showAllHistory = false;
  clientTab: 'upcoming' | 'history' = 'upcoming';
  showNoShowPicker = false;
  noShowPickerShown = 8;
  readonly closeNoShowPicker = () => (this.showNoShowPicker = false);
  /** Ficha pedida en la URL (?c=) antes de tener la lista de clientes. */
  private pendingClientId: number | null = null;
  readonly initials = initials;
  readonly formatPhone = formatPhone;

  // NUEVA CITA PRESENCIAL (ADMIN)
  showNewAppointmentModal = false;

  // ALTA PRESENCIAL DE CLIENTE
  showNewClientModal = false;
  creatingClient = false;
  newClientError = '';
  newClientForm = { name: '', phone: '' };
  /** Si el alta se abrió desde una cita, el cliente creado se selecciona en ella. */
  private newClientForAppointment = false;
  submittingNewAppointment = false;
  newAppointmentError = '';
  newAppointmentSuccess = '';
  loadingSlots = false;
  availableSlotsForDate: string[] = [];
  /** Cita a una hora libre elegida a mano, aunque la barbería esté cerrada. */
  customTime = false;
  newAppointmentForm = {
    clientId: null as number | null,
    serviceId: null as number | null,
    date: '',
    time: '',
    beardSupplement: 'NONE' as BeardSupplement,
    notes: '',
  };

  // CONTROL MENÚ MÓVIL
  mobileMenuOpen = false;

  // CALENDARIO DE CITAS
  // En el móvil no cabe la semana: se empieza por el día.
  calendarView: 'day' | 'week' = globalThis.innerWidth < 860 ? 'day' : 'week';
  calendarDate = new Date();
  showAppointmentList = false;
  selectedCalendarAppointment: AppointmentResponse | null = null;

  // HORARIO DE LA BARBERÍA (Admin → Horario)
  schedule: AdminSchedule | null = null;

  loadSchedule(): void {
    this.salonService.getAdminSchedule().pipe(refreshView(this.cdr)).subscribe({
      next: (schedule) => (this.schedule = schedule),
      // Sin horario, el calendario se pinta igual, sin las franjas cerradas
      error: () => undefined,
    });
  }

  /** Turnos de un día de la semana (1 = lunes … 7 = domingo), en minutos. */
  private shiftsFor(dayOfWeek: number): [number, number][] {
    const day = this.schedule?.weeklyHours.find((item) => item.dayOfWeek === dayOfWeek);
    if (!day) return [];
    const shifts: [string | null, string | null][] = [
      [day.morningStart, day.morningEnd],
      [day.afternoonStart, day.afternoonEnd],
    ];
    return shifts
      .filter(([start, end]) => start && end)
      .map(([start, end]): [number, number] => [timeToMinutes(start!), timeToMinutes(end!)]);
  }

  /** Horas que se pintan: las de apertura y, si alguna cita se sale, también la suya. */
  get calendarHours(): number[] {
    return this.memo('calendarHours', [this.schedule, this._appointments, this.calendarDate, this.calendarView], () => {
      const minutes = [1, 2, 3, 4, 5, 6, 7].flatMap((day) => this.shiftsFor(day).flat());
      for (const day of this.calendarDays) {
        for (const item of this.appointmentsForDay(day)) {
          minutes.push(timeToMinutes(item.startTime.substring(11)), timeToMinutes(item.endTime.substring(11)));
        }
      }
      if (minutes.length === 0) minutes.push(9 * 60, 20 * 60);
      const first = Math.floor(Math.min(...minutes) / 60);
      const last = Math.ceil(Math.max(...minutes) / 60);
      return Array.from({ length: Math.max(1, last - first) }, (_, i) => first + i);
    });
  }

  readonly hourPx = HOUR_PX;

  private minutesToTop(minutes: number): number {
    return ((minutes - this.calendarHours[0] * 60) / 60) * HOUR_PX;
  }

  /** Franjas cerradas y horas bloqueadas de un día. */
  bandsForDay(date: Date): CalendarBand[] {
    const key = this.getLocalDateKey(date);
    return this.memo('bands' + key, [this.schedule, this.calendarHours], () => {
      const schedule = this.schedule;
      if (!schedule) return [];
      const hours = this.calendarHours;
      const dayStart = hours[0] * 60;
      const dayEnd = (hours[hours.length - 1] + 1) * 60;
      const bands: CalendarBand[] = [];
      const add = (from: number, to: number, label: string, blocked = false) => {
        const start = Math.max(from, dayStart);
        const end = Math.min(to, dayEnd);
        if (end <= start) return;
        bands.push({ top: this.minutesToTop(start), height: ((end - start) / 60) * HOUR_PX, label, blocked });
      };

      const closure = schedule.closures.find(
        (item) => key >= item.startDate && key <= (item.endDate ?? item.startDate),
      );
      const shifts = closure ? [] : this.shiftsFor(((date.getDay() + 6) % 7) + 1);

      if (shifts.length === 0) {
        add(dayStart, dayEnd, closure?.reason || 'Cerrado');
        return bands;
      }

      let cursor = dayStart;
      for (const [start, end] of shifts) {
        add(cursor, start, '');
        cursor = end;
      }
      add(cursor, dayEnd, '');

      for (const slot of schedule.blockedSlots) {
        const startKey = slot.startTime.substring(0, 10);
        if (startKey !== key) continue;
        add(
          timeToMinutes(slot.startTime.substring(11)),
          timeToMinutes(slot.endTime.substring(11)),
          slot.reason || 'Bloqueado',
          true,
        );
      }
      return bands;
    });
  }

  /** Línea de la hora actual (null si queda fuera de lo que se ve). */
  get nowTop(): number | null {
    const now = new Date();
    const minutes = now.getHours() * 60 + now.getMinutes();
    const hours = this.calendarHours;
    if (minutes < hours[0] * 60 || minutes > (hours[hours.length - 1] + 1) * 60) return null;
    return this.minutesToTop(minutes);
  }

  get calendarDays(): Date[] {
    return this.calendarView === 'day'
      ? this.memo('calendarDay', [this.calendarDate], () => [new Date(this.calendarDate)])
      : this.weekDays;
  }

  /** Días de la semana del calendario. El domingo solo sale si la barbería abre o hay alguna cita. */
  get weekDays(): Date[] {
    return this.memo('weekDays', [this.calendarDate, this.schedule, this._appointments], () => {
      const monday = new Date(this.calendarDate);
      const offset = (monday.getDay() + 6) % 7;
      monday.setDate(monday.getDate() - offset);
      monday.setHours(0, 0, 0, 0);

      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      const count = this.shiftsFor(7).length > 0 || this.appointmentsForDay(sunday).length > 0 ? 7 : 6;
      return Array.from({ length: count }, (_, i) => {
        const date = new Date(monday);
        date.setDate(monday.getDate() + i);
        return date;
      });
    });
  }

  get calendarTitle(): string {
    return this.memo('calendarTitle', [this.calendarDate, this.calendarView], () => {
      const days = this.calendarDays;

      if (this.calendarView === 'day') {
        return FMT_FULL_DAY.format(days[0]);
      }

      const first = FMT_DAY_MONTH.format(days[0]);

      const last = FMT_DAY_MONTH_YEAR.format(days[days.length - 1]);

      return `${first} – ${last}`;
    });
  }

  isToday(date: Date): boolean {
    return this.getLocalDateKey(date) === this.getLocalDateKey(new Date());
  }

  moveCalendar(direction: number): void {
    const next = new Date(this.calendarDate);
    next.setDate(next.getDate() + direction * (this.calendarView === 'day' ? 1 : 7));
    this.calendarDate = next;
    this.selectedCalendarAppointment = null;
  }

  goToToday(): void {
    this.calendarDate = new Date();
    this.selectedCalendarAppointment = null;
  }

  setCalendarView(view: 'day' | 'week'): void {
    this.calendarView = view;
    this.selectedCalendarAppointment = null;
  }

  appointmentsForDay(date: Date): AppointmentResponse[] {
    const byDay = this.memo('appointmentsByDay', [this._appointments], () => {
      const map = new Map<string, AppointmentResponse[]>();

      for (const appointment of this._appointments) {
        if (appointment.status === 'CANCELLED') continue;
        const key = this.getDateKey(appointment.startTime);
        map.set(key, [...(map.get(key) ?? []), appointment]);
      }

      for (const list of map.values()) {
        list.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
      }

      return map;
    });

    return byDay.get(this.getLocalDateKey(date)) ?? [];
  }

  appointmentTop(dateTime: string): number {
    return this.minutesToTop(timeToMinutes(dateTime.substring(11)));
  }

  appointmentHeight(appointment: AppointmentResponse): number {
    const start = new Date(appointment.startTime).getTime();
    const end = new Date(appointment.endTime).getTime();
    const duration = Math.max(15, (end - start) / 60000);

    return Math.max(28, (duration / 60) * HOUR_PX - 3);
  }

  selectCalendarDate(date: Date): void {
    this.calendarDate = new Date(date);
    this.calendarView = 'day';
  }

  selectCalendarAppointment(appointment: AppointmentResponse): void {
    this.selectedCalendarAppointment = appointment;
    this.appointmentActionError = '';
    this.appointmentActionSuccess = '';
  }

  closeCalendarAppointment(): void {
    this.selectedCalendarAppointment = null;
  }

  // AVISOS DE LAS ACCIONES
  appointmentActionError = '';
  private _actionSuccess = '';
  private actionSuccessTimer: ReturnType<typeof setTimeout> | undefined;

  get appointmentActionSuccess(): string {
    return this._actionSuccess;
  }

  /** El aviso de que todo ha ido bien se quita solo. */
  set appointmentActionSuccess(message: string) {
    clearTimeout(this.actionSuccessTimer);
    this._actionSuccess = message;
    if (!message) return;
    this.actionSuccessTimer = setTimeout(() => {
      this._actionSuccess = '';
      this.cdr.markForCheck();
    }, 7000);
  }

  processingAppointmentId: number | null = null;

  readonly navigation: {
    id: AdminSection;
    label: string;
    icon: IconName;
    group: 'general' | 'business';
  }[] = [
    { id: 'resumen', label: 'Resumen', icon: 'home', group: 'general' },
    { id: 'citas', label: 'Citas', icon: 'calendar', group: 'general' },
    { id: 'clientes', label: 'Clientes', icon: 'users', group: 'general' },
    { id: 'servicios', label: 'Servicios', icon: 'scissors', group: 'general' },
    { id: 'horario', label: 'Horario', icon: 'clock', group: 'general' },
    { id: 'finanzas', label: 'Finanzas', icon: 'chart', group: 'business' },
    { id: 'galeria', label: 'Galería', icon: 'image', group: 'business' },
    { id: 'actividad', label: 'Actividad', icon: 'activity', group: 'business' },
    { id: 'cuenta', label: 'Mi cuenta', icon: 'settings', group: 'business' },
  ];

  /** Pestañas de la barra inferior del móvil; el resto está en «Más». */
  readonly mobileTabs: AdminSection[] = ['resumen', 'citas', 'clientes', 'finanzas'];

  get mobileNavigation() {
    return this.navigation.filter((item) => this.mobileTabs.includes(item.id));
  }

  get moreNavigation() {
    return this.navigation.filter((item) => !this.mobileTabs.includes(item.id));
  }

  constructor() {
    this.loadAppointments();
    this.loadSchedule();

    // La sección va en la URL (?s=citas): recargar o volver atrás la conserva.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const requested = params.get('s') as AdminSection | null;
      const section = requested && SECTIONS.includes(requested) ? requested : 'resumen';
      if (section !== this.activeSection) this.activateSection(section);

      // La ficha de un cliente también va en la URL (?s=clientes&c=12): atrás vuelve a la lista
      const clientId = section === 'clientes' ? Number(params.get('c')) || null : null;
      if (clientId === null) {
        if (this.selectedClient) this.resetClientDetails();
      } else if (this.selectedClient?.id !== clientId) {
        this.pendingClientId = clientId;
        this.openPendingClient();
      }
      this.cdr.markForCheck();
    });
  }

  selectSection(section: AdminSection): void {
    this.closeMobileMenu();
    this.activateSection(section);
    void this.router.navigate([], { queryParams: { s: section === 'resumen' ? null : section } });
  }

  private activateSection(section: AdminSection): void {
    // Al salir de Horario puede haber cambiado lo que se ve en el calendario
    if (this.activeSection === 'horario') this.loadSchedule();
    this.activeSection = section;
    this.selectedCalendarAppointment = null;
    this.appointmentActionError = '';
    this.appointmentActionSuccess = '';

    if (section !== 'clientes') this.resetClientDetails();
    if (section === 'clientes') this.loadClients();
    if (section === 'servicios') this.loadServices();
    if (section === 'cuenta') this.loadAccount();
  }

  // GESTIÓN DE CLIENTES

  loadClients(): void {
    if (this.loadingClients) {
      return;
    }

    this.loadingClients = true;
    this.clientsError = '';

    this.salonService.getAdminClients().pipe(refreshView(this.cdr)).subscribe({
      next: (clients) => {
        this.clients = clients ?? [];
        this.openPendingClient();
        this.loadingClients = false;
      },
      error: (error) => {
        console.error('Error al cargar los clientes:', error);

        this.clientsError =
          error.status === 401 || error.status === 403
            ? 'No tienes autorización para consultar los clientes. Comprueba tu sesión de administrador.'
            : 'No se han podido cargar los clientes. Comprueba que el backend está funcionando e inténtalo de nuevo.';

        this.loadingClients = false;
      },
    });
  }

  private emptyServiceForm(): SalonServiceRequest {
    return { name: '', description: '', price: 0, durationMinutes: 45 };
  }

  loadServices(): void {
    if (this.loadingServices) return;
    this.loadingServices = true;
    this.servicesError = '';
    this.salonService.getAdminServices().pipe(refreshView(this.cdr)).subscribe({
      next: (items) => {
        this.services = items ?? [];
        this.loadingServices = false;
        // «Nueva cita» se abrió antes de tener el catálogo
        if (this.showNewAppointmentModal && this.newAppointmentForm.serviceId === null) {
          this.newAppointmentForm.serviceId = this.services.find((service) => service.active)?.id ?? null;
          this.onNewAppointmentDateChange();
        }
      },
      error: (error) => {
        this.servicesError = error.status === 401 || error.status === 403
          ? 'No tienes permisos para gestionar los servicios.'
          : 'No se han podido cargar los servicios.';
        this.loadingServices = false;
      },
    });
  }

  editService(service: SalonService): void {
    this.editingServiceId = service.id;
    this.serviceForm = { name: service.name, description: service.description, price: service.price, durationMinutes: service.durationMinutes };
    this.serviceSuccess = '';
    this.servicesError = '';
    this.showServiceForm = true;
  }

  newService(): void {
    this.resetServiceForm();
    this.serviceSuccess = '';
    this.servicesError = '';
    this.showServiceForm = true;
  }

  resetServiceForm(): void {
    this.showServiceForm = false;
    this.editingServiceId = null;
    this.serviceForm = this.emptyServiceForm();
  }

  saveService(): void {
    const request: SalonServiceRequest = {
      name: this.serviceForm.name.trim(),
      description: this.serviceForm.description?.trim() || null,
      price: Number(this.serviceForm.price),
      durationMinutes: Number(this.serviceForm.durationMinutes),
    };
    if (!request.name || !Number.isFinite(request.price) || request.price < 0 || !Number.isInteger(request.durationMinutes) || request.durationMinutes < 5) {
      this.servicesError = 'Revisa el nombre, el precio y la duración (mínimo 5 minutos).';
      return;
    }
    this.servicesError = '';
    const request$ = this.editingServiceId === null
      ? this.salonService.createService(request)
      : this.salonService.updateService(this.editingServiceId, request);
    request$.pipe(refreshView(this.cdr)).subscribe({
      next: () => { this.serviceSuccess = this.editingServiceId === null ? 'Servicio creado.' : 'Servicio actualizado.'; this.resetServiceForm(); this.loadServices(); },
      error: (error) => { this.servicesError = error.error?.message ?? 'No se ha podido guardar el servicio.'; },
    });
  }

  async deactivateService(service: SalonService): Promise<void> {
    if (!service.active) return;
    const confirmed = await this.dialogs.confirm({
      title: `¿Desactivar «${service.name}»?`,
      message: 'Dejará de poder reservarse. Puedes reactivarlo cuando quieras.',
      confirmLabel: 'Desactivar',
      danger: true,
    });
    if (!confirmed) return;
    this.salonService.deactivateService(service.id).pipe(refreshView(this.cdr)).subscribe({
      next: () => { this.serviceSuccess = `«${service.name}» se ha desactivado.`; this.loadServices(); },
      error: (error) => { this.servicesError = error.error?.message ?? 'No se ha podido desactivar el servicio.'; },
    });
  }

  reactivateService(service: SalonService): void {
    if (service.active) return;
    this.servicesError = '';
    this.serviceSuccess = '';
    this.salonService.reactivateService(service.id).pipe(refreshView(this.cdr)).subscribe({
      next: () => { this.serviceSuccess = `«${service.name}» vuelve a estar disponible para reservar.`; this.loadServices(); },
      error: (error) => { this.servicesError = error.error?.message ?? 'No se ha podido reactivar el servicio.'; },
    });
  }

  // MI CUENTA (ADMINISTRADOR)

  accountName = '';
  accountEmail = '';
  savingAccount = false;
  accountMessage = '';
  accountError = '';
  passwordForm = { current: '', next: '', confirm: '' };
  savingPassword = false;
  passwordMessage = '';
  passwordError = '';

  private loadAccount(): void {
    const user = this.auth.getUser();
    this.accountName = user?.name ?? '';
    this.accountEmail = user?.email ?? '';
    this.accountMessage = '';
    this.accountError = '';
    this.passwordMessage = '';
    this.passwordError = '';
  }

  get adminPhone(): string {
    return this.auth.getUser()?.phone ?? '';
  }

  saveAccount(): void {
    if (this.savingAccount) return;

    const name = this.accountName.trim();
    const email = this.accountEmail.trim().toLowerCase() || null;
    this.accountMessage = '';
    this.accountError = '';

    if (!name) {
      this.accountError = 'El nombre no puede estar vacío.';
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.accountError = 'El correo no tiene un formato válido.';
      return;
    }

    this.savingAccount = true;
    this.salonService.updateProfile({ name, email }).pipe(refreshView(this.cdr)).subscribe({
      next: (response) => {
        this.savingAccount = false;
        this.auth.saveSession(response);
        this.accountName = response.name;
        this.accountEmail = response.email ?? '';
        this.accountMessage = 'Tus datos se han guardado.';
      },
      error: (error) => {
        this.savingAccount = false;
        this.accountError = error.error?.message ?? 'No se han podido guardar tus datos.';
      },
    });
  }

  savePassword(): void {
    if (this.savingPassword) return;

    const { current, next, confirm } = this.passwordForm;
    this.passwordMessage = '';
    this.passwordError = '';

    if (!current || !next) {
      this.passwordError = 'Escribe la contraseña actual y la nueva.';
      return;
    }
    if (next.length < 8 || next.length > 72) {
      this.passwordError = 'La nueva contraseña debe tener entre 8 y 72 caracteres.';
      return;
    }
    if (next !== confirm) {
      this.passwordError = 'Las contraseñas nuevas no coinciden.';
      return;
    }

    this.savingPassword = true;
    this.salonService
      .changePassword({ currentPassword: current, newPassword: next })
      .pipe(refreshView(this.cdr))
      .subscribe({
        next: () => {
          this.savingPassword = false;
          this.passwordForm = { current: '', next: '', confirm: '' };
          this.passwordMessage = 'Contraseña cambiada. La próxima vez entra con la nueva.';
        },
        error: (error) => {
          this.savingPassword = false;
          this.passwordError = error.error?.message ?? 'No se ha podido cambiar la contraseña.';
        },
      });
  }

  loadAppointments(): void {
    if (this.loadingAppointments) {
      return;
    }

    this.loadingAppointments = true;
    this.appointmentsError = '';

    this.salonService.getAllAppointments().pipe(refreshView(this.cdr)).subscribe({
      next: (appointments) => {
        this.appointments = [...(appointments ?? [])].sort(
          (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime(),
        );

        this.loadingAppointments = false;
      },
      error: (error) => {
        console.error('Error al cargar las citas del administrador:', error);

        this.appointmentsError =
          error.status === 401 || error.status === 403
            ? 'No tienes autorización para consultar las citas. Comprueba que has iniciado sesión con una cuenta de administrador.'
            : 'No se han podido cargar las citas. Comprueba que el backend está funcionando e inténtalo de nuevo.';

        this.loadingAppointments = false;
      },
    });
  }

  // FILTROS DE CITAS

  get filteredAppointments(): AppointmentResponse[] {
    return this.memo('filteredAppointments', [this._appointments, this.appointmentSearch, this.appointmentStatusFilter, this.appointmentDateFilter], () => {
      const search = this.appointmentSearch.trim().toLocaleLowerCase('es');

      return this.appointments.filter((appointment) => {
        const matchesSearch =
          !search ||
          (appointment.clientName ?? '').toLocaleLowerCase('es').includes(search) ||
          (appointment.serviceName ?? '').toLocaleLowerCase('es').includes(search) ||
          (appointment.clientPhone ?? '').includes(search) ||
          String(appointment.id).includes(search) ||
          String(appointment.clientId).includes(search);

        const matchesStatus =
          this.appointmentStatusFilter === 'ALL' ||
          appointment.status === this.appointmentStatusFilter;

        const matchesDate =
          !this.appointmentDateFilter ||
          this.getDateKey(appointment.startTime) === this.appointmentDateFilter;

        return matchesSearch && matchesStatus && matchesDate;
      });
    });
  }

  // Los listados largos se pintan por tramos
  appointmentsShown = PAGE_SIZE;

  showMoreAppointments(): void {
    this.appointmentsShown += PAGE_SIZE;
  }

  clearAppointmentFilters(): void {
    this.appointmentsShown = PAGE_SIZE;
    this.appointmentSearch = '';
    this.appointmentStatusFilter = 'ALL';
    this.appointmentDateFilter = '';
  }

  // CANCELACIÓN DE CITAS

  async cancelAppointment(appointment: AppointmentResponse): Promise<void> {
    if (
      this.processingAppointmentId !== null ||
      appointment.status === 'CANCELLED' ||
      appointment.status === 'COMPLETED' ||
      appointment.status === 'NO_SHOW'
    ) {
      return;
    }

    const confirmed = await this.dialogs.confirm({
      title: `¿Cancelar la cita de ${appointment.clientName}?`,
      message:
        `${this.formatDate(appointment.startTime)} a las ${this.formatTime(appointment.startTime)}. El hueco quedará libre.` +
        (appointment.paidOnline ? `\n\nLa pagó por la web: se le devolverán los ${this.formatPrice(appointment.totalPrice)} enteros.` : ''),
      confirmLabel: 'Cancelar cita',
      cancelLabel: 'Volver',
      danger: true,
    });

    if (!confirmed || this.processingAppointmentId !== null) {
      return;
    }

    this.processingAppointmentId = appointment.id;
    this.appointmentActionError = '';
    this.appointmentActionSuccess = '';

    this.salonService.cancelAppointment(appointment.id).pipe(refreshView(this.cdr)).subscribe({
      next: (updatedAppointment) => {
        this.onAppointmentUpdated(updatedAppointment);

        this.appointmentActionSuccess = `La cita #${appointment.id} se ha cancelado correctamente.`;

        this.processingAppointmentId = null;
      },
      error: (error) => {
        console.error('Error al cancelar la cita:', error);

        this.appointmentActionError =
          error.error?.message ??
          'No se ha podido cancelar la cita. Puede que ya se haya cancelado o que no tengas permisos suficientes.';

        this.processingAppointmentId = null;
      },
    });
  }

  // CIERRE DE CITAS PASADAS
  //
  // Las reservas quedan confirmadas al momento. Cuando la cita ya ha empezado,
  // el administrador indica si el cliente vino (completada) o no se presentó.
  // Si no hace nada, el backend la completa sola a las 00:00 (al terminar el día),
  // así que solo quedan por cerrar las citas del día en curso.

  isAwaitingClosure(appointment: AppointmentResponse): boolean {
    return (
      (appointment.status === 'CONFIRMED' || appointment.status === 'PENDING') &&
      new Date(appointment.startTime).getTime() <= Date.now()
    );
  }

  /**
   * Corregir una cita ya cerrada: una completada que en realidad fue una falta
   * (para empezar las penalizaciones) o una falta marcada por error.
   */
  canCorrect(appointment: AppointmentResponse): boolean {
    return (
      (appointment.status === 'COMPLETED' && new Date(appointment.startTime).getTime() <= Date.now()) ||
      appointment.status === 'NO_SHOW'
    );
  }

  /** Se puede marcar como completada cualquier cita confirmada de hoy (o anterior). */
  canComplete(appointment: AppointmentResponse): boolean {
    return (
      (appointment.status === 'CONFIRMED' || appointment.status === 'PENDING') &&
      this.getDateKey(appointment.startTime) <= this.getLocalDateKey(new Date())
    );
  }

  get appointmentsToClose(): AppointmentResponse[] {
    return this.memo('appointmentsToClose', [this._appointments, this.minute], () => {
      return this.appointments
        .filter((appointment) => this.isAwaitingClosure(appointment))
        .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
    });
  }

  /** Momento en que el sistema la completará si nadie la cierra antes. */
  autoCompleteLabel(appointment: AppointmentResponse): string {
    // Las de hoy se completan a medianoche. Una de un día anterior solo puede
    // seguir abierta si el servidor estuvo apagado: se completará al arrancar.
    return this.getDateKey(appointment.startTime) === this.getLocalDateKey(new Date())
      ? 'Si no la cierras, se completará sola a las 00:00'
      : 'Se completará automáticamente en breve';
  }

  async closeAppointment(appointment: AppointmentResponse, result: 'COMPLETED' | 'NO_SHOW'): Promise<void> {
    const correction = this.canCorrect(appointment);
    const allowed =
      correction || (result === 'COMPLETED' ? this.canComplete(appointment) : this.isAwaitingClosure(appointment));

    if (this.processingAppointmentId !== null || !allowed) {
      return;
    }

    if (correction && result === 'COMPLETED') {
      const confirmed = await this.dialogs.confirm({
        title: `¿${appointment.clientName} sí vino?`,
        message: 'Se quita la falta. Si por ella pagaba por adelantado, deja de hacerlo.',
        confirmLabel: 'Quitar la falta',
        cancelLabel: 'Volver',
      });
      if (!confirmed || this.processingAppointmentId !== null) return;
    }

    if (result === 'NO_SHOW') {
      const confirmed = await this.dialogs.confirm({
        title: `¿${appointment.clientName} no se presentó?`,
        message:
          `Cita del ${this.formatDate(appointment.startTime)} a las ${this.formatTime(appointment.startTime)}.` +
          (correction ? ' Aunque salga como completada, cuenta como falta: se quita su cobro.' : '') +
          '\n\nA la primera falta se le avisa por Telegram; a la segunda tendrá que pagar sus reservas por adelantado, con recargo.',
        confirmLabel: 'No se presentó',
        cancelLabel: 'Volver',
        danger: true,
      });
      if (!confirmed || this.processingAppointmentId !== null) return;
    }

    this.processingAppointmentId = appointment.id;
    this.appointmentActionError = '';
    this.appointmentActionSuccess = '';

    const request$ =
      result === 'COMPLETED'
        ? this.salonService.completeAppointment(appointment.id)
        : this.salonService.markNoShow(appointment.id);

    request$.pipe(refreshView(this.cdr)).subscribe({
      next: (updated) => {
        this.onAppointmentUpdated(updated);
        this.appointmentActionSuccess =
          appointment.status === 'NO_SHOW'
            ? `Falta quitada a ${appointment.clientName}.`
            : appointment.status === 'COMPLETED'
              ? `Falta anotada a ${appointment.clientName}: la cita cuenta como no presentada.`
              : result === 'COMPLETED'
                ? `La cita #${appointment.id} se ha marcado como completada.`
                : `La cita #${appointment.id} se ha marcado como no presentada.`;
        this.processingAppointmentId = null;
        if (result === 'NO_SHOW') void this.suggestBlockAfterNoShows(updated);
        if (result === 'NO_SHOW' || appointment.status === 'NO_SHOW') this.refreshClient(updated.clientId);
      },
      error: (error) => {
        this.appointmentActionError = error.error?.message ?? 'No se ha podido cerrar la cita.';
        this.processingAppointmentId = null;
      },
    });
  }

  // CONTROL DE NO PRESENTADOS

  /** A partir de este número de citas sin presentarse se propone bloquear al cliente. */
  readonly noShowBlockThreshold = 3;

  /** Citas en las que cada cliente no se presentó (según las citas cargadas). */
  get noShowsByClient(): Map<number, number> {
    return this.memo('noShowsByClient', [this._appointments], () => {
      const counts = new Map<number, number>();
      for (const appointment of this.appointments) {
        if (appointment.status === 'NO_SHOW') {
          counts.set(appointment.clientId, (counts.get(appointment.clientId) ?? 0) + 1);
        }
      }
      return counts;
    });
  }

  noShowsFor(clientId: number): number {
    return this.noShowsByClient.get(clientId) ?? 0;
  }

  /** Para la ficha de cliente: el dato del servidor o, si no, el de las citas cargadas. */
  clientNoShows(client: AdminClient): number {
    return Math.max(client.noShowCount ?? 0, this.noShowsFor(client.id));
  }

  private async suggestBlockAfterNoShows(appointment: AppointmentResponse): Promise<void> {
    const count = this.noShowsFor(appointment.clientId);
    const client = this.clients.find((c) => c.id === appointment.clientId);
    if (count < this.noShowBlockThreshold || client?.blocked) return;

    const block = await this.dialogs.confirm({
      title: `${appointment.clientName} ya lleva ${count} citas sin presentarse`,
      message: '¿Quieres bloquearlo? No podrá reservar por la web hasta que lo desbloquees (desde Clientes).',
      confirmLabel: 'Bloquear',
      cancelLabel: 'Ahora no',
      danger: true,
    });
    if (!block) return;

    this.salonService
      .setAdminClientBlocked(appointment.clientId, true)
      .pipe(refreshView(this.cdr))
      .subscribe({
        next: (updated) => {
          this.clients = this.clients.map((c) => (c.id === updated.id ? updated : c));
          this.appointmentActionSuccess = `${updated.name} está bloqueado por no presentarse a ${count} citas.`;
        },
        error: (error) => {
          this.appointmentActionError = error.error?.message ?? 'No se ha podido bloquear al cliente.';
        },
      });
  }

  // CAMBIAR LA HORA DE UNA CITA

  reschedulingAppointment: AppointmentResponse | null = null;

  onRescheduled(updated: AppointmentResponse): void {
    this.reschedulingAppointment = null;
    this.onAppointmentUpdated(updated);
    this.appointmentActionError = '';
    this.appointmentActionSuccess = `Cita #${updated.id} movida al ${this.formatDate(updated.startTime)} a las ${this.formatTime(updated.startTime)}. El cliente recibe el aviso por Telegram.`;
  }

  // COBROS

  paymentLabel(method: PaymentMethod | null | undefined): string {
    return method ? PAYMENT_METHOD_LABELS[method] : 'Sin registrar';
  }

  registerPayment(appointment: AppointmentResponse, value: string): void {
    const paymentMethod = (value || null) as PaymentMethod | null;

    if (this.processingAppointmentId !== null || appointment.status === 'CANCELLED') {
      return;
    }

    this.processingAppointmentId = appointment.id;
    this.appointmentActionError = '';
    this.appointmentActionSuccess = '';

    this.salonService
      .registerPayment(appointment.id, paymentMethod)
      .pipe(refreshView(this.cdr))
      .subscribe({
        next: (updated) => {
          this.onAppointmentUpdated(updated);
          this.appointmentActionSuccess = paymentMethod
            ? `Cobro de la cita #${appointment.id} registrado: ${this.paymentLabel(paymentMethod)}.`
            : `Se ha eliminado el cobro de la cita #${appointment.id}.`;
          this.processingAppointmentId = null;
        },
        error: (error) => {
          this.appointmentActionError =
            error.error?.message ?? 'No se ha podido registrar el cobro.';
          this.processingAppointmentId = null;
        },
      });
  }

  // Sustituye una cita actualizada sin volver a descargar todo el listado.
  onAppointmentUpdated(updated: AppointmentResponse): void {
    this.appointments = this.appointments.map((item) =>
      item.id === updated.id ? { ...item, ...updated } : item,
    );

    if (this.selectedCalendarAppointment?.id === updated.id) {
      this.selectedCalendarAppointment = { ...this.selectedCalendarAppointment, ...updated };
    }

    this.clientAppointments = this.clientAppointments.map((item) =>
      item.id === updated.id ? { ...item, ...updated } : item,
    );
  }

  // GESTIÓN DE CLIENTES: NOMBRE, BLOQUEO Y ELIMINACIÓN

  processingClientId: number | null = null;

  get newAppointmentClient(): AdminClient | null {
    const id = this.newAppointmentForm.clientId;
    return id === null ? null : (this.clients.find((c) => c.id === Number(id)) ?? null);
  }

  /** Clientes a los que se puede reservar cita (los bloqueados no). */
  get bookableClients(): AdminClient[] {
    return this.memo('bookableClients', [this.clients], () => this.clients.filter((c) => !c.blocked));
  }

  async renameClient(client: AdminClient): Promise<void> {
    if (this.processingClientId !== null) return;

    const name = (
      await this.dialogs.prompt({
        title: 'Editar nombre',
        message: 'Después el cliente ya no podrá cambiarlo desde su cuenta.',
        label: 'Nombre completo',
        value: client.name,
        maxLength: 100,
        confirmLabel: 'Guardar nombre',
      })
    )?.trim();

    if (!name || name === client.name) return;
    if (name.length > 100) {
      this.appointmentActionError = 'El nombre no puede superar los 100 caracteres.';
      return;
    }

    this.runClientAction(client, this.salonService.renameAdminClient(client.id, name), (updated) =>
      `El nombre se ha cambiado a «${updated.name}». El cliente ya no podrá modificarlo.`,
    );
  }

  async toggleClientBlocked(client: AdminClient): Promise<void> {
    if (this.processingClientId !== null) return;

    const block = !client.blocked;
    const confirmed = await this.dialogs.confirm({
      title: `¿${block ? 'Bloquear' : 'Desbloquear'} a ${client.name}?`,
      message: block
        ? 'No podrá iniciar sesión ni reservar citas hasta que lo desbloquees. Sus citas ya reservadas se mantienen.'
        : 'Podrá volver a iniciar sesión y reservar.',
      confirmLabel: block ? 'Bloquear' : 'Desbloquear',
      danger: block,
    });
    if (!confirmed) return;

    this.runClientAction(client, this.salonService.setAdminClientBlocked(client.id, block), (updated) =>
      block ? `${updated.name} está bloqueado.` : `${updated.name} se ha desbloqueado.`,
    );
  }

  async deleteClient(client: AdminClient): Promise<void> {
    if (this.processingClientId !== null) return;

    const confirmed = await this.dialogs.confirm({
      title: `¿Eliminar a ${client.name}?`,
      message:
        `Se borrarán su nombre, teléfono (${client.phone}), email y contraseña, y se cancelarán sus citas futuras. ` +
        'Las citas pasadas se conservan de forma anónima para la contabilidad.\n\nNo se puede deshacer.',
      confirmLabel: 'Eliminar cliente',
      danger: true,
    });
    if (!confirmed) return;

    this.processingClientId = client.id;
    this.appointmentActionError = '';
    this.appointmentActionSuccess = '';

    this.salonService.deleteAdminClient(client.id).pipe(refreshView(this.cdr)).subscribe({
      next: ({ cancelledAppointments }) => {
        this.processingClientId = null;
        this.clients = this.clients.filter((c) => c.id !== client.id);
        if (this.selectedClient?.id === client.id) this.closeClientDetails();
        this.appointmentActionSuccess =
          `${client.name} se ha eliminado.` +
          (cancelledAppointments > 0
            ? ` Se han cancelado ${cancelledAppointments} citas futuras.`
            : '');
        if (cancelledAppointments > 0) this.loadAppointments();
      },
      error: (error) => {
        this.processingClientId = null;
        this.appointmentActionError = error.error?.message ?? 'No se ha podido eliminar el cliente.';
      },
    });
  }

  private runClientAction(
    client: AdminClient,
    request: Observable<AdminClient>,
    successMessage: (updated: AdminClient) => string,
  ): void {
    this.processingClientId = client.id;
    this.appointmentActionError = '';
    this.appointmentActionSuccess = '';

    request.pipe(refreshView(this.cdr)).subscribe({
      next: (updated) => {
        this.processingClientId = null;
        this.clients = this.clients.map((c) => (c.id === updated.id ? updated : c));
        if (this.selectedClient?.id === updated.id) this.selectedClient = updated;
        this.appointmentActionSuccess = successMessage(updated);
      },
      error: (error) => {
        this.processingClientId = null;
        this.appointmentActionError = error.error?.message ?? 'No se ha podido actualizar el cliente.';
      },
    });
  }

  /** Vuelve a pedir un cliente (faltas y penalización) tras cambiarle algo. */
  private refreshClient(clientId: number): void {
    this.salonService.getAdminClient(clientId).pipe(refreshView(this.cdr)).subscribe({
      next: (client) => {
        this.clients = this.clients.map((c) => (c.id === client.id ? client : c));
        if (this.selectedClient?.id === client.id) this.selectedClient = client;
      },
      error: () => undefined,
    });
  }

  async liftPenalty(client: AdminClient): Promise<void> {
    if (this.processingClientId !== null) return;
    const confirmed = await this.dialogs.confirm({
      title: client.penalized ? `¿Quitar la penalización a ${client.name}?` : `¿Quitar el aviso a ${client.name}?`,
      message: client.penalized
        ? 'Podrá reservar sin pagar por adelantado y vuelve a estar al día.'
        : 'Volverá a estar al día: hará falta que falte dos veces más para que pague por adelantado.',
      confirmLabel: client.penalized ? 'Quitar penalización' : 'Quitar el aviso',
    });
    if (!confirmed) return;
    this.runClientAction(client, this.salonService.liftPenalty(client.id), (updated) =>
      client.penalized ? `${updated.name} ya no tiene que pagar por adelantado.` : `${updated.name} vuelve a estar al día.`,
    );
  }

  retryRefund(appointment: AppointmentResponse): void {
    if (this.processingAppointmentId !== null) return;
    this.processingAppointmentId = appointment.id;
    this.appointmentActionError = '';
    this.appointmentActionSuccess = '';
    this.salonService.retryRefund(appointment.id).pipe(refreshView(this.cdr)).subscribe({
      next: (updated) => {
        this.processingAppointmentId = null;
        this.onAppointmentUpdated(updated);
        if (updated.refundPending) {
          this.appointmentActionError = 'Stripe sigue sin aceptar la devolución. Revísala en el panel de Stripe.';
        } else {
          this.appointmentActionSuccess = `Devolución de ${this.formatPrice(updated.refundedAmount ?? 0)} hecha.`;
        }
      },
      error: (error) => {
        this.processingAppointmentId = null;
        this.appointmentActionError = error.error?.message ?? 'No se ha podido hacer la devolución.';
      },
    });
  }

  // FICHA DE CLIENTE E HISTORIAL

  /** Desde la ventana «¿A qué cita no vino?» */
  markNoShowFromPicker(appointment: AppointmentResponse): void {
    this.showNoShowPicker = false;
    void this.closeAppointment(appointment, 'NO_SHOW');
  }

  /** Abre la ficha y la pone en la URL. */
  openClientDetails(client: AdminClient): void {
    this.showClient(client);
    void this.router.navigate([], { queryParams: { s: 'clientes', c: client.id } });
  }

  /** Desde otra sección (el detalle de una cita): la ficha del cliente. */
  openClientById(clientId: number): void {
    this.selectedCalendarAppointment = null;
    void this.router.navigate([], { queryParams: { s: 'clientes', c: clientId } });
  }

  private openPendingClient(): void {
    if (this.pendingClientId === null || this.clients.length === 0) return;
    const client = this.clients.find((c) => c.id === this.pendingClientId);
    this.pendingClientId = null;
    if (client) this.showClient(client);
    else void this.router.navigate([], { queryParams: { s: 'clientes' } });
  }

  private showClient(client: AdminClient): void {
    if (this.selectedClient?.id !== client.id) {
      this.clientTab = 'upcoming';
      this.showNoShowPicker = false;
      this.noShowPickerShown = 8;
      window.scrollTo({ top: 0 });
    }
    this.selectedClient = client;
    this.loadingClientAppointments = true;
    this.clientAppointmentsError = false;
    this.showAllHistory = false;
    this.clientAppointments = [];
    this.appointmentActionError = '';
    this.appointmentActionSuccess = '';
    this.salonService.getAdminClientAppointments(client.id).pipe(refreshView(this.cdr)).subscribe({
      next: (res) => {
        // Se puede haber abierto otra ficha mientras tanto
        if (this.selectedClient?.id !== client.id) return;
        this.clientAppointments = res ?? [];
        this.loadingClientAppointments = false;
      },
      error: (err) => {
        console.error('Error al cargar historial del cliente:', err);
        if (this.selectedClient?.id !== client.id) return;
        this.clientAppointmentsError = true;
        this.loadingClientAppointments = false;
      },
    });
  }

  /** Lo importante de un cliente, a partir de todas sus citas. */
  get clientSummary() {
    return this.memo('clientSummary', [this.clientAppointments, this.minute], () => {
      const now = Date.now();
      const items = [...this.clientAppointments].sort((a, b) => b.startTime.localeCompare(a.startTime));
      const upcoming = items
        .filter((item) => this.isActive(item) && new Date(item.endTime).getTime() > now)
        .reverse();
      const done = items.filter((item) => item.status === 'COMPLETED');

      const services = new Map<string, number>();
      for (const item of done) {
        const supplement = this.supplementName(item);
        const name = item.serviceName + (supplement ? ` + ${supplement}` : '');
        services.set(name, (services.get(name) ?? 0) + 1);
      }

      const first = done[done.length - 1];
      const days = first ? (new Date(done[0].startTime).getTime() - new Date(first.startTime).getTime()) / 86_400_000 : 0;

      return {
        upcoming,
        past: items.filter((item) => !upcoming.includes(item)),
        noShowList: items.filter((item) => item.status === 'NO_SHOW'),
        // Citas ya empezadas que se pueden marcar como falta (las de hoy sin cerrar o completadas)
        noShowCandidates: items.filter(
          (item) =>
            new Date(item.startTime).getTime() <= now &&
            (item.status === 'COMPLETED' || item.status === 'CONFIRMED'),
        ),
        keptTotal: items.reduce((sum, item) => sum + Number(item.keptAmount ?? 0), 0),
        lastVisit: done[0]?.startTime ?? '',
        visits: done.length,
        spent: done.reduce((sum, item) => sum + priceOf(item), 0),
        noShows: items.filter((item) => item.status === 'NO_SHOW').length,
        // Con tres visitas ya se ve una costumbre
        every: done.length >= 3 ? Math.round(days / (done.length - 1)) : 0,
        usual: done.length >= 3 ? [...services.entries()].sort((a, b) => b[1] - a[1])[0][0] : '',
      };
    });
  }

  /** Vuelve a la lista de clientes. */
  closeClientDetails(): void {
    this.resetClientDetails();
    void this.router.navigate([], { queryParams: { s: 'clientes' } });
  }

  private resetClientDetails(): void {
    this.selectedClient = null;
    this.clientAppointments = [];
    this.pendingClientId = null;
  }

  // NUEVA CITA PRESENCIAL (ADMIN)

  /** Desde una ficha, con el cliente ya elegido. */
  openNewAppointmentModal(clientId: number | null = null): void {
    if (this.clients.length === 0) {
      this.loadClients();
    }
    if (this.services.length === 0) {
      this.loadServices();
    }
    const today = this.getLocalDateKey(new Date());
    this.newAppointmentForm = {
      // Si no viene de una ficha se elige a mano: con uno ya puesto es fácil equivocarse
      clientId,
      serviceId: this.services.find((service) => service.active)?.id ?? null,
      date: today,
      time: '',
      beardSupplement: 'NONE',
      notes: '',
    };
    this.customTime = false;
    this.newAppointmentError = '';
    this.newAppointmentSuccess = '';
    this.showNewAppointmentModal = true;
    this.onNewAppointmentDateChange();
  }

  // ALTA PRESENCIAL DE CLIENTE

  openNewClientModal(fromAppointment = false): void {
    this.newClientForAppointment = fromAppointment;
    this.newClientForm = { name: '', phone: '' };
    this.newClientError = '';
    this.showNewClientModal = true;
  }

  closeNewClientModal(): void {
    this.showNewClientModal = false;
    this.newClientError = '';
  }

  /** Acepta "600 111 222", "0034600111222" o "+34600111222"; sin prefijo se usa +34. */
  private normalizePhone(value: string): string {
    let phone = value.replace(/[\s().-]/g, '');

    if (phone.startsWith('00')) phone = '+' + phone.slice(2);
    if (!phone.startsWith('+')) phone = '+34' + phone;

    return phone;
  }

  submitNewClient(): void {
    const name = this.newClientForm.name.trim();
    const phone = this.normalizePhone(this.newClientForm.phone);

    if (!name || !/^\+[1-9]\d{7,14}$/.test(phone)) {
      this.newClientError = 'Indica el nombre completo y un teléfono válido.';
      return;
    }

    this.creatingClient = true;
    this.newClientError = '';

    this.salonService
      .createInPersonClient(name, phone)
      .pipe(refreshView(this.cdr))
      .subscribe({
        next: (client) => {
          this.creatingClient = false;
          this.clients = [...this.clients, client].sort((a, b) => a.name.localeCompare(b.name, 'es'));

          if (this.newClientForAppointment) {
            this.newAppointmentForm.clientId = client.id;
          }

          this.appointmentActionSuccess =
            `${client.name} se ha dado de alta. Para activar su cuenta, que entre en la web ` +
            `en «Activa tu cuenta» con su teléfono (${client.phone}).`;
          this.closeNewClientModal();
        },
        error: (error) => {
          this.creatingClient = false;
          this.newClientError =
            error.status === 409
              ? 'Ya existe un cliente con este teléfono: búscalo en la lista.'
              : error.status === 404 || error.status === 405
                ? 'El servidor no reconoce esta acción: reinicia el backend para cargar la última versión.'
                : error.status === 0
                  ? 'No se ha podido conectar con el servidor.'
                  : (error.error?.message ??
                    `No se ha podido dar de alta al cliente (error ${error.status}).`);
        },
      });
  }

  registrationSourceLabel(client: AdminClient): string {
    return { WEB: 'Web', WHATSAPP: 'WhatsApp', IN_PERSON: 'Presencial' }[client.registrationSource];
  }

  closeNewAppointmentModal(): void {
    this.showNewAppointmentModal = false;
    this.newAppointmentError = '';
    this.newAppointmentSuccess = '';
  }

  /** Cambia entre los huecos del horario y una hora escrita a mano. */
  toggleCustomTime(): void {
    this.customTime = !this.customTime;
    this.newAppointmentError = '';
    if (this.customTime) {
      const now = new Date();
      this.newAppointmentForm.time =
        this.newAppointmentForm.date === this.getLocalDateKey(now)
          ? `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
          : '';
    } else {
      this.newAppointmentForm.time = this.availableSlotsForDate[0] ?? '';
    }
  }

  onNewAppointmentDateChange(): void {
    if (!this.newAppointmentForm.date) {
      this.availableSlotsForDate = [];
      return;
    }
    const date = this.newAppointmentForm.date;
    this.loadingSlots = true;
    if (!this.customTime) this.newAppointmentForm.time = '';
    this.availableSlotsForDate = [];

    // Mismos huecos que ve el cliente al reservar: horario, cierres, bloqueos y citas
    forkJoin({
      occupied: this.salonService.getAvailability(date),
      day: this.salonService.getDaySchedule(date),
    })
      .pipe(refreshView(this.cdr))
      .subscribe({
        next: ({ occupied, day }) => {
          if (date !== this.newAppointmentForm.date) return;
          const service = this.services.find((s) => s.id === Number(this.newAppointmentForm.serviceId));
          this.availableSlotsForDate = freeStartTimes(
            date,
            day,
            service?.durationMinutes ?? day.slotMinutes,
            occupied ?? [],
          );
          if (!this.customTime) this.newAppointmentForm.time = this.availableSlotsForDate[0] ?? '';
          this.loadingSlots = false;
        },
        error: () => {
          if (date === this.newAppointmentForm.date) this.loadingSlots = false;
        },
      });
  }

  submitNewAppointment(): void {
    const { clientId, serviceId, date, time, beardSupplement, notes } =
      this.newAppointmentForm;
    if (!clientId || !serviceId || !date || !time) {
      this.newAppointmentError = 'Por favor, completa cliente, servicio, fecha y hora.';
      return;
    }

    this.submittingNewAppointment = true;
    this.newAppointmentError = '';

    const startTimeIso = `${date}T${time}:00`;
    const payload: CreateAdminAppointmentRequest = {
      clientId: Number(clientId),
      serviceId: Number(serviceId),
      startTime: startTimeIso,
      beardSupplement,
      notes: notes.trim() || undefined,
      outsideHours: this.customTime || undefined,
    };

    this.salonService.createAdminAppointment(payload).pipe(refreshView(this.cdr)).subscribe({
      next: (created) => {
        this.submittingNewAppointment = false;
        this.appointments = [...this.appointments, created].sort(
          (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime(),
        );
        if (this.selectedClient?.id === created.clientId) {
          this.clientAppointments = [...this.clientAppointments, created];
        }
        this.appointmentActionSuccess = `Cita #${created.id} creada para ${created.clientName}.`;
        this.closeNewAppointmentModal();
      },
      error: (err) => {
        this.submittingNewAppointment = false;
        this.newAppointmentError =
          err.error?.message ?? 'No se ha podido crear la cita presencial.';
      },
    });
  }

  // AUXILIARES DE FECHA

  /** «2 sept 2026» */
  shortDate(dateTime: string): string {
    return FMT_SHORT_DATE.format(new Date(dateTime));
  }

  getDayNumber(dateTime: string): string {
    const parts = dateTime.substring(0, 10).split('-');
    return parts.length === 3 ? parts[2] : '';
  }

  getMonthShort(dateTime: string): string {
    const parts = dateTime.substring(0, 10).split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return '';
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    return FMT_MONTH.format(date)
      .toUpperCase()
      .replace('.', '');
  }

  getWeekdayShort(dateTime: string): string {
    const parts = dateTime.substring(0, 10).split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return '';
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    return FMT_WEEKDAY.format(date)
      .toUpperCase()
      .replace('.', '');
  }

  // Botón de cerrar de cada ventana (se pasan a la plantilla común del botón)
  readonly closeDetail = () => this.closeCalendarAppointment();
  readonly closeService = () => this.resetServiceForm();
  readonly closeNewAppointment = () => this.closeNewAppointmentModal();
  readonly closeNewClient = () => this.closeNewClientModal();

  // CONTROL MENÚ MÓVIL

  toggleMobileMenu(): void {
    this.mobileMenuOpen = !this.mobileMenuOpen;
  }

  closeMobileMenu(): void {
    this.mobileMenuOpen = false;
  }

  // FECHAS

  getDateKey(dateTime: string): string {
    return dateTime.substring(0, 10);
  }

  getLocalDateKey(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
  }

  // ESTADÍSTICAS (basadas en citas COMPLETADAS)

  get periodLabel(): string {
    return PERIOD_LABELS[this.statisticsPeriod];
  }

  private recomputeStatistics(): void {
    const range = periodRange(this.statisticsPeriod);
    const buckets = periodBuckets(this.statisticsPeriod, range).map((bucket) => ({
      ...bucket,
      appointments: 0,
      revenue: 0,
    }));

    this.periodAppointments = this._appointments.filter((appointment) =>
      isInRange(appointment, range),
    );

    for (const appointment of this.periodAppointments) {
      if (appointment.status !== 'COMPLETED') {
        continue;
      }

      const time = new Date(appointment.startTime).getTime();
      const bucket = buckets.find((item) => time >= item.start && time < item.end);

      if (bucket) {
        bucket.appointments++;
        bucket.revenue += priceOf(appointment);
      }
    }

    this.chartData = buckets.map((bucket) => ({
      label: bucket.label,
      appointments: bucket.appointments,
      revenue: roundMoney(bucket.revenue),
    }));
    this.maxChartAppointments = Math.max(1, ...this.chartData.map((item) => item.appointments));
    this.maxChartRevenue = Math.max(1, ...this.chartData.map((item) => item.revenue));
  }

  get todayAppointments(): AppointmentResponse[] {
    return this.memo('todayAppointments', [this._appointments, this.minute], () => {
      const today = this.getLocalDateKey(new Date());

      return this.appointments.filter(
        (appointment) =>
          this.getDateKey(appointment.startTime) === today && appointment.status !== 'CANCELLED',
      );
    });
  }

  /** Agenda de hoy por horas; las no presentadas también, para ver el día entero. */
  get todayLabel(): string {
    return FMT_TODAY.format(new Date());
  }

  /** La siguiente cita de hoy que aún no ha empezado. */
  get nextTodayId(): number | null {
    const now = Date.now();
    return (
      this.todayAppointments.find(
        (item) =>
          (item.status === 'CONFIRMED' || item.status === 'PENDING') &&
          new Date(item.startTime).getTime() > now,
      )?.id ?? null
    );
  }

  get todayRevenue(): number {
    return this.memo('todayRevenue', [this.todayAppointments], () =>
      this.todayAppointments
        .filter((item) => item.status !== 'NO_SHOW')
        .reduce((sum, item) => sum + priceOf(item), 0),
    );
  }

  /** Próximas reservas a partir de mañana (las de hoy ya salen en la agenda del día). */
  get laterAppointments(): AppointmentResponse[] {
    return this.memo('laterAppointments', [this._appointments, this.minute], () => {
      const today = this.getLocalDateKey(new Date());
      return this.appointments
        .filter(
          (item) =>
            this.getDateKey(item.startTime) > today &&
            (item.status === 'PENDING' || item.status === 'CONFIRMED'),
        )
        .slice(0, 5);
    });
  }

  isActive(appointment: AppointmentResponse): boolean {
    return appointment.status === 'CONFIRMED' || appointment.status === 'PENDING';
  }

  supplementName(appointment: AppointmentResponse): string {
    const name = appointment.beardSupplementName;
    return name && name !== 'NONE' && name !== 'Sin complemento' ? name : '';
  }

  /** Etiquetas del eje del mes: solo algunos días, para que se lean. */
  showChartLabel(index: number): boolean {
    return this.chartData.length <= 12 || index === 0 || (index + 1) % 5 === 0;
  }

  get toCloseCount(): number {
    return this.appointmentsToClose.length;
  }

  get noShowAppointments(): number {
    return this.memo('noShowAppointments', [this._appointments], () => {
      return this.appointments.filter((appointment) => appointment.status === 'NO_SHOW').length;
    });
  }

  get confirmedAppointments(): number {
    return this.memo('confirmedAppointments', [this._appointments], () => {
      return this.appointments.filter((appointment) => appointment.status === 'CONFIRMED').length;
    });
  }

  get cancelledAppointments(): number {
    return this.memo('cancelledAppointments', [this._appointments], () => {
      return this.appointments.filter((appointment) => appointment.status === 'CANCELLED').length;
    });
  }

  get completedAppointments(): number {
    return this.memo('completedAppointments', [this._appointments], () => {
      return this.appointments.filter((appointment) => appointment.status === 'COMPLETED').length;
    });
  }

  get periodTotalAppointments(): number {
    return this.memo('periodTotalAppointments', [this.periodAppointments], () => {
      return this.periodAppointments.length;
    });
  }

  get periodCompletedAppointments(): number {
    return this.memo('periodCompletedAppointments', [this.periodAppointments], () => {
      return this.periodAppointments.filter((appointment) => appointment.status === 'COMPLETED')
        .length;
    });
  }

  get periodCancelledAppointments(): number {
    return this.memo('periodCancelledAppointments', [this.periodAppointments], () => {
      return this.periodAppointments.filter((appointment) => appointment.status === 'CANCELLED')
        .length;
    });
  }

  get periodCompletedRevenue(): number {
    return this.memo('periodCompletedRevenue', [this.periodAppointments], () => {
      return this.periodAppointments
        .filter((appointment) => appointment.status === 'COMPLETED')
        .reduce((sum, appointment) => sum + priceOf(appointment), 0);
    });
  }

  get periodPotentialRevenue(): number {
    return this.memo('periodPotentialRevenue', [this.periodAppointments], () => {
      return this.periodAppointments
        .filter(
          (appointment) => appointment.status === 'PENDING' || appointment.status === 'CONFIRMED',
        )
        .reduce((sum, appointment) => sum + priceOf(appointment), 0);
    });
  }

  get periodAverageTicket(): number {
    return this.memo('periodAverageTicket', [this.periodAppointments], () => {
      return this.periodCompletedAppointments > 0
        ? this.periodCompletedRevenue / this.periodCompletedAppointments
        : 0;
    });
  }

  get periodCancellationRate(): number {
    return this.memo('periodCancellationRate', [this.periodAppointments], () => {
      return this.periodTotalAppointments > 0
        ? (this.periodCancelledAppointments / this.periodTotalAppointments) * 100
        : 0;
    });
  }

  // FORMATO

  formatDate(dateTime: string): string {
    const parts = this.getDateKey(dateTime).split('-').map(Number);

    if (parts.length !== 3 || parts.some(Number.isNaN)) {
      return dateTime;
    }

    const [year, month, day] = parts;

    return FMT_DATE.format(new Date(year, month - 1, day));
  }

  formatTime(dateTime: string): string {
    const timePart = dateTime.substring(11, 16);
    return /^\d{2}:\d{2}$/.test(timePart) ? timePart : dateTime;
  }

  formatPrice(price: number): string {
    const amount = Number(price);

    return FMT_EUR.format(Number.isFinite(amount) ? amount : 0);
  }

  getStatusLabel(status: string): string {
    const labels: Record<string, string> = {
      PENDING: 'Pendiente de pago',
      CONFIRMED: 'Confirmada',
      CANCELLED: 'Cancelada',
      COMPLETED: 'Completada',
      NO_SHOW: 'No presentado',
    };

    return labels[status] ?? status;
  }

  logout(): void {
    this.auth.logout();
    void this.router.navigate(['/login']);
  }
}

/** «10:45» o «10:45:00» en minutos desde medianoche. */
function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}
