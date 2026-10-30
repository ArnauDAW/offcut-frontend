import { ChangeDetectorRef, Component, inject } from '@angular/core';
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

type AdminSection =
  'resumen' | 'citas' | 'clientes' | 'servicios' | 'actividad' | 'galeria' | 'finanzas';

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
  imports: [RouterLink, FormsModule, DecimalPipe, AdminFinanzas, AdminGaleria],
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
  }

  get calendarTitle(): string {
    const days = this.calendarDays;

    if (this.calendarView === 'day') {
      return new Intl.DateTimeFormat('es-ES', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(days[0]);
    }

    const first = new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'short',
    }).format(days[0]);

    const last = new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(days[days.length - 1]);

    return `${first} – ${last}`;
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
    const key = this.getLocalDateKey(date);

    return this.appointments
      .filter(
        (appointment) =>
          this.getDateKey(appointment.startTime) === key && appointment.status !== 'CANCELLED',
      )
      .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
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
    return new Intl.DateTimeFormat('es-ES', {
      weekday: 'short',
      day: 'numeric',
    }).format(date);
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
    { id: 'actividad', label: 'Actividad reciente', icon: '↗', group: 'general' },
    { id: 'galeria', label: 'Galería', icon: '▧', group: 'business' },
    { id: 'finanzas', label: 'Finanzas', icon: '€', group: 'business' },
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
      appointment.status === 'COMPLETED'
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

  // CONFIRMACIÓN DE CITAS

  confirmAppointment(appointment: AppointmentResponse): void {
    if (
      this.processingAppointmentId !== null ||
      appointment.status === 'CONFIRMED' ||
      appointment.status === 'CANCELLED' ||
      appointment.status === 'COMPLETED'
    ) {
      return;
    }

    this.processingAppointmentId = appointment.id;
    this.appointmentActionError = '';
    this.appointmentActionSuccess = '';

    this.salonService.confirmAppointment(appointment.id).pipe(refreshView(this.cdr)).subscribe({
      next: (updated) => {
        this.onAppointmentUpdated(updated);
        this.appointmentActionSuccess = `La cita #${appointment.id} se ha confirmado.`;
        this.processingAppointmentId = null;
      },
      error: (error) => {
        console.error('Error al confirmar la cita:', error);
        this.appointmentActionError =
          error.error?.message ?? 'No se ha podido confirmar la cita.';
        this.processingAppointmentId = null;
      },
    });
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
      clientId: this.clients[0]?.id ?? null,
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
    return new Intl.DateTimeFormat('es-ES', { month: 'short' })
      .format(date)
      .toUpperCase()
      .replace('.', '');
  }

  getWeekdayShort(dateTime: string): string {
    const parts = dateTime.substring(0, 10).split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return '';
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    return new Intl.DateTimeFormat('es-ES', { weekday: 'short' })
      .format(date)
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
    const today = this.getLocalDateKey(new Date());

    return this.appointments.filter(
      (appointment) =>
        this.getDateKey(appointment.startTime) === today && appointment.status !== 'CANCELLED',
    );
  }

  get totalAppointments(): number {
    return this.appointments.filter((appointment) => appointment.status !== 'CANCELLED').length;
  }

  get pendingAppointments(): number {
    return this.appointments.filter((appointment) => appointment.status === 'PENDING').length;
  }

  get confirmedAppointments(): number {
    return this.appointments.filter((appointment) => appointment.status === 'CONFIRMED').length;
  }

  get cancelledAppointments(): number {
    return this.appointments.filter((appointment) => appointment.status === 'CANCELLED').length;
  }

  get completedAppointments(): number {
    return this.appointments.filter((appointment) => appointment.status === 'COMPLETED').length;
  }

  get uniqueClientsCount(): number {
    return new Set(this.appointments.map((appointment) => appointment.clientId)).size;
  }

  get periodTotalAppointments(): number {
    return this.periodAppointments.length;
  }

  get periodActiveAppointments(): number {
    return this.periodAppointments.filter(
      (appointment) => appointment.status === 'PENDING' || appointment.status === 'CONFIRMED',
    ).length;
  }

  get periodCompletedAppointments(): number {
    return this.periodAppointments.filter((appointment) => appointment.status === 'COMPLETED')
      .length;
  }

  get periodCancelledAppointments(): number {
    return this.periodAppointments.filter((appointment) => appointment.status === 'CANCELLED')
      .length;
  }

  get periodPendingAppointments(): number {
    return this.periodAppointments.filter((appointment) => appointment.status === 'PENDING').length;
  }

  get periodConfirmedAppointments(): number {
    return this.periodAppointments.filter((appointment) => appointment.status === 'CONFIRMED')
      .length;
  }

  get periodCompletedRevenue(): number {
    return this.periodAppointments
      .filter((appointment) => appointment.status === 'COMPLETED')
      .reduce((sum, appointment) => sum + priceOf(appointment), 0);
  }

  get periodPotentialRevenue(): number {
    return this.periodAppointments
      .filter(
        (appointment) => appointment.status === 'PENDING' || appointment.status === 'CONFIRMED',
      )
      .reduce((sum, appointment) => sum + priceOf(appointment), 0);
  }

  get periodAverageTicket(): number {
    return this.periodCompletedAppointments > 0
      ? this.periodCompletedRevenue / this.periodCompletedAppointments
      : 0;
  }

  get periodCancellationRate(): number {
    return this.periodTotalAppointments > 0
      ? (this.periodCancelledAppointments / this.periodTotalAppointments) * 100
      : 0;
  }

  // PRÓXIMAS CITAS

  get upcomingAppointments(): AppointmentResponse[] {
    const now = Date.now();

    return this.appointments
      .filter(
        (appointment) =>
          new Date(appointment.startTime).getTime() >= now &&
          (appointment.status === 'PENDING' || appointment.status === 'CONFIRMED'),
      )
      .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
      .slice(0, 5);
  }

  // ACTIVIDAD PROVISIONAL: RESERVAS, NO EVENTOS PERSISTIDOS

  get recentAppointments(): AppointmentResponse[] {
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
  }

  // FORMATO

  formatDate(dateTime: string): string {
    const parts = this.getDateKey(dateTime).split('-').map(Number);

    if (parts.length !== 3 || parts.some(Number.isNaN)) {
      return dateTime;
    }

    const [year, month, day] = parts;

    return new Intl.DateTimeFormat('es-ES', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    }).format(new Date(year, month - 1, day));
  }

  formatTime(dateTime: string): string {
    const timePart = dateTime.substring(11, 16);
    return /^\d{2}:\d{2}$/.test(timePart) ? timePart : dateTime;
  }

  formatPrice(price: number): string {
    const amount = Number(price);

    return new Intl.NumberFormat('es-ES', {
      style: 'currency',
      currency: 'EUR',
    }).format(Number.isFinite(amount) ? amount : 0);
  }

  getStatusLabel(status: string): string {
    const labels: Record<string, string> = {
      PENDING: 'Pendiente',
      CONFIRMED: 'Confirmada',
      CANCELLED: 'Cancelada',
      COMPLETED: 'Completada',
    };

    return labels[status] ?? status;
  }

  logout(): void {
    this.auth.logout();
    void this.router.navigate(['/login']);
  }
}
