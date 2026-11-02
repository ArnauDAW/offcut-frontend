import { ChangeDetectorRef, Component, inject, OnInit, NgZone } from '@angular/core';
import { DatePipe, DecimalPipe, registerLocaleData } from '@angular/common';
import { FormsModule } from '@angular/forms';
import localeEs from '@angular/common/locales/es';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { Auth, verificationMessage } from '../../core/services/auth';
import { TelegramCode } from '../../shared/components/telegram-code/telegram-code';
import {
  AppointmentResponse,
  ChangePasswordRequest,
  UpdateProfileRequest,
  SalonServiceApi,
} from '../../core/services/salon-service';

registerLocaleData(localeEs);

@Component({
  selector: 'app-panel-cliente',
  imports: [DatePipe, DecimalPipe, RouterLink, FormsModule, TelegramCode],
  templateUrl: './panel-cliente.html',
  styleUrl: './panel-cliente.css',
})
export class PanelCliente implements OnInit {
  private readonly auth = inject(Auth);
  private readonly salonServiceApi = inject(SalonServiceApi);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly zone = inject(NgZone);

  private readonly router = inject(Router);

  // NAVEGACIÓN DEL PANEL
  activeSection: 'resumen' | 'citas' | 'historial' | 'datos' | 'contrasena' = 'resumen';

  // CAMBIO DE TELÉFONO
  newPhone = '';
  phoneChangeCode = '';
  phoneChangeRequested = false;
  phoneChangeTelegramLink: string | null = null;
  requestingPhoneChange = false;
  confirmingPhoneChange = false;
  phoneChangeErrorMessage = '';
  phoneChangeSuccessMessage = '';

  // PERFIL DEL CLIENTE
  profileName = '';
  profileEmail = '';
  savingProfile = false;
  profileErrorMessage = '';
  profileSuccessMessage = '';

  // CAMBIO DE CONTRASEÑA
  currentPassword = '';
  newPassword = '';
  confirmNewPassword = '';

  showCurrentPassword = false;
  showNewPassword = false;
  showConfirmPassword = false;

  changingPassword = false;
  passwordErrorMessage = '';
  passwordSuccessMessage = '';

  // CITAS
  appointments: AppointmentResponse[] = [];

  loading = true;
  refreshing = false;
  cancellingId: number | null = null;

  errorMessage = '';
  successMessage = '';

  // HISTORIAL
  historyVisibleCount = 3;
  readonly historyPageSize = 3;

  userName = this.auth.getUser()?.name ?? 'Cliente';

  // CAMBIAR DE SECCIÓN DEL PANEL
  navigateSection(section: 'resumen' | 'citas' | 'historial' | 'datos' | 'contrasena'): void {
    this.activeSection = section;

    window.scrollTo({
      top: 0,
      behavior: 'smooth',
    });
  }

  // CERRAR SESIÓN
  logout(): void {
    this.auth.logout();
    void this.router.navigate(['/']);
  }

  ngOnInit(): void {
    const user = this.auth.getUser();

    this.profileName = user?.name ?? '';
    this.profileEmail = user?.email ?? '';

    this.loadAppointments();
  }

  // GUARDAR PERFIL
  saveProfile(): void {
    if (this.savingProfile) {
      return;
    }

    this.profileErrorMessage = '';
    this.profileSuccessMessage = '';

    const name = this.profileName.trim();
    const emailInput = this.profileEmail.trim();
    const email = emailInput ? emailInput.toLowerCase() : null;

    if (!name) {
      this.profileErrorMessage = 'El nombre es obligatorio.';
      return;
    }

    if (name.length > 100) {
      this.profileErrorMessage = 'El nombre no puede superar los 100 caracteres.';
      return;
    }

    if (email && email.length > 150) {
      this.profileErrorMessage = 'El correo no puede superar los 150 caracteres.';
      return;
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.profileErrorMessage = 'Introduce un correo electrónico válido.';
      return;
    }

    const request: UpdateProfileRequest = {
      name,
      email,
    };

    this.savingProfile = true;

    this.salonServiceApi.updateProfile(request).subscribe({
      next: (response) => {
        this.zone.run(() => {
          this.profileName = response.name;
          this.profileEmail = response.email ?? '';
          this.userName = response.name;

          this.auth.updateStoredUser({
            name: response.name,
            email: response.email,
          });

          this.savingProfile = false;
          this.profileSuccessMessage = 'Tus datos personales se han actualizado correctamente.';

          this.cdr.detectChanges();
        });
      },
      error: (error: HttpErrorResponse) => {
        console.error('[OFFCUT] Error actualizando el perfil:', error);

        this.zone.run(() => {
          this.savingProfile = false;

          const serverMessage = error.error?.detail ?? error.error?.message ?? error.error?.title;

          if (error.status === 409) {
            this.profileErrorMessage = 'Este correo ya está asociado a otra cuenta.';
          } else if (error.status === 400) {
            this.profileErrorMessage =
              typeof serverMessage === 'string'
                ? serverMessage
                : 'Revisa el nombre y el formato del correo.';
          } else if (error.status === 401) {
            this.profileErrorMessage = 'Tu sesión ha caducado. Inicia sesión de nuevo.';
          } else {
            this.profileErrorMessage =
              typeof serverMessage === 'string'
                ? serverMessage
                : 'No se han podido actualizar tus datos. Inténtalo de nuevo.';
          }

          this.cdr.detectChanges();
        });
      },
    });
  }

