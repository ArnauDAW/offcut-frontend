import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { Auth } from './auth';

const BLOCKED_MESSAGE = 'cuenta está bloqueada';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (typeof localStorage === 'undefined') {
    return next(req);
  }

  const token = localStorage.getItem('offcut_token');

  if (!token) {
    return next(req);
  }

  const auth = inject(Auth);
  const router = inject(Router);

  const authenticatedRequest = req.clone({
    setHeaders: {
      Authorization: `Bearer ${token}`,
    },
  });

  return next(authenticatedRequest).pipe(
    catchError((error: unknown) => {
      // Solo las llamadas a nuestra API: un 401 significa que la sesión ya no vale
      // (caducada o cuenta bloqueada) y se cierra en lugar de dejar la web a medias.
      if (
        error instanceof HttpErrorResponse &&
        req.url.startsWith('/api/') &&
        // En el login un 401 es «contraseña incorrecta», no una sesión caducada
        !req.url.startsWith('/api/auth/login')
      ) {
        const message = String(error.error?.message ?? '');
        const blocked = error.status === 403 && message.includes(BLOCKED_MESSAGE);

        if (error.status === 401 || blocked) {
          auth.endSession(blocked ? 'blocked' : 'expired');
          void router.navigate(['/login']);
        }
      }
      return throwError(() => error);
    }),
  );
};
