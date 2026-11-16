import { ChangeDetectorRef, Component, HostListener, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  AdminClient,
  ActivityEvent,
  AppointmentResponse,
  SalonService,
  SalonServiceRequest,
  SalonServiceApi,
  BeardSupplement,
  CreateAdminAppointmentRequest,
  OccupiedSlot,
  PaymentMethod,
} from '../../core/services/salon-service';
import { Auth } from '../../core/services/auth';
import { DecimalPipe } from '@angular/common';
import { refreshView } from '../../core/utils/refresh-view';
import { Observable } from 'rxjs';
import {
  PERIOD_LABELS,
  StatisticsPeriod,
  isInRange,
  periodBuckets,
  periodRange,
  priceOf,
  roundMoney,
} from './admin-stats';
import { AdminFinanzas } from './admin-finanzas/admin-finanzas';
import { AdminGaleria } from './admin-galeria/admin-galeria';
import { RescheduleDialog } from '../../shared/components/reschedule-dialog/reschedule-dialog';
import { AdminHorario } from './admin-horario/admin-horario';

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
const FMT_WEEKDAY_DAY = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric' });
const FMT_MONTH = new Intl.DateTimeFormat('es-ES', { month: 'short' });
const FMT_WEEKDAY = new Intl.DateTimeFormat('es-ES', { weekday: 'short' });
const FMT_DATE = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });
const FMT_EUR = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });

type AdminSection =
  'resumen' | 'citas' | 'clientes' | 'servicios' | 'horario' | 'actividad' | 'galeria' | 'finanzas' | 'cuenta';

interface ChartBucket {
  label: string;
  appointments: number;
  revenue: number;
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  BIZUM: 'Bizum',
};

@Component({
  selector: 'app-panel-admin',
  standalone: true,
  imports: [RouterLink, FormsModule, DecimalPipe, AdminFinanzas, AdminGaleria, RescheduleDialog, AdminHorario],
  templateUrl: './panel-admin.html',
  styleUrl: './panel-admin.css',
})
export class PanelAdmin {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly salonService = inject(SalonServiceApi);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly user = this.auth.getUser();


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
  clientSearch = '';

  // CATÁLOGO DE SERVICIOS
  services: SalonService[] = [];
  loadingServices = false;
  servicesError = '';
  serviceSuccess = '';
  editingServiceId: number | null = null;
  serviceForm: SalonServiceRequest = this.emptyServiceForm();

  // REGISTRO PERSISTENTE DE ACTIVIDAD
  activityEvents: ActivityEvent[] = [];
  loadingActivity = false;
  activityError = '';

  appointmentSearch = '';
  appointmentStatusFilter = 'ALL';
  appointmentDateFilter = '';

  // FICHA DE CLIENTE E HISTORIAL
  selectedClient: AdminClient | null = null;
  clientAppointments: AppointmentResponse[] = [];
  loadingClientAppointments = false;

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
  calendarView: 'day' | 'week' = 'week';
  calendarDate = new Date();
  showAppointmentList = false;
  selectedCalendarAppointment: AppointmentResponse | null = null;

  readonly calendarHours = Array.from({ length: 12 }, (_, i) => 9 + i);