  // SOLICITAR CÓDIGO PARA CAMBIAR EL TELÉFONO
  requestPhoneChange(): void {
    if (this.requestingPhoneChange || this.confirmingPhoneChange) {
      return;
    }

    this.phoneChangeErrorMessage = '';
    this.phoneChangeSuccessMessage = '';

    const phone = this.newPhone.trim().replace(/[\s()-]/g, '');

    if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
      this.phoneChangeErrorMessage =
        'Introduce el teléfono en formato internacional, por ejemplo +34600111222.';
      return;
    }

    const currentPhone = this.auth.getUser()?.phone;

    if (phone === currentPhone) {
      this.phoneChangeErrorMessage = 'El nuevo teléfono debe ser diferente al actual.';
      return;
    }

    this.requestingPhoneChange = true;

    this.salonServiceApi.requestPhoneChange(phone).subscribe({
      next: (response) => {
        this.zone.run(() => {
          this.newPhone = phone;
          this.phoneChangeCode = '';
          this.phoneChangeRequested = true;
          this.requestingPhoneChange = false;
          this.phoneChangeTelegramLink = response?.telegramLink ?? null;
          this.phoneChangeSuccessMessage = verificationMessage(response ?? { message: '' });

          this.cdr.detectChanges();
        });
      },
      error: (error: HttpErrorResponse) => {
        console.error('[OFFCUT] Error solicitando el cambio de teléfono:', error);

        this.zone.run(() => {
          this.requestingPhoneChange = false;

          const message = error.error?.detail ?? error.error?.message ?? error.error?.title;

          if (error.status === 409) {
            this.phoneChangeErrorMessage = 'Este teléfono ya está asociado a otra cuenta.';
          } else if (error.status === 400) {
            this.phoneChangeErrorMessage =
              typeof message === 'string' ? message : 'Comprueba el formato del teléfono.';
          } else if (error.status === 401) {
            this.phoneChangeErrorMessage = 'Tu sesión ha caducado. Inicia sesión de nuevo.';
          } else {
            this.phoneChangeErrorMessage =
              typeof message === 'string'
                ? message
                : 'No se ha podido solicitar el código. Inténtalo de nuevo.';
          }

          this.cdr.detectChanges();
        });
      },
    });
  }

  // CONFIRMAR EL CAMBIO DE TELÉFONO
  confirmPhoneChange(): void {
    if (this.confirmingPhoneChange || this.requestingPhoneChange) {
      return;
    }

    this.phoneChangeErrorMessage = '';
    this.phoneChangeSuccessMessage = '';

    const phone = this.newPhone.trim().replace(/[\s()-]/g, '');
    const code = this.phoneChangeCode.trim();

    if (!this.phoneChangeRequested) {
      this.phoneChangeErrorMessage = 'Primero solicita un código de verificación.';
      return;
    }

    if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
      this.phoneChangeErrorMessage = 'El teléfono introducido no tiene un formato válido.';
      return;
    }

    if (!/^\d{6}$/.test(code)) {
      this.phoneChangeErrorMessage = 'Introduce el código de verificación de 6 cifras.';
      return;
    }

    this.confirmingPhoneChange = true;

    this.salonServiceApi.confirmPhoneChange(phone, code).subscribe({
      next: (response) => {
        this.zone.run(() => {
          // Guarda el nuevo teléfono y el JWT renovado.
          this.auth.saveSession(response);

          this.newPhone = '';
          this.phoneChangeCode = '';
          this.phoneChangeRequested = false;
          this.confirmingPhoneChange = false;
          this.phoneChangeSuccessMessage = 'Tu número de teléfono se ha cambiado correctamente.';

          this.cdr.detectChanges();
        });
      },
      error: (error: HttpErrorResponse) => {
        console.error('[OFFCUT] Error confirmando el cambio de teléfono:', error);

        this.zone.run(() => {
          this.confirmingPhoneChange = false;

          const message = error.error?.detail ?? error.error?.message ?? error.error?.title;

          if (error.status === 409) {
            this.phoneChangeErrorMessage = 'Este teléfono ya está asociado a otra cuenta.';
          } else if (error.status === 400 || error.status === 429) {
            this.phoneChangeErrorMessage =
              typeof message === 'string' ? message : 'El código no es válido o ha caducado.';
          } else if (error.status === 401) {
            this.phoneChangeErrorMessage = 'Tu sesión ha caducado. Inicia sesión de nuevo.';
          } else {
            this.phoneChangeErrorMessage =
              typeof message === 'string'
                ? message
                : 'No se ha podido cambiar el teléfono. Inténtalo de nuevo.';
          }

          this.cdr.detectChanges();
        });
      },
    });
  }

  // CARGAR CITAS
  loadAppointments(isRefresh = false): void {
    if (this.refreshing || (this.loading && isRefresh)) {
      return;
    }

    this.loading = !isRefresh;
    this.refreshing = isRefresh;
    this.errorMessage = '';

    this.salonServiceApi.getMyAppointments().subscribe({
      next: (appointments) => {
        this.zone.run(() => {
          this.appointments = appointments ?? [];
          this.loading = false;
          this.refreshing = false;
          this.cdr.detectChanges();
        });
      },
      error: (error: HttpErrorResponse) => {
        console.error('[OFFCUT] Error cargando las citas:', error);

        this.zone.run(() => {
          this.errorMessage =
            error.status === 401
              ? 'Tu sesión ha caducado. Inicia sesión de nuevo.'
              : 'No se han podido cargar tus citas. Inténtalo de nuevo.';

          this.loading = false;
          this.refreshing = false;
          this.cdr.detectChanges();
        });
      },
    });
  }

  // PRÓXIMA CITA PARA EL RESUMEN
  get nextAppointment(): AppointmentResponse | null {
    return this.upcomingAppointments[0] ?? null;
  }

  // PRÓXIMAS CITAS
  get upcomingAppointments(): AppointmentResponse[] {
    const now = Date.now();

    return this.appointments
      .filter(
        (appointment) =>
          new Date(appointment.startTime).getTime() >= now &&
          appointment.status !== 'CANCELLED' &&
          appointment.status !== 'COMPLETED' &&
          appointment.status !== 'NO_SHOW',
      )
      .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
  }

  // HISTORIAL COMPLETO
  get historyAppointments(): AppointmentResponse[] {
    const now = Date.now();

    return this.appointments
      .filter(
        (appointment) =>
          appointment.status === 'CANCELLED' ||
          appointment.status === 'COMPLETED' ||
          appointment.status === 'NO_SHOW' ||
          new Date(appointment.startTime).getTime() < now,
      )
      .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
  }

  // CITAS VISIBLES DEL HISTORIAL
  get visibleHistoryAppointments(): AppointmentResponse[] {
    return this.historyAppointments.slice(0, this.historyVisibleCount);
  }

  // COMPROBAR SI QUEDAN CITAS POR MOSTRAR
  get hasMoreHistory(): boolean {
    return this.historyVisibleCount < this.historyAppointments.length;
  }

  // MOSTRAR MÁS O CONTRAER EL HISTORIAL
  toggleHistory(): void {
    if (this.hasMoreHistory) {
      this.historyVisibleCount += this.historyPageSize;
    } else {
      this.historyVisibleCount = 3;
    }
  }

  // COMPROBAR SI SE PUEDE CANCELAR
  canCancel(appointment: AppointmentResponse): boolean {
    return (
      appointment.status !== 'CANCELLED' &&
      appointment.status !== 'COMPLETED' &&
      new Date(appointment.startTime).getTime() > Date.now()
    );
  }

  // CANCELAR CITA
  cancelAppointment(appointment: AppointmentResponse): void {
    if (this.cancellingId !== null || this.refreshing || !this.canCancel(appointment)) {
      return;
    }

    const confirmed = window.confirm(
      `¿Quieres cancelar la cita de ${appointment.serviceName} del ${this.formatDate(
        appointment.startTime,
      )}? Esta acción liberará el horario.`,
    );

    if (!confirmed) {
      return;
    }

    this.cancellingId = appointment.id;
    this.errorMessage = '';
    this.successMessage = '';

    this.salonServiceApi.cancelAppointment(appointment.id).subscribe({
      next: (cancelledAppointment) => {
        this.zone.run(() => {
          this.appointments = this.appointments.map((current) =>
            current.id === appointment.id
              ? {
                  ...current,
                  ...cancelledAppointment,
                  status: 'CANCELLED',
                }
              : current,
          );

          this.cancellingId = null;
          this.successMessage = 'La cita se ha cancelado correctamente.';

          this.cdr.detectChanges();
          this.loadAppointments(true);
        });
      },
      error: (error: HttpErrorResponse) => {
        console.error('[OFFCUT] Error cancelando la cita:', error);

        this.zone.run(() => {
          this.cancellingId = null;
          this.errorMessage =
            error.error?.detail ??
            error.error?.message ??
            'No se ha podido confirmar la cancelación. Comprueba el estado de tus citas.';

          this.cdr.detectChanges();
          this.loadAppointments(true);
        });
      },
    });
  }

  // ACTUALIZAR CITAS
  refresh(): void {
    this.successMessage = '';
    this.loadAppointments(true);
  }

  // CAMBIAR CONTRASEÑA
  changePassword(): void {
    if (this.changingPassword) {
      return;
    }

    this.passwordErrorMessage = '';
    this.passwordSuccessMessage = '';

    if (!this.currentPassword || !this.newPassword || !this.confirmNewPassword) {
      this.passwordErrorMessage = 'Completa todos los campos.';
      return;
    }

    if (this.newPassword.length < 8 || this.newPassword.length > 72) {
      this.passwordErrorMessage = 'La nueva contraseña debe tener entre 8 y 72 caracteres.';
      return;
    }

    if (this.newPassword !== this.confirmNewPassword) {
      this.passwordErrorMessage = 'Las nuevas contraseñas no coinciden.';
      return;
    }

    if (this.currentPassword === this.newPassword) {
      this.passwordErrorMessage = 'La nueva contraseña debe ser diferente de la actual.';
      return;
    }

    const request: ChangePasswordRequest = {
      currentPassword: this.currentPassword,
      newPassword: this.newPassword,
    };

    this.changingPassword = true;

    this.salonServiceApi.changePassword(request).subscribe({
      next: () => {
        this.zone.run(() => {
          this.currentPassword = '';
          this.newPassword = '';
          this.confirmNewPassword = '';

          this.showCurrentPassword = false;
          this.showNewPassword = false;
          this.showConfirmPassword = false;

          this.changingPassword = false;
          this.passwordSuccessMessage = 'Tu contraseña se ha cambiado correctamente.';

          this.cdr.detectChanges();
        });
      },
      error: (error: HttpErrorResponse) => {
        console.error('[OFFCUT] Error cambiando la contraseña:', error);

        this.zone.run(() => {
          this.changingPassword = false;

          const serverMessage = error.error?.detail ?? error.error?.message ?? error.error?.title;

          this.passwordErrorMessage =
            typeof serverMessage === 'string'
              ? serverMessage
              : error.status === 401
                ? 'Tu sesión ha caducado. Inicia sesión de nuevo.'
                : 'No se ha podido cambiar la contraseña. Inténtalo de nuevo.';

          this.cdr.detectChanges();
        });
      },
    });
  }

  // TRADUCIR ESTADOS
  statusLabel(status: string): string {
    switch (status) {
      case 'PENDING':
        return 'Pendiente de confirmación';
      case 'CONFIRMED':
        return 'Confirmada';
      case 'CANCELLED':
        return 'Cancelada';
      case 'COMPLETED':
        return 'Completada';
      case 'NO_SHOW':
        return 'No asististe';
      default:
        return status;
    }
  }

  // FORMATO COMPLETO DE FECHA
  private formatDate(value: string): string {
    return new Date(value).toLocaleString('es-ES', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
}
