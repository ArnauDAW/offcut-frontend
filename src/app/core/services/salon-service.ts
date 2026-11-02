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
}

export type PaymentMethod = 'CASH' | 'CARD' | 'BIZUM';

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

  getAdminActivity(): Observable<ActivityEvent[]> {
    return this.http.get<ActivityEvent[]>(this.activityUrl);
  }

  // Citas y disponibilidad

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

  getAllAppointments(): Observable<AppointmentResponse[]> {
    return this.http.get<AppointmentResponse[]>(this.appointmentsUrl);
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
}
