import { Routes } from '@angular/router';
import { Home } from './pages/home/home';
import { Login } from './pages/login/login';
import { Registro } from './pages/registro/registro';
import { ActivarCuenta } from './pages/activar-cuenta/activar-cuenta';
import { Citas } from './pages/citas/citas';
import { authGuard } from './core/guards/auth.guard';

export const routes: Routes = [
  { path: '', component: Home },
  { path: 'login', component: Login },
  { path: 'registro', component: Registro },
  { path: 'activar-cuenta', component: ActivarCuenta },
  {
    path: 'citas',
    component: Citas,
    canActivate: [authGuard],
  },
  { path: '**', redirectTo: '' },
];
