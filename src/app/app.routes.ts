import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { Home } from './pages/home/home';
import { authGuard } from './core/guards/auth.guard';
import { adminGuard } from './core/guards/admin.guard';
import { clientPanelGuard } from './core/guards/client-panel.guard';

// Solo la portada va en el bundle inicial; el resto de páginas se descargan
// al visitarlas, de modo que la web pública no carga el panel de administración.
export const routes: Routes = [
  { path: '', component: Home },
  {
    path: 'login',
    loadComponent: () => import('./pages/login/login').then((m) => m.Login),
  },
  {
    path: 'registro',
    loadComponent: () => import('./pages/registro/registro').then((m) => m.Registro),
  },
  {
    path: 'activar-cuenta',
    loadComponent: () =>
      import('./pages/activar-cuenta/activar-cuenta').then((m) => m.ActivarCuenta),
  },
  // Servicios es una sección de la portada; la URL antigua lleva hasta ella.
  {
    path: 'servicios',
    redirectTo: () => inject(Router).createUrlTree(['/'], { fragment: 'servicios' }),
  },
  {
    path: 'galeria',
    loadComponent: () => import('./pages/galeria/galeria').then((m) => m.Galeria),
  },
  {
    path: 'citas',
    loadComponent: () => import('./pages/citas/citas').then((m) => m.Citas),
    canActivate: [authGuard],
  },
  {
    path: 'panel',
    loadComponent: () =>
      import('./pages/panel-cliente/panel-cliente').then((m) => m.PanelCliente),
    canActivate: [authGuard, clientPanelGuard],
  },
  {
    path: 'admin',
    loadComponent: () => import('./pages/panel-admin/panel-admin').then((m) => m.PanelAdmin),
    canActivate: [adminGuard],
  },
  {
    path: 'aviso-legal',
    loadComponent: () => import('./pages/legal/legal').then((m) => m.Legal),
    data: { document: 'aviso-legal' },
  },
  {
    path: 'politica-de-privacidad',
    loadComponent: () => import('./pages/legal/legal').then((m) => m.Legal),
    data: { document: 'privacidad' },
  },
  {
    path: 'politica-de-cookies',
    loadComponent: () => import('./pages/legal/legal').then((m) => m.Legal),
    data: { document: 'cookies' },
  },
  { path: '**', redirectTo: '' },
];
