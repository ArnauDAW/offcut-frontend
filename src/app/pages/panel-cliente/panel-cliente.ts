import { I18n, LANGS, LocalizedDatePipe, TranslatePipe } from '../../core/i18n/i18n';
import { ChangeDetectorRef, Component, inject, OnInit, NgZone, ViewEncapsulation } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Auth, verificationMessage } from '../../core/services/auth';
import { TelegramCode } from '../../shared/components/telegram-code/telegram-code';
import { RescheduleDialog } from '../../shared/components/reschedule-dialog/reschedule-dialog';
import { DialogHost, Dialogs } from '../../shared/panel/dialogs';
import { Icon, IconName } from '../../shared/panel/icon';
import {
  AppointmentResponse,
  LoyaltyStatus,
  PenaltyStatus,
  WaitlistEntry,
  ChangePasswordRequest,
  UpdateProfileRequest,
  SalonServiceApi,
} from '../../core/services/salon-service';

type ClientSection = 'resumen' | 'citas' | 'historial' | 'datos' | 'contrasena';

const SECTIONS: ClientSection[] = ['resumen', 'citas', 'historial', 'datos', 'contrasena'];

@Component({
  selector: 'app-panel-cliente',
  imports: [
    LocalizedDatePipe,
    TranslatePipe,
    DecimalPipe,
    NgTemplateOutlet,
    RouterLink,
    FormsModule,
    TelegramCode,
    RescheduleDialog,
    DialogHost,
    Icon,
  ],
  templateUrl: './panel-cliente.html',
  styleUrls: ['../../shared/panel/panel-ui.css', './panel-cliente.css'],
  // Todo cuelga de .pui / .client: ver shared/panel/panel-ui.css
  encapsulation: ViewEncapsulation.None,
})
export class PanelCliente implements OnInit {
  protected readonly auth = inject(Auth);
  protected readonly i18n = inject(I18n);
  protected readonly langs = LANGS;
  private readonly dialogs = inject(Dialogs);
  private readonly route = inject(ActivatedRoute);
  private readonly salonServiceApi = inject(SalonServiceApi);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly zone = inject(NgZone);

  private readonly router = inject(Router);

  // NAVEGACIÓN DEL PANEL
  activeSection: ClientSection = 'resumen';

  readonly tabs: { id: ClientSection; label: string; icon: IconName }[] = [
    { id: 'resumen', label: 'Resumen', icon: 'home' },
    { id: 'citas', label: 'Mis citas', icon: 'calendar' },
    { id: 'historial', label: 'Historial', icon: 'clock' },
    { id: 'datos', label: 'Mi perfil', icon: 'user' },
  ];

  /** La contraseña vive dentro de la pestaña del perfil. */
  isTabActive(id: ClientSection): boolean {
    return id === this.activeSection || (id === 'datos' && this.activeSection === 'contrasena');
  }

