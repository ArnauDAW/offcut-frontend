import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface LoginRequest {
  phone: string;
  password: string;
}

export interface RegisterRequest {
  name: string;
  phone: string;
  email: string | null;
}

export interface VerificationRequest {
  phone: string;
}

export interface ActivateAccountRequest {
  phone: string;
  code: string;
  password: string;
}

export interface VerificationResponse {
  message: string;
  /** El código ya se ha enviado por Telegram. */
  telegramSent?: boolean | null;
  /** Enlace al bot para recibir el código cuando el teléfono aún no está vinculado. */
  telegramLink?: string | null;
}

/** Texto a mostrar tras pedir un código (vacío si hay que abrir el bot de Telegram). */
export function verificationMessage(response: VerificationResponse): string {
  if (response.telegramSent) {
    return 'Te hemos enviado el código por Telegram. Caduca en 5 minutos.';
  }
  return response.telegramLink ? '' : 'Te hemos enviado un código de seis cifras. Caduca en 5 minutos.';
}

export interface AuthResponse {
  token: string;
  id: number;
  name: string;
  phone: string;
  email: string | null;
  role: string;
  /** El administrador ha fijado el nombre: el cliente ya no puede cambiarlo. */
  nameLocked?: boolean;
}

export interface AuthUser {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  role: string;
  nameLocked?: boolean;
}

/** Motivo del último cierre de sesión forzado, para explicarlo en el login. */
export type SessionEndReason = 'expired' | 'blocked' | null;

@Injectable({
  providedIn: 'root',
})
export class Auth {
  private http = inject(HttpClient);
  private readonly apiUrl = '/api/auth';

  readonly isAuthenticated = signal(this.hasStoredSession());
  readonly sessionEndReason = signal<SessionEndReason>(null);

  login(request: LoginRequest): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.apiUrl}/login`, request);
  }

  /**
   * La sesión dura 90 días y se renueva cada vez que se abre la web o la app, así
   * que en la práctica solo se cierra si el usuario sale o pasa 90 días sin entrar.
   * Si el servidor la rechaza (caducada o cuenta bloqueada), el interceptor la cierra.
   */
  refreshSession(): void {
    if (!this.hasStoredSession()) return;

    this.http.post<AuthResponse>(`${this.apiUrl}/refresh`, {}).subscribe({
      next: (response) => this.saveSession(response),
      // Sin conexión (o servidor caído) se mantiene la sesión guardada.
      error: () => undefined,
    });
  }

  /** Cierra la sesión porque el servidor la ha rechazado. */
  endSession(reason: Exclude<SessionEndReason, null>): void {
    if (!this.hasStoredSession()) return;
    this.logout();
    this.sessionEndReason.set(reason);
  }

  register(request: RegisterRequest): Observable<VerificationResponse> {
    return this.http.post<VerificationResponse>(`${this.apiUrl}/register`, request);
  }

  requestVerification(request: VerificationRequest): Observable<VerificationResponse> {
    return this.http.post<VerificationResponse>(`${this.apiUrl}/verification/request`, request);
  }

  activateAccount(request: ActivateAccountRequest): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.apiUrl}/activate`, request);
  }

  saveSession(response: AuthResponse): void {
    localStorage.setItem('offcut_token', response.token);

    const user: AuthUser = {
      id: response.id,
      name: response.name,
      phone: response.phone,
      email: response.email,
      role: response.role,
      nameLocked: !!response.nameLocked,
    };

    localStorage.setItem('offcut_user', JSON.stringify(user));
    this.isAuthenticated.set(true);
    this.sessionEndReason.set(null);
  }

  getUser(): AuthUser | null {
    const storedUser = localStorage.getItem('offcut_user');

    if (!storedUser) {
      return null;
    }

    try {
      return JSON.parse(storedUser) as AuthUser;
    } catch {
      return null;
    }
  }

  updateStoredUser(updatedData: { name: string; email: string | null }): void {
    const currentUser = this.getUser();

    if (!currentUser) {
      return;
    }

    const updatedUser: AuthUser = {
      ...currentUser,
      name: updatedData.name,
      email: updatedData.email,
    };

    localStorage.setItem('offcut_user', JSON.stringify(updatedUser));
  }

  logout(): void {
    localStorage.removeItem('offcut_token');
    localStorage.removeItem('offcut_user');
    this.isAuthenticated.set(false);
  }

  private hasStoredSession(): boolean {
    return typeof localStorage !== 'undefined' && !!localStorage.getItem('offcut_token');
  }
}
