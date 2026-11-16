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
import { Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import intlTelInput from 'intl-tel-input';
import type { Iti } from 'intl-tel-input';
import { Auth, verificationMessage } from '../../core/services/auth';
import { refreshView } from '../../core/utils/refresh-view';
import { TelegramCode } from '../../shared/components/telegram-code/telegram-code';

@Component({
  selector: 'app-registro',
  imports: [TranslatePipe, FormsModule, RouterLink, TelegramCode],
  templateUrl: './registro.html',
  styleUrl: '../auth-shared.css',
})
export class Registro implements AfterViewInit, OnDestroy {
  private auth = inject(Auth);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);

  @ViewChild('phoneInput')
  private phoneInputElement!: ElementRef<HTMLInputElement>;

  private phoneWidget?: Iti;

  name = '';
  phone = '';
  email = '';
  code = '';
  password = '';
  confirmPassword = '';

  showPassword = false;
  showConfirmPassword = false;
  verificationStep = false;
  telegramLink: string | null = null;
  loading = false;
  sendingCode = false;
  errorMessage = '';
  successMessage = '';

  ngAfterViewInit(): void {
    this.phoneWidget = intlTelInput(this.phoneInputElement.nativeElement, {
      initialCountry: 'es',
      separateDialCode: true,
      loadUtils: () => import('intl-tel-input/utils'),
    });
  }

  ngOnDestroy(): void {
    this.phoneWidget?.destroy();
  }

  onRegister(): void {
    if (this.loading || this.verificationStep) {
      return;
    }

    const fullPhone = this.phoneWidget?.getNumber() ?? '';

    if (!this.name.trim()) {
      this.errorMessage = 'Introduce tu nombre.';
      return;
    }

    if (!fullPhone || !this.phoneInputElement.nativeElement.value.trim()) {
      this.errorMessage = 'Introduce tu número de teléfono.';
      return;
    }

    if (this.phoneWidget && !this.phoneWidget.isValidNumber()) {
      this.errorMessage = 'El número de teléfono no es válido.';
      return;
    }

    if (this.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email.trim())) {
      this.errorMessage = 'Introduce un correo electrónico válido.';
      return;
    }

    this.errorMessage = '';
    this.successMessage = '';
    this.loading = true;

    this.auth
      .register({
        name: this.name.trim(),
        phone: fullPhone,
        email: this.email.trim() || null,
      })
      .pipe(
        finalize(() => {
          this.loading = false;
        }),
        // Sin zone.js el mensaje de error no se mostraría hasta la siguiente interacción.
        refreshView(this.cdr),
      )
      .subscribe({
        next: (response) => {
          this.phone = fullPhone;
          this.verificationStep = true;
          this.successMessage = response.message || 'Registro iniciado correctamente.';

          this.requestCode();
        },
        error: (error) => {
          console.error('Error en registro:', error.status, error);

          if (error.status === 0) {
            this.errorMessage = 'No se ha podido conectar con el servidor.';
          } else if (error.status === 409) {
            this.errorMessage =
              error.error?.detail ||
              error.error?.message ||
              'Este teléfono o correo ya tiene una cuenta. Si te registramos en la barbería, actívala en «Activa tu cuenta».';
          } else if (error.status === 400) {
            this.errorMessage = 'Revisa el nombre, el teléfono y el correo introducidos.';
          } else {
            this.errorMessage = 'No se ha podido completar el registro. Inténtalo de nuevo.';
          }
        },
      });
  }

  requestCode(): void {
    if (this.sendingCode) {
      return;
    }

    this.errorMessage = '';
    this.successMessage = '';
    this.sendingCode = true;

    this.auth
      .requestVerification({
        phone: this.phone,
      })
      .pipe(
        finalize(() => {
          this.sendingCode = false;
        }),
        // Sin zone.js el mensaje de error no se mostraría hasta la siguiente interacción.
        refreshView(this.cdr),
      )
      .subscribe({
        next: (response) => {
          this.telegramLink = response.telegramLink ?? null;
          this.successMessage = verificationMessage(response);
        },
        error: (error) => {
          console.error('Error al solicitar verificación:', error);

          this.errorMessage =
            'La cuenta se ha registrado, pero no se ha podido solicitar el código. Puedes intentarlo de nuevo.';
        },
      });
  }

  onActivate(): void {
    if (this.loading) {
      return;
    }

    if (!/^\d{6}$/.test(this.code)) {
      this.errorMessage = 'Introduce el código de verificación de seis cifras.';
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
      .activateAccount({
        phone: this.phone,
        code: this.code,
        password: this.password,
      })
      .pipe(
        finalize(() => {
          this.loading = false;
        }),
        // Sin zone.js el mensaje de error no se mostraría hasta la siguiente interacción.
        refreshView(this.cdr),
      )
      .subscribe({
        next: (response) => {
          this.auth.saveSession(response);
          void this.router.navigate(['/']);
        },
        error: (error) => {
          console.error('Error al activar cuenta:', error.status, error);

          if (error.status === 0) {
            this.errorMessage = 'No se ha podido conectar con el servidor.';
          } else if (error.status === 404) {
            this.errorMessage = 'No existe una cuenta pendiente asociada a este teléfono.';
          } else if (error.status === 409) {
            this.errorMessage = 'Esta cuenta ya tiene una contraseña o ha sido activada.';
          } else if (error.status === 400) {
            this.errorMessage =
              error.error?.detail ||
              error.error?.message ||
              'El código no es válido o ha caducado. Solicita uno nuevo si es necesario.';
          } else {
            this.errorMessage = 'No se ha podido activar la cuenta. Inténtalo de nuevo.';
          }
        },
      });
  }
}