  constructor() {
    // La sección va en la URL (?s=citas): recargar o volver atrás la conserva.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const section = params.get('s') as ClientSection | null;
      this.activeSection = section && SECTIONS.includes(section) ? section : 'resumen';
      this.cdr.markForCheck();
    });
  }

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
  // La barbería ha fijado el nombre: el cliente ya no puede cambiarlo
  nameLocked = false;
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
  // Las listas se recalculan al cambiar las citas o el minuto, no en cada repintado.
  private _appointments: AppointmentResponse[] = [];
  private listsMinute = -1;
  private upcoming: AppointmentResponse[] = [];
  private history: AppointmentResponse[] = [];

  get appointments(): AppointmentResponse[] {
    return this._appointments;
  }

  set appointments(appointments: AppointmentResponse[]) {
    this._appointments = appointments;
    this.listsMinute = -1;
  }

  private refreshLists(): void {
    const now = Date.now();
    const minute = Math.floor(now / 60_000);
    if (minute === this.listsMinute) return;
    this.listsMinute = minute;

    const closed = ['CANCELLED', 'COMPLETED', 'NO_SHOW'];
    const time = (item: AppointmentResponse) => new Date(item.startTime).getTime();
    const isUpcoming = (item: AppointmentResponse) => time(item) >= now && !closed.includes(item.status);

    this.upcoming = this._appointments.filter(isUpcoming).sort((a, b) => time(a) - time(b));
    this.history = this._appointments.filter((item) => !isUpcoming(item)).sort((a, b) => time(b) - time(a));
  }

  loading = true;
  refreshing = false;
  cancellingId: number | null = null;

  errorMessage = '';
  successMessage = '';

  // HISTORIAL
  readonly historyPageSize = 6;
  historyVisibleCount = this.historyPageSize;

  userName = this.auth.getUser()?.name ?? 'Cliente';

  // CAMBIAR DE SECCIÓN DEL PANEL
  navigateSection(section: ClientSection): void {
    this.activeSection = section;
    void this.router.navigate([], { queryParams: { s: section === 'resumen' ? null : section } });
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
    this.nameLocked = !!user?.nameLocked;

    this.loadAppointments();
    this.loadLoyaltyAndWaitlist();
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
          } else if (error.status === 403 && String(serverMessage).includes('nombre')) {
            // La barbería fijó el nombre mientras tanto: se bloquea el campo.
            this.nameLocked = true;
            this.profileName = this.auth.getUser()?.name ?? this.profileName;
            this.profileErrorMessage = serverMessage;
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
    this.refreshLists();
    return this.upcoming;
  }

  /** «Hoy», «Mañana» o «En 5 días». */
  daysUntil(dateTime: string): string {
    const [year, month, day] = dateTime.substring(0, 10).split('-').map(Number);
    const today = new Date();
    const days = Math.round(
      (Date.UTC(year, month - 1, day) -
        Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) /
        86_400_000,
    );
    if (days <= 0) return this.i18n.t('Hoy');
    return days === 1 ? this.i18n.t('Mañana') : this.i18n.t('En {n} días', { n: days });
  }

  // HISTORIAL COMPLETO
  get historyAppointments(): AppointmentResponse[] {
    this.refreshLists();
    return this.history;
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
      this.historyVisibleCount = this.historyPageSize;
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

  // TARJETA DE FIDELIDAD Y LISTA DE ESPERA
  loyalty: LoyaltyStatus | null = null;
  penalty: PenaltyStatus | null = null;
  loyaltyStamps: boolean[] = [];
  waitlist: WaitlistEntry[] = [];

  private loadLoyaltyAndWaitlist(): void {
    this.salonServiceApi.getMyPenalty().subscribe({
      next: (status) => {
        this.penalty = status;
        this.cdr.detectChanges();
      },
      error: () => undefined,
    });
    this.salonServiceApi.getMyLoyalty().subscribe({
      next: (status) => {
        this.loyalty = status;
        // Sellos de la tarjeta actual: los cortes hechos desde el último premio
        const filled = status.rewardReady || status.rewardBooked ? status.every - 1 : status.every - 1 - status.remaining;
        this.loyaltyStamps = Array.from({ length: Math.max(status.every - 1, 0) }, (_, i) => i < filled);
        this.cdr.detectChanges();
      },
      error: () => undefined,
    });
    this.salonServiceApi.getMyWaitlist().subscribe({
      next: (entries) => {
        this.waitlist = entries ?? [];
        this.cdr.detectChanges();
      },
      error: () => undefined,
    });
  }

  leaveWaitlist(entry: WaitlistEntry): void {
    this.salonServiceApi.leaveWaitlist(entry.id).subscribe({
      next: () => {
        this.waitlist = this.waitlist.filter((item) => item.id !== entry.id);
        this.cdr.detectChanges();
      },
      error: () => undefined,
    });
  }

  // CAMBIAR LA HORA DE UNA CITA
  reschedulingAppointment: AppointmentResponse | null = null;

  onRescheduled(updated: AppointmentResponse): void {
    this.reschedulingAppointment = null;
    this.appointments = this.appointments.map((current) =>
      current.id === updated.id ? { ...current, ...updated } : current,
    );
    this.errorMessage = '';
    this.successMessage = this.i18n.t('Tu cita se ha movido al {date}. Te lo recordaremos igual que antes.', {
      date: this.formatDate(updated.startTime),
    });
    this.cdr.detectChanges();
    this.loadAppointments(true);
  }

  // CANCELAR CITA
  async cancelAppointment(appointment: AppointmentResponse): Promise<void> {
    if (this.cancellingId !== null || this.refreshing || !this.canCancel(appointment)) {
      return;
    }

    const confirmed = await this.dialogs.confirm({
      title: this.i18n.t('Cancelar cita'),
      message:
        this.i18n.t('¿Quieres cancelar la cita de {service} del {date}? Esta acción liberará el horario.', {
          service: this.i18n.t(appointment.serviceName),
          date: this.formatDate(appointment.startTime),
        }) +
        (appointment.paidOnline
          ? ' ' +
            this.i18n.t('Te devolveremos {amount} € a la tarjeta. El recargo de {fee} € no se devuelve.', {
              amount: (Number(appointment.totalPrice) - Number(appointment.penaltyFee ?? 0)).toFixed(2).replace('.', ','),
              fee: Number(appointment.penaltyFee ?? 0).toFixed(2).replace('.', ','),
            })
          : ''),
      confirmLabel: this.i18n.t('Cancelar cita'),
      cancelLabel: this.i18n.t('Volver'),
      danger: true,
    });

    // Mientras se preguntaba ha podido empezar la cita o lanzarse otra acción
    if (!confirmed || this.cancellingId !== null || !this.canCancel(appointment)) {
      return;
    }

    this.cancellingId = appointment.id;
    this.errorMessage = '';
    this.successMessage = '';
    this.cdr.markForCheck();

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
    return this.i18n.t(this.statusText(status));
  }

  private statusText(status: string): string {
    switch (status) {
      case 'PENDING':
        return 'Pendiente de pago';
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
  protected formatDate(value: string): string {
    return new Date(value).toLocaleString(this.i18n.intlLocale(), {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
}
