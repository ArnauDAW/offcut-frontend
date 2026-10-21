import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface SalonService {
  id: number;
  name: string;
  description: string | null;
  price: number;
  durationMinutes: number;
}

export interface OccupiedSlot {
  startTime: string;
  endTime: string;
}

export type BeardSupplement = 'NONE' | 'BEARD_TOUCH_UP' | 'SHORT_FULL_BEARD' | 'LONG_FULL_BEARD';

export interface CreateAppointmentRequest {
  serviceId: number;
  startTime: string;
  beardSupplement: BeardSupplement;
  notes?: string;
}

export interface AppointmentResponse {
  id: number;
  clientId: number;
  clientName: string;
  serviceId: number;
  serviceName: string;
  servicePrice: number;
  beardSupplementName: string;
  totalPrice: number;
  startTime: string;
  endTime: string;
  notes: string | null;
  status: string;
}

@Injectable({
  providedIn: 'root',
})
export class SalonServiceApi {
  private readonly http = inject(HttpClient);

  private readonly apiUrl = 'http://localhost:8080/api/services';
  private readonly appointmentsUrl = 'http://localhost:8080/api/appointments';

  getServices(): Observable<SalonService[]> {
    return this.http.get<SalonService[]>(this.apiUrl);
  }

  getServiceById(id: number): Observable<SalonService> {
    return this.http.get<SalonService>(`${this.apiUrl}/${id}`);
  }

  getAvailability(date: string): Observable<OccupiedSlot[]> {
    const params = new HttpParams().set('date', date);

    return this.http.get<OccupiedSlot[]>(`${this.appointmentsUrl}/availability`, { params });
  }

  createAppointment(request: CreateAppointmentRequest): Observable<AppointmentResponse> {
    return this.http.post<AppointmentResponse>(this.appointmentsUrl, request);
  }
}
