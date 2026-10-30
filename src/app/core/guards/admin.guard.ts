import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Auth } from '../services/auth';

export const adminGuard: CanActivateFn = (_route, state) => {
  const auth = inject(Auth);
  const router = inject(Router);

  // Comprobar que existe una sesión
  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/login'], {
      queryParams: {
        returnUrl: state.url,
      },
    });
  }

  // Comprobar que el usuario tiene el rol ADMIN
  const user = auth.getUser();

  if (user?.role?.toUpperCase() === 'ADMIN') {
    return true;
  }

  // Los clientes no pueden acceder al panel de administración
  return router.createUrlTree(['/panel']);
};
