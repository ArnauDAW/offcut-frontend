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
import { Auth } from '../../core/services/auth';
import { refreshView } from '../../core/utils/refresh-view';

@Component({
  selector: 'app-login',
  imports: [TranslatePipe, FormsModule, RouterLink],
  templateUrl: './login.html',
  styleUrl: '../auth-shared.css',
})
export class Login implements AfterViewInit, OnDestroy {
  private auth = inject(Auth);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);

  @ViewChild('phoneInput')
  private phoneInputElement!: ElementRef<HTMLInputElement>;

  private phoneWidget?: Iti;

  phone = '';
  password = '';
  showPassword = false;

  loading = false;
  // Si se llega aquí porque el servidor cerró la sesión, se explica el motivo.
  errorMessage =
    this.auth.sessionEndReason() === 'blocked'
      ? 'Tu cuenta está bloqueada. Si crees que es un error, contacta con la barbería.'
      : this.auth.sessionEndReason() === 'expired'
        ? 'Tu sesión ha caducado. Vuelve a iniciar sesión.'
        : '';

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

  onSubmit(): void {
    if (this.loading) {
      return;
    }

    const fullPhone = this.phoneWidget?.getNumber() ?? '';

    if (!fullPhone || !this.phoneInputElement.nativeElement.value.trim()) {
      this.errorMessage = 'Introduce tu número de teléfono.';
      return;
    }

    this.errorMessage = '';
    this.loading = true;

    this.auth
      .login({
        phone: fullPhone,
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

          const returnUrl = this.router.parseUrl(this.router.url).queryParams['returnUrl'];

          const destination =
            typeof returnUrl === 'string' &&
            returnUrl.startsWith('/') &&
            !returnUrl.startsWith('//')
              ? returnUrl
              : '/';

          void this.router.navigateByUrl(destination);
        },

        error: (error) => {
          console.error('Error en login:', error.status, error);

          if (error.status === 0) {
            this.errorMessage = 'No se ha podido conectar con el servidor. Inténtalo de nuevo.';
          } else if (error.status === 401) {
            this.errorMessage =
              'Teléfono o contraseña incorrectos. Comprueba también que tu cuenta esté activada.';
          } else if (error.status === 400) {
            this.errorMessage =
              'El formato del teléfono no es válido. Comprueba el prefijo y el número.';
          } else if (error.status === 403) {
            this.errorMessage =
              error.error?.message ||
              'Tu cuenta está bloqueada. Si crees que es un error, contacta con la barbería.';
          } else {
            this.errorMessage = 'Ha ocurrido un error al iniciar sesión. Inténtalo de nuevo.';
          }
        },
      });
  }
}
