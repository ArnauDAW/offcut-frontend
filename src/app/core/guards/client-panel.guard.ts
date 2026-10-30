import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Auth } from '../services/auth';

/**
 * El panel de cliente es solo para clientes: un administrador que llegue a /panel
 * (por un enlace antiguo o escribiendo la URL) se envía a su panel de administración.
 */
export const clientPanelGuard: CanActivateFn = () => {
  const auth = inject(Auth);
  const router = inject(Router);

  if (auth.getUser()?.role?.toUpperCase() === 'ADMIN') {
    return router.createUrlTree(['/admin']);
  }

  return true;
};
