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
}

export interface AuthResponse {
  token: string;
  id: number;
  name: string;
  phone: string;
  email: string | null;
  role: string;
}

export interface AuthUser {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  role: string;
}

@Injectable({
  providedIn: 'root',
})
export class Auth {
  private http = inject(HttpClient);
  private readonly apiUrl = 'http://localhost:8080/api/auth';

  readonly isAuthenticated = signal(this.hasStoredSession());

  login(request: LoginRequest): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.apiUrl}/login`, request);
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
    };

    localStorage.setItem('offcut_user', JSON.stringify(user));
    this.isAuthenticated.set(true);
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