  get calendarDays(): Date[] {
    return this.memo('calendarDays', [this.calendarDate, this.calendarView], () => {
      if (this.calendarView === 'day') {
        return [new Date(this.calendarDate)];
      }
  
      const monday = new Date(this.calendarDate);
      const offset = (monday.getDay() + 6) % 7;
      monday.setDate(monday.getDate() - offset);
      monday.setHours(0, 0, 0, 0);
  
      // OFFCUT abre de lunes a sábado; el domingo no se muestra en la agenda.
      return Array.from({ length: 6 }, (_, i) => {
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
    const date = new Date(dateTime);
    const minutes = date.getHours() * 60 + date.getMinutes();

    return ((minutes - 9 * 60) / 60) * 72;
  }

  appointmentHeight(appointment: AppointmentResponse): number {
    const start = new Date(appointment.startTime).getTime();
    const end = new Date(appointment.endTime).getTime();
    const duration = Math.max(15, (end - start) / 60000);

    return Math.max(28, (duration / 60) * 72 - 3);
  }

  calendarDayLabel(date: Date): string {
    return FMT_WEEKDAY_DAY.format(date);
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

  @HostListener('document:keydown.escape')
  closeCalendarAppointment(): void {
    this.selectedCalendarAppointment = null;
  }

  appointmentActionError = '';
  appointmentActionSuccess = '';
  processingAppointmentId: number | null = null;

  readonly navigation: {
    id: AdminSection;
    label: string;
    icon: string;
    group: 'general' | 'business';
  }[] = [
    { id: 'resumen', label: 'Resumen', icon: '◉', group: 'general' },
    { id: 'citas', label: 'Citas', icon: '▦', group: 'general' },
    { id: 'clientes', label: 'Clientes', icon: '♙', group: 'general' },
    { id: 'servicios', label: 'Servicios', icon: '✂', group: 'general' },
    { id: 'horario', label: 'Horario', icon: '◷', group: 'general' },
    { id: 'actividad', label: 'Actividad reciente', icon: '↗', group: 'general' },
    { id: 'galeria', label: 'Galería', icon: '▧', group: 'business' },
    { id: 'finanzas', label: 'Finanzas', icon: '€', group: 'business' },
    { id: 'cuenta', label: 'Mi cuenta', icon: '⚙', group: 'business' },
  ];

  constructor() {
    this.loadAppointments();
  }

  get activeSectionLabel(): string {
    return this.navigation.find((item) => item.id === this.activeSection)?.label ?? 'Resumen';
  }

  selectSection(section: AdminSection): void {
    this.activeSection = section;
    this.appointmentActionError = '';
    this.appointmentActionSuccess = '';

    if (section === 'clientes') this.loadClients();
    if (section === 'servicios') this.loadServices();
    if (section === 'actividad') this.loadActivity();
    if (section === 'cuenta') this.loadAccount();
  }

  // GESTIÓN DE CLIENTES

  loadClients(): void {
    if (this.loadingClients) {
      return;
    }

    this.loadingClients = true;
    this.clientsError = '';

    this.salonService.getAdminClients(this.clientSearch).pipe(refreshView(this.cdr)).subscribe({
      next: (clients) => {
        this.clients = clients ?? [];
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
      next: (items) => { this.services = items ?? []; this.loadingServices = false; },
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
  }

  resetServiceForm(): void {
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

  deactivateService(service: SalonService): void {
    if (!service.active || !window.confirm(`¿Desactivar el servicio «${service.name}»?`)) return;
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

  loadActivity(): void {
    if (this.loadingActivity) return;
    this.loadingActivity = true;
    this.activityError = '';
    this.salonService.getAdminActivity().pipe(refreshView(this.cdr)).subscribe({
      next: (events) => { this.activityEvents = events ?? []; this.loadingActivity = false; },
      error: (error) => { this.activityError = error.status === 401 || error.status === 403 ? 'No tienes permisos para consultar la actividad.' : 'No se ha podido cargar el registro de actividad.'; this.loadingActivity = false; },
    });
  }

  formatEventType(type: string): string {
    const labels: Record<string, string> = {
      APPOINTMENT_CREATED: 'Nueva reserva web',
      APPOINTMENT_CREATED_IN_PERSON: 'Cita presencial creada',
      APPOINTMENT_CANCELLED_BY_ADMIN: 'Cita cancelada por administración',
      APPOINTMENT_CANCELLED_BY_CLIENT: 'Cita cancelada por el cliente',
      APPOINTMENT_CONFIRMED: 'Cita confirmada',
      APPOINTMENT_AUTO_CONFIRMED: 'Cita confirmada automáticamente',
      APPOINTMENT_AUTO_COMPLETED: 'Cita completada automáticamente',
      APPOINTMENT_COMPLETED_BY_ADMIN: 'Cita completada',
      APPOINTMENT_NO_SHOW: 'Cliente no presentado',
      APPOINTMENT_PAYMENT_REGISTERED: 'Cobro registrado',
      APPOINTMENT_PAYMENT_REMOVED: 'Cobro eliminado',
      GALLERY_IMAGE_UPLOADED: 'Imagen añadida a la galería',
      GALLERY_IMAGE_DELETED: 'Imagen eliminada de la galería',
    };
    return labels[type] ?? type.replaceAll('_', ' ').toLocaleLowerCase('es');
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

  clearAppointmentFilters(): void {
    this.appointmentSearch = '';
    this.appointmentStatusFilter = 'ALL';
    this.appointmentDateFilter = '';
  }

  // CANCELACIÓN DE CITAS

  cancelAppointment(appointment: AppointmentResponse): void {
    if (
      this.processingAppointmentId !== null ||
      appointment.status === 'CANCELLED' ||
      appointment.status === 'COMPLETED' ||
      appointment.status === 'NO_SHOW'
    ) {
      return;
    }

    const confirmed = window.confirm(
      `¿Quieres cancelar la cita de ${appointment.clientName} del ${this.formatDate(appointment.startTime)} a las ${this.formatTime(appointment.startTime)}?`,
    );

    if (!confirmed) {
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

  closeAppointment(appointment: AppointmentResponse, result: 'COMPLETED' | 'NO_SHOW'): void {
    const allowed =
      result === 'COMPLETED' ? this.canComplete(appointment) : this.isAwaitingClosure(appointment);

    if (this.processingAppointmentId !== null || !allowed) {
      return;
    }

    if (
      result === 'NO_SHOW' &&
      !window.confirm(
        `¿Marcar que ${appointment.clientName} no se presentó a la cita del ${this.formatDate(appointment.startTime)} a las ${this.formatTime(appointment.startTime)}?`,
      )
    ) {
      return;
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
          result === 'COMPLETED'
            ? `La cita #${appointment.id} se ha marcado como completada.`
            : `La cita #${appointment.id} se ha marcado como no presentada.`;
        this.processingAppointmentId = null;
        if (result === 'NO_SHOW') this.suggestBlockAfterNoShows(updated);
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

  private suggestBlockAfterNoShows(appointment: AppointmentResponse): void {
    const count = this.noShowsFor(appointment.clientId);
    const client = this.clients.find((c) => c.id === appointment.clientId);
    if (count < this.noShowBlockThreshold || client?.blocked) return;

    const block = window.confirm(
      `${appointment.clientName} ya lleva ${count} citas sin presentarse.\n\n` +
        '¿Quieres bloquearlo? No podrá reservar por la web hasta que lo desbloquees (desde Clientes).',
    );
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

  clientFilter: 'all' | 'blocked' = 'all';
  processingClientId: number | null = null;

  get visibleClients(): AdminClient[] {
    return this.memo('visibleClients', [this.clients, this.clientFilter], () =>
      this.clientFilter === 'blocked' ? this.clients.filter((c) => c.blocked) : this.clients,
    );
  }

  get blockedClientsCount(): number {
    return this.memo('blockedClientsCount', [this.clients], () =>
      this.clients.filter((c) => c.blocked).length,
    );
  }

  /** Clientes a los que se puede reservar cita (los bloqueados no). */
  get bookableClients(): AdminClient[] {
    return this.memo('bookableClients', [this.clients], () => this.clients.filter((c) => !c.blocked));
  }

  renameClient(client: AdminClient): void {
    if (this.processingClientId !== null) return;

    const name = window
      .prompt(
        `Nuevo nombre para ${client.name}.\n\nDespués el cliente ya no podrá cambiarlo desde su cuenta.`,
        client.name,
      )
      ?.trim();

    if (!name || name === client.name) return;
    if (name.length > 100) {
      this.appointmentActionError = 'El nombre no puede superar los 100 caracteres.';
      return;
    }

    this.runClientAction(client, this.salonService.renameAdminClient(client.id, name), (updated) =>
      `El nombre se ha cambiado a «${updated.name}». El cliente ya no podrá modificarlo.`,
    );
  }

  toggleClientBlocked(client: AdminClient): void {
    if (this.processingClientId !== null) return;

    const block = !client.blocked;
    const question = block
      ? `¿Bloquear a ${client.name}?\n\nNo podrá iniciar sesión ni reservar citas hasta que lo desbloquees. Sus citas ya reservadas se mantienen.`
      : `¿Desbloquear a ${client.name}? Podrá volver a iniciar sesión y reservar.`;
    if (!window.confirm(question)) return;

    this.runClientAction(client, this.salonService.setAdminClientBlocked(client.id, block), (updated) =>
      block ? `${updated.name} está bloqueado.` : `${updated.name} se ha desbloqueado.`,
    );
  }

  deleteClient(client: AdminClient): void {
    if (this.processingClientId !== null) return;

    const confirmed = window.confirm(
      `¿Eliminar a ${client.name} (${client.phone})?\n\n` +
        'Se borrarán su nombre, teléfono, email y contraseña, y se cancelarán sus citas futuras. ' +
        'Las citas pasadas se conservan de forma anónima para la contabilidad.\n\nNo se puede deshacer.',
    );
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

  // FICHA DE CLIENTE E HISTORIAL

  openClientDetails(client: AdminClient): void {
    this.selectedClient = client;
    this.loadingClientAppointments = true;
    this.clientAppointments = [];
    this.salonService.getAdminClientAppointments(client.id).pipe(refreshView(this.cdr)).subscribe({
      next: (res) => {
        this.clientAppointments = res ?? [];
        this.loadingClientAppointments = false;
      },
      error: (err) => {
        console.error('Error al cargar historial del cliente:', err);
        this.loadingClientAppointments = false;
      },
    });
  }

  closeClientDetails(): void {
    this.selectedClient = null;
    this.clientAppointments = [];
  }

  // NUEVA CITA PRESENCIAL (ADMIN)

  openNewAppointmentModal(): void {
    if (this.clients.length === 0) {
      this.loadClients();
    }
    if (this.services.length === 0) {
      this.loadServices();
    }
    const today = this.getLocalDateKey(new Date());
    this.newAppointmentForm = {
      clientId: this.bookableClients[0]?.id ?? null,
      serviceId: this.services[0]?.id ?? null,
      date: today,
      time: '',
      beardSupplement: 'NONE',
      notes: '',
    };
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

  onNewAppointmentDateChange(): void {
    if (!this.newAppointmentForm.date) {
      this.availableSlotsForDate = [];
      return;
    }
    this.loadingSlots = true;
    this.newAppointmentForm.time = '';
    this.salonService.getAvailability(this.newAppointmentForm.date).pipe(refreshView(this.cdr)).subscribe({
      next: (occupied) => {
        this.calculateAvailableSlots(this.newAppointmentForm.date, occupied ?? []);
        this.loadingSlots = false;
      },
      error: () => {
        this.availableSlotsForDate = [];
        this.loadingSlots = false;
      },
    });
  }

  private calculateAvailableSlots(dateStr: string, occupied: OccupiedSlot[]): void {
    const parts = dateStr.split('-').map(Number);
    const dateObj = new Date(parts[0], parts[1] - 1, parts[2]);
    const dayOfWeek = dateObj.getDay();

    if (dayOfWeek === 0) {
      this.availableSlotsForDate = [];
      return;
    }

    const baseSlots =
      dayOfWeek === 6
        ? ['10:00', '10:45', '11:30', '12:15', '13:00']
        : [
            '09:00',
            '09:45',
            '10:30',
            '11:15',
            '12:00',
            '12:45',
            '16:00',
            '16:45',
            '17:30',
            '18:15',
            '19:00',
          ];

    const service = this.services.find(
      (s) => s.id === Number(this.newAppointmentForm.serviceId),
    );
    const duration = service?.durationMinutes ?? 45;

    this.availableSlotsForDate = baseSlots.filter((slot) => {
      const [h, m] = slot.split(':').map(Number);
      const startMin = h * 60 + m;
      const endMin = startMin + duration;

      return !occupied.some((occ) => {
        const occStart = new Date(occ.startTime);
        const occEnd = new Date(occ.endTime);
        const occStartMin = occStart.getHours() * 60 + occStart.getMinutes();
        const occEndMin = occEnd.getHours() * 60 + occEnd.getMinutes();
        return startMin < occEndMin && endMin > occStartMin;
      });
    });

    if (this.availableSlotsForDate.length > 0) {
      this.newAppointmentForm.time = this.availableSlotsForDate[0];
    }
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
    };

    this.salonService.createAdminAppointment(payload).pipe(refreshView(this.cdr)).subscribe({
      next: (created) => {
        this.submittingNewAppointment = false;
        this.appointments = [...this.appointments, created].sort(
          (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime(),
        );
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

  get totalAppointments(): number {
    return this.memo('totalAppointments', [this._appointments], () => {
      return this.appointments.filter((appointment) => appointment.status !== 'CANCELLED').length;
    });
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

  get uniqueClientsCount(): number {
    return this.memo('uniqueClientsCount', [this._appointments], () => {
      return new Set(this.appointments.map((appointment) => appointment.clientId)).size;
    });
  }

  get periodTotalAppointments(): number {
    return this.memo('periodTotalAppointments', [this.periodAppointments], () => {
      return this.periodAppointments.length;
    });
  }

  get periodActiveAppointments(): number {
    return this.memo('periodActiveAppointments', [this.periodAppointments], () => {
      return this.periodAppointments.filter(
        (appointment) => appointment.status === 'PENDING' || appointment.status === 'CONFIRMED',
      ).length;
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

  get periodPendingAppointments(): number {
    return this.memo('periodPendingAppointments', [this.periodAppointments], () => {
      return this.periodAppointments.filter((appointment) => appointment.status === 'PENDING').length;
    });
  }

  get periodConfirmedAppointments(): number {
    return this.memo('periodConfirmedAppointments', [this.periodAppointments], () => {
      return this.periodAppointments.filter((appointment) => appointment.status === 'CONFIRMED')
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

  // PRÓXIMAS CITAS

  get upcomingAppointments(): AppointmentResponse[] {
    return this.memo('upcomingAppointments', [this._appointments, this.minute], () => {
      const now = Date.now();
  
      return this.appointments
        .filter(
          (appointment) =>
            new Date(appointment.startTime).getTime() >= now &&
            (appointment.status === 'PENDING' || appointment.status === 'CONFIRMED'),
        )
        .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
        .slice(0, 5);
    });
  }

  // ACTIVIDAD PROVISIONAL: RESERVAS, NO EVENTOS PERSISTIDOS

  get recentAppointments(): AppointmentResponse[] {
    return this.memo('recentAppointments', [this._appointments], () => {
      return [...this.appointments]
        .sort((a, b) => {
          const dateA = a.createdAt
            ? new Date(a.createdAt).getTime()
            : new Date(a.startTime).getTime();
  
          const dateB = b.createdAt
            ? new Date(b.createdAt).getTime()
            : new Date(b.startTime).getTime();
  
          return dateB - dateA;
        })
        .slice(0, 8);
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
      PENDING: 'Pendiente',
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
