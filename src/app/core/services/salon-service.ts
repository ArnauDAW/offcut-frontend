import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import type { VerificationResponse } from './auth';

// La API se sirve en el mismo dominio que la web: en producción el servidor web
// reenvía /api al backend y en local lo hace ng serve (proxy.conf.json).
export const API_BASE_URL = '';

export interface SalonService {
  id: number;
  name: string;
  description: string | null;
  price: number;
  durationMinutes: number;
  active?: boolean;
}

export interface OccupiedSlot {
  startTime: string;
  endTime: string;
}

/** Turno de apertura: inicio y fin en formato HH:mm(:ss). */
export interface SchedulePeriod {
  start: string;
  end: string;
}

export interface BlockedSlot {
  id: number;
  startTime: string;
  endTime: string;
  reason: string | null;
}

export interface DaySchedule {
  date: string;
  closed: boolean;
  /** Cerrado por festivo o vacaciones (no por ser un día que no abre). */
  holiday?: boolean;
  closedReason: string | null;
  slotMinutes: number;
  periods: SchedulePeriod[];
  blocked: BlockedSlot[];
}

/** Horario de un día de la semana (1 = lunes … 7 = domingo); null = ese turno no abre. */
export interface DayHours {
  dayOfWeek: number;
  morningStart: string | null;
  morningEnd: string | null;
  afternoonStart: string | null;
  afternoonEnd: string | null;
}

export interface ClosedPeriod {
  id: number;
  startDate: string;
  endDate: string;
  reason: string | null;
}

export interface AdminSchedule {
  weeklyHours: DayHours[];
  closures: ClosedPeriod[];
  blockedSlots: BlockedSlot[];
}

export interface WaitlistEntry {
  id: number;
  date: string;
  notified: boolean;
}

export interface LoyaltyStatus {
  enabled: boolean;
  completed: number;
  every: number;
  discountPercent: number;
  /** Cortes que faltan para que la siguiente reserva lleve el premio. */
  remaining: number;
  rewardReady: boolean;
  rewardBooked: boolean;
}

/**
 * Horas de inicio libres de un día: cada `slotMinutes` desde el inicio de cada turno,
 * terminando antes del cierre, sin pasar la hora actual y sin chocar con lo ocupado.
 */
export function freeStartTimes(
  date: string,
  schedule: DaySchedule | null,
  durationMinutes: number,
  occupied: OccupiedSlot[],
): string[] {
  if (!schedule || schedule.closed) return [];
  const toMinutes = (time: string) => {
    const [h, m] = time.split(':').map(Number);
    return h * 60 + m;
  };
  const now = Date.now();
  const result: string[] = [];

  for (const period of schedule.periods) {
    const end = toMinutes(period.end);
    for (let minutes = toMinutes(period.start); minutes + durationMinutes <= end; minutes += schedule.slotMinutes) {
      const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
      const startDate = new Date(`${date}T${time}:00`);
      const endDate = new Date(startDate.getTime() + durationMinutes * 60_000);
      if (startDate.getTime() <= now) continue;
      const overlaps = occupied.some(
        (slot) => startDate < new Date(slot.endTime) && endDate > new Date(slot.startTime),
      );
      if (!overlaps) result.push(time);
    }
  }
  return result;
}

