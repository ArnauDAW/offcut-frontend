import { TranslatePipe } from '../../core/i18n/i18n';
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  inject,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import intlTelInput from 'intl-tel-input';
import type { Iti } from 'intl-tel-input';
import { Auth, verificationMessage } from '../../core/services/auth';
import { refreshView } from '../../core/utils/refresh-view';
import { TelegramCode } from '../../shared/components/telegram-code/telegram-code';

/**
 * Activación de una cuenta creada por el administrador en la barbería:
 * el cliente pide un código con su teléfono y crea su contraseña.
 */
@Component({
  selector: 'app-activar-cuenta',
  imports: [TranslatePipe, FormsModule, RouterLink, TelegramCode],
  templateUrl: './activar-cuenta.html',
  styleUrl: '../auth-shared.css',
})
export class ActivarCuenta implements AfterViewInit, OnDestroy {
  private auth = inject(Auth);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private cdr = inject(ChangeDetectorRef);

  @ViewChild('phoneInput')
  private phoneInputElement?: ElementRef<HTMLInputElement>;

  private phoneWidget?: Iti;

  codeStep = false;
  telegramLink: string | null = null;
  phone = '';
  code = '';
  password = '';
  confirmPassword = '';
  showPassword = false;
  showConfirmPassword = false;

  loading = false;
  errorMessage = '';
  successMessage = '';

  ngAfterViewInit(): void {
    if (!this.phoneInputElement) return;

    this.phoneWidget = intlTelInput(this.phoneInputElement.nativeElement, {
      initialCountry: 'es',
      separateDialCode: true,
      loadUtils: () => import('intl-tel-input/utils'),
    });

    const phone = this.route.snapshot.queryParamMap.get('telefono');
    if (phone) this.phoneWidget.setNumber(phone);
  }

  ngOnDestroy(): void {
    this.phoneWidget?.destroy();
  }

  requestCode(): void {
    if (this.loading) return;

    const fullPhone = this.codeStep ? this.phone : (this.phoneWidget?.getNumber() ?? '');

    if (!fullPhone) {
      this.errorMessage = 'Introduce tu número de teléfono.';
      return;
    }

    this.errorMessage = '';
    this.successMessage = '';
    this.loading = true;

    this.auth
      .requestVerification({ phone: fullPhone })
      .pipe(
        finalize(() => (this.loading = false)),
        refreshView(this.cdr),
      )
      .subscribe({
        next: (response) => {
          this.phone = fullPhone;
          this.phoneWidget?.destroy();
          this.phoneWidget = undefined;
          this.codeStep = true;
          this.telegramLink = response.telegramLink ?? null;
          this.successMessage = verificationMessage(response);
        },
        error: (error) => {
          if (error.status === 0) {
            this.errorMessage = 'No se ha podido conectar con el servidor.';
          } else if (error.status === 409) {
            this.errorMessage = 'Esta cuenta ya está activada: inicia sesión con tu contraseña.';
          } else if (error.status === 400) {
            this.errorMessage =
              'No hay ninguna cuenta pendiente de activar con este teléfono. Si no te registraron en la barbería, crea una cuenta.';
          } else {
            this.errorMessage = 'No se ha podido enviar el código. Inténtalo de nuevo.';
          }
        },
      });
  }

  activate(): void {
    if (this.loading) return;

    if (!/^\d{6}$/.test(this.code)) {
      this.errorMessage = 'Introduce el código de seis cifras.';
      return;
    }

    if (this.password.length < 8 || this.password.length > 72) {
      this.errorMessage = 'La contraseña debe tener entre 8 y 72 caracteres.';
      return;
    }

    if (this.password !== this.confirmPassword) {
      this.errorMessage = 'Las contraseñas no coinciden.';
      return;
    }

    this.errorMessage = '';
    this.successMessage = '';
    this.loading = true;

    this.auth
      .activateAccount({ phone: this.phone, code: this.code, password: this.password })
      .pipe(
        finalize(() => (this.loading = false)),
        refreshView(this.cdr),
      )
      .subscribe({
        next: (response) => {
          this.auth.saveSession(response);
          void this.router.navigate(['/panel']);
        },
        error: (error) => {
          if (error.status === 0) {
            this.errorMessage = 'No se ha podido conectar con el servidor.';
          } else if (error.status === 429) {
            this.errorMessage = 'Demasiados intentos. Pide un código nuevo.';
          } else if (error.status === 409) {
            this.errorMessage = 'Esta cuenta ya está activada: inicia sesión con tu contraseña.';
          } else {
            this.errorMessage =
              error.error?.message === 'El codigo ha caducado'
                ? 'El código ha caducado. Pide uno nuevo.'
                : 'El código no es correcto. Revísalo o pide uno nuevo.';
          }
        },
      });
  }

  changePhone(): void {
    this.codeStep = false;
    this.telegramLink = null;
    this.code = '';
    this.errorMessage = '';
    this.successMessage = '';
    this.cdr.detectChanges();
    this.ngAfterViewInit();
    this.phoneWidget?.setNumber(this.phone);
  }
}