/** Fecha AAAA-MM-DD del día 1 de hace `months` meses. */
function monthsAgoKey(months: number): string {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() - months);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`;
}

export type BeardSupplement = 'NONE' | 'BEARD_TOUCH_UP' | 'SHORT_FULL_BEARD' | 'LONG_FULL_BEARD';

export interface BeardSupplementOption {
  value: BeardSupplement;
  name: string;
  price: number;
  description: string;
}

// Precios informativos: el importe final siempre lo calcula el backend.
export const BEARD_SUPPLEMENT_OPTIONS: BeardSupplementOption[] = [
  { value: 'NONE', name: 'Sin complemento', price: 0, description: 'Solo el servicio principal.' },
  {
    value: 'BEARD_TOUCH_UP',
    name: 'Repaso barba',
    price: 2,
    description: 'Un repaso rápido para mantener la barba.',
  },
  {
    value: 'SHORT_FULL_BEARD',
    name: 'Repaso barba completa corta',
    price: 4,
    description: 'Arreglo de barba completa corta.',
  },
  {
    value: 'LONG_FULL_BEARD',
    name: 'Repaso barba completa larga',
    price: 6,
    description: 'Arreglo de barba completa larga.',
  },
];

export interface CreateAppointmentRequest {
  serviceId: number;
  startTime: string;
  beardSupplement: BeardSupplement;
  notes?: string;
}

export interface CreateAdminAppointmentRequest {
  clientId: number;
  serviceId: number;
  startTime: string;
  beardSupplement: BeardSupplement;
  notes?: string;
  /** A cualquier hora: no se miran el horario, los cierres ni los bloqueos. */
  outsideHours?: boolean;
}

export type PaymentMethod = 'CASH' | 'CARD' | 'BIZUM' | 'ONLINE';

export interface AppointmentResponse {
  id: number;
  clientId: number;
  clientName: string;
  clientPhone?: string;
  serviceId: number;
  serviceName: string;
  servicePrice: number;
  beardSupplementName: string;
  totalPrice: number;
  startTime: string;
  endTime: string;
  notes: string | null;
  status: string;
  createdAt?: string;
  paymentMethod?: PaymentMethod | null;
  paymentRegisteredAt?: string | null;
  /** Lleva el descuento de la tarjeta de fidelidad (el precio ya va rebajado). */
  loyaltyReward?: boolean;
  /** Recargo por faltas anteriores, ya incluido en totalPrice. */
  penaltyFee?: number | null;
  /** Pagada por adelantado en la web. */
  paidOnline?: boolean;
  refundedAmount?: number | null;
  /** Stripe no aceptó la devolución: se reintenta desde el panel. */
  refundPending?: boolean;
  /** Lo que se queda la barbería de una cita pagada que no se hizo (cancelada o no presentado). */
  keptAmount?: number | null;
  /** Pendiente de pago: página de pago de Stripe y hasta cuándo se guarda el hueco. */
  checkoutUrl?: string | null;
  paymentExpiresAt?: string | null;
}

/** Faltas sin avisar del cliente y si tiene que pagar por adelantado. */
export interface PenaltyStatus {
  strikes: number;
  penalized: boolean;
  /** Recargo, IVA incluido. */
  fee: number;
  /** Si se puede pagar por la web. */
  onlinePayments: boolean;
}

export type ExpenseCategory =
  | 'RENT'
  | 'SUPPLIES'
  | 'PRODUCTS'
  | 'SALARIES'
  | 'TAXES'
  | 'EQUIPMENT'
  | 'MARKETING'
  | 'OTHER';

export interface ExpenseRequest {
  concept: string;
  category: ExpenseCategory;
  amount: number;
  expenseDate: string;
  notes: string | null;
}

export interface Expense extends ExpenseRequest {
  id: number;
  createdAt: string;
  /** Gasto fijo que lo creó automáticamente (null si se añadió a mano). */
  recurringExpenseId?: number | null;
}

/** Gasto fijo mensual: cada mes, el día indicado, se crea el gasto solo. */
export interface RecurringExpenseRequest {
  concept: string;
  category: ExpenseCategory;
  amount: number;
  dayOfMonth: number;
  /** AAAA-MM; si se omite, desde el mes actual. */
  startMonth: string | null;
  /** AAAA-MM; opcional. */
  endMonth: string | null;
  notes: string | null;
}

export interface RecurringExpense extends RecurringExpenseRequest {
  id: number;
  active: boolean;
  nextChargeDate: string | null;
}

export interface GalleryImage {
  id: number;
  title: string | null;
  position: number;
  url: string;
  sizeBytes: number;
  createdAt: string;
}

export interface ActivityEvent {
  id: number;
  eventType: string;
  description: string;
  createdAt: string;
  appointmentId: number | null;
  actorName: string | null;
}

export interface SalonServiceRequest {
  name: string;
  description: string | null;
  price: number;
  durationMinutes: number;
}

export interface AdminClient {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  registrationSource: 'WEB' | 'WHATSAPP' | 'IN_PERSON';
  active: boolean;
  phoneVerified: boolean;
  /** Bloqueado por el administrador: no puede iniciar sesión ni reservar. */
  blocked?: boolean;
  blockedAt?: string | null;
  /** El administrador fijó el nombre: el cliente ya no puede cambiarlo. */
  nameLocked?: boolean;
  /** Citas en las que no se presentó. */
  noShowCount?: number;
  /** Faltas seguidas que cuentan para la penalización. */
  noShowStrikes?: number;
  /** Tiene que pagar por adelantado, con recargo. */
  penalized?: boolean;
  penalizedAt?: string | null;
  createdAt: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export interface UpdateProfileRequest {
  name: string;
  email: string | null;
}

export interface AuthResponse {
  token: string;
  id: number;
  name: string;
  phone: string;
  email: string | null;
  role: string;
}

@Injectable({
  providedIn: 'root',
})
export class SalonServiceApi {
  private readonly http = inject(HttpClient);

  private readonly apiUrl = `${API_BASE_URL}/api/services`;
  private readonly appointmentsUrl = `${API_BASE_URL}/api/appointments`;
  private readonly accountUrl = `${API_BASE_URL}/api/account`;

  private readonly activityUrl = `${API_BASE_URL}/api/admin/activity`;
  private readonly adminClientsUrl = `${API_BASE_URL}/api/admin/clients`;
  private readonly expensesUrl = `${API_BASE_URL}/api/admin/expenses`;
  private readonly recurringExpensesUrl = `${API_BASE_URL}/api/admin/recurring-expenses`;
  private readonly galleryUrl = `${API_BASE_URL}/api/gallery`;
  private readonly adminGalleryUrl = `${API_BASE_URL}/api/admin/gallery`;

  // Servicios del salón

  getServices(): Observable<SalonService[]> {
    return this.http.get<SalonService[]>(this.apiUrl);
  }

  getServiceById(id: number): Observable<SalonService> {
    return this.http.get<SalonService>(`${this.apiUrl}/${id}`);
  }

  getAdminServices(): Observable<SalonService[]> {
    return this.http.get<SalonService[]>(`${this.apiUrl}/admin/all`);
  }

  createService(request: SalonServiceRequest): Observable<SalonService> {
    return this.http.post<SalonService>(this.apiUrl, request);
  }

  updateService(id: number, request: SalonServiceRequest): Observable<SalonService> {
    return this.http.put<SalonService>(`${this.apiUrl}/${id}`, request);
  }

  deactivateService(id: number): Observable<void> {
    return this.http.patch<void>(`${this.apiUrl}/${id}/deactivate`, {});
  }

  /** De lo más reciente a lo más antiguo, de 100 en 100. */
  getAdminActivity(page = 0): Observable<ActivityEvent[]> {
    const params = new HttpParams().set('page', page);
    return this.http.get<ActivityEvent[]>(this.activityUrl, { params });
  }

  // Citas y disponibilidad

  // Horario de la barbería

  /** Turnos de apertura de un día (vacío si cierra) y horas bloqueadas. */
  getDaySchedule(date: string): Observable<DaySchedule> {
    return this.http.get<DaySchedule>(`${API_BASE_URL}/api/schedule/day`, {
      params: new HttpParams().set('date', date),
    });
  }

  getWeekSchedule(): Observable<DayHours[]> {
    return this.http.get<DayHours[]>(`${API_BASE_URL}/api/schedule/week`);
  }

  getAdminSchedule(): Observable<AdminSchedule> {
    return this.http.get<AdminSchedule>(`${API_BASE_URL}/api/admin/schedule`);
  }

  updateWeeklyHours(days: DayHours[]): Observable<DayHours[]> {
    return this.http.put<DayHours[]>(`${API_BASE_URL}/api/admin/schedule/hours`, days);
  }

  addClosure(request: { startDate: string; endDate: string | null; reason: string | null }): Observable<ClosedPeriod> {
    return this.http.post<ClosedPeriod>(`${API_BASE_URL}/api/admin/schedule/closures`, request);
  }

  deleteClosure(id: number): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/api/admin/schedule/closures/${id}`);
  }

  addBlockedSlot(request: { startTime: string; endTime: string; reason: string | null }): Observable<BlockedSlot> {
    return this.http.post<BlockedSlot>(`${API_BASE_URL}/api/admin/schedule/blocked`, request);
  }

  deleteBlockedSlot(id: number): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/api/admin/schedule/blocked/${id}`);
  }

  // Lista de espera y fidelidad (cliente)

  joinWaitlist(date: string): Observable<WaitlistEntry> {
    return this.http.post<WaitlistEntry>(`${API_BASE_URL}/api/waitlist`, { date });
  }

  getMyWaitlist(): Observable<WaitlistEntry[]> {
    return this.http.get<WaitlistEntry[]>(`${API_BASE_URL}/api/waitlist/my`);
  }

  leaveWaitlist(id: number): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/api/waitlist/${id}`);
  }

  getMyPenalty(): Observable<PenaltyStatus> {
    return this.http.get<PenaltyStatus>(`${API_BASE_URL}/api/penalty/me`);
  }

  /** Al volver de la página de pago: estado de la reserva (la confirma si ya se pagó). */
  getPaymentStatus(appointmentId: number): Observable<AppointmentResponse> {
    return this.http.get<AppointmentResponse>(`${API_BASE_URL}/api/payments/appointments/${appointmentId}`);
  }

  /** Se sale de la página de pago sin pagar: libera el hueco. */
  abandonPayment(appointmentId: number): Observable<AppointmentResponse> {
    return this.http.post<AppointmentResponse>(`${API_BASE_URL}/api/payments/appointments/${appointmentId}/abandon`, {});
  }

  liftPenalty(clientId: number): Observable<AdminClient> {
    return this.http.post<AdminClient>(`${API_BASE_URL}/api/admin/clients/${clientId}/penalty/lift`, {});
  }

  retryRefund(appointmentId: number): Observable<AppointmentResponse> {
    return this.http.post<AppointmentResponse>(`${API_BASE_URL}/api/admin/appointments/${appointmentId}/refund`, {});
  }

  getMyLoyalty(): Observable<LoyaltyStatus> {
    return this.http.get<LoyaltyStatus>(`${API_BASE_URL}/api/loyalty/me`);
  }

  /** Cambia la fecha y hora de una cita (el cliente las suyas; el admin, cualquiera). */
  rescheduleAppointment(id: number, startTime: string): Observable<AppointmentResponse> {
    return this.http.patch<AppointmentResponse>(`${this.appointmentsUrl}/${id}/reschedule`, {
      startTime,
    });
  }

  reactivateService(id: number): Observable<SalonService> {
    return this.http.patch<SalonService>(`${this.apiUrl}/${id}/reactivate`, {});
  }

  getAvailability(date: string): Observable<OccupiedSlot[]> {
    const params = new HttpParams().set('date', date);

    return this.http.get<OccupiedSlot[]>(`${this.appointmentsUrl}/availability`, { params });
  }

  createAppointment(request: CreateAppointmentRequest): Observable<AppointmentResponse> {
    return this.http.post<AppointmentResponse>(this.appointmentsUrl, request);
  }

  getMyAppointments(): Observable<AppointmentResponse[]> {
    return this.http.get<AppointmentResponse[]>(`${this.appointmentsUrl}/my`);
  }

  /**
   * Citas para el panel de admin. Por defecto, desde hace 13 meses (lo que usan las
   * estadísticas anuales) en adelante, para no cargar todo el historial.
   */
  getAllAppointments(from: string | null = monthsAgoKey(13)): Observable<AppointmentResponse[]> {
    const params = from ? new HttpParams().set('from', from) : undefined;
    return this.http.get<AppointmentResponse[]>(this.appointmentsUrl, { params });
  }

  cancelAppointment(id: number): Observable<AppointmentResponse> {
    return this.http.patch<AppointmentResponse>(`${this.appointmentsUrl}/${id}/cancel`, {});
  }

  confirmAppointment(id: number): Observable<AppointmentResponse> {
    return this.http.patch<AppointmentResponse>(`${this.appointmentsUrl}/${id}/confirm`, {});
  }

  // Cierre de una cita que ya ha empezado: vino (completada) o no se presentó.
  completeAppointment(id: number): Observable<AppointmentResponse> {
    return this.http.patch<AppointmentResponse>(`${this.appointmentsUrl}/${id}/complete`, {});
  }

  markNoShow(id: number): Observable<AppointmentResponse> {
    return this.http.patch<AppointmentResponse>(`${this.appointmentsUrl}/${id}/no-show`, {});
  }

  createAdminAppointment(request: CreateAdminAppointmentRequest): Observable<AppointmentResponse> {
    return this.http.post<AppointmentResponse>(`${this.appointmentsUrl}/admin`, request);
  }

  registerPayment(id: number, paymentMethod: PaymentMethod | null): Observable<AppointmentResponse> {
    return this.http.patch<AppointmentResponse>(`${this.appointmentsUrl}/${id}/payment`, {
      paymentMethod,
    });
  }

  // Gastos del salón

  getExpenses(from?: string, to?: string): Observable<Expense[]> {
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    return this.http.get<Expense[]>(this.expensesUrl, { params });
  }

  createExpense(request: ExpenseRequest): Observable<Expense> {
    return this.http.post<Expense>(this.expensesUrl, request);
  }

  updateExpense(id: number, request: ExpenseRequest): Observable<Expense> {
    return this.http.put<Expense>(`${this.expensesUrl}/${id}`, request);
  }

  deleteExpense(id: number): Observable<void> {
    return this.http.delete<void>(`${this.expensesUrl}/${id}`);
  }

  // Galería

  getGallery(): Observable<GalleryImage[]> {
    return this.http.get<GalleryImage[]>(this.galleryUrl);
  }

  galleryImageUrl(image: GalleryImage): string {
    return `${API_BASE_URL}${image.url}`;
  }

  uploadGalleryImage(file: Blob, filename: string, title: string | null): Observable<GalleryImage> {
    const form = new FormData();
    form.append('file', file, filename);
    if (title) form.append('title', title);
    return this.http.post<GalleryImage>(this.adminGalleryUrl, form);
  }

  updateGalleryTitle(id: number, title: string | null): Observable<GalleryImage> {
    return this.http.patch<GalleryImage>(`${this.adminGalleryUrl}/${id}`, { title });
  }

  reorderGallery(imageIds: number[]): Observable<GalleryImage[]> {
    return this.http.put<GalleryImage[]>(`${this.adminGalleryUrl}/order`, { imageIds });
  }

  deleteGalleryImage(id: number): Observable<void> {
    return this.http.delete<void>(`${this.adminGalleryUrl}/${id}`);
  }

  // Cuenta del cliente: contraseña

  changePassword(request: ChangePasswordRequest): Observable<void> {
    return this.http.patch<void>(`${this.accountUrl}/password`, request);
  }

  // Cuenta del cliente: perfil

  updateProfile(request: UpdateProfileRequest): Observable<AuthResponse> {
    return this.http.patch<AuthResponse>(`${this.accountUrl}/profile`, request);
  }

  // Cuenta del cliente: solicitar cambio de teléfono

  requestPhoneChange(phone: string): Observable<VerificationResponse> {
    return this.http.post<VerificationResponse>(`${this.accountUrl}/phone/request`, { phone });
  }

  // Cuenta del cliente: confirmar cambio de teléfono

  confirmPhoneChange(phone: string, code: string): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.accountUrl}/phone/confirm`, { phone, code });
  }

  // Gestión de clientes del panel de administración

  getAdminClients(search = ''): Observable<AdminClient[]> {
    let params = new HttpParams();

    if (search.trim()) {
      params = params.set('search', search.trim());
    }

    return this.http.get<AdminClient[]>(this.adminClientsUrl, { params });
  }

  // Alta presencial: queda pendiente de activar y se envía un código al teléfono.
  createInPersonClient(name: string, phone: string): Observable<AdminClient> {
    return this.http.post<AdminClient>(this.adminClientsUrl, { name, phone });
  }

  getAdminClient(id: number): Observable<AdminClient> {
    return this.http.get<AdminClient>(`${this.adminClientsUrl}/${id}`);
  }

  getAdminClientAppointments(id: number): Observable<AppointmentResponse[]> {
    return this.http.get<AppointmentResponse[]>(`${this.adminClientsUrl}/${id}/appointments`);
  }

  getAdminClientUpcomingAppointments(id: number): Observable<AppointmentResponse[]> {
    return this.http.get<AppointmentResponse[]>(
      `${this.adminClientsUrl}/${id}/upcoming-appointments`,
    );
  }

  /** Corrige el nombre; el cliente ya no podrá cambiarlo desde su cuenta. */
  renameAdminClient(id: number, name: string): Observable<AdminClient> {
    return this.http.patch<AdminClient>(`${this.adminClientsUrl}/${id}/name`, { name });
  }

  setAdminClientBlocked(id: number, blocked: boolean): Observable<AdminClient> {
    return this.http.patch<AdminClient>(
      `${this.adminClientsUrl}/${id}/${blocked ? 'block' : 'unblock'}`,
      {},
    );
  }

  /** Borra los datos personales del cliente y cancela sus citas futuras. */
  deleteAdminClient(id: number): Observable<{ cancelledAppointments: number }> {
    return this.http.delete<{ cancelledAppointments: number }>(`${this.adminClientsUrl}/${id}`);
  }

  // Gastos fijos mensuales

  getRecurringExpenses(): Observable<RecurringExpense[]> {
    return this.http.get<RecurringExpense[]>(this.recurringExpensesUrl);
  }

  createRecurringExpense(request: RecurringExpenseRequest): Observable<RecurringExpense> {
    return this.http.post<RecurringExpense>(this.recurringExpensesUrl, request);
  }

  updateRecurringExpense(id: number, request: RecurringExpenseRequest): Observable<RecurringExpense> {
    return this.http.put<RecurringExpense>(`${this.recurringExpensesUrl}/${id}`, request);
  }

  deactivateRecurringExpense(id: number): Observable<void> {
    return this.http.delete<void>(`${this.recurringExpensesUrl}/${id}`);
  }

  reactivateRecurringExpense(id: number): Observable<RecurringExpense> {
    return this.http.patch<RecurringExpense>(`${this.recurringExpensesUrl}/${id}/reactivate`, {});
  }
}
