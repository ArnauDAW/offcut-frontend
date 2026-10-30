import { Component, HostListener, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs';
import { Auth } from '../../../core/services/auth';
import { SALON_INFO } from '../../../core/config/salon-info';

@Component({
  selector: 'app-header',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './header.html',
  styleUrl: './header.css',
})
export class Header {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);

  isScrolled = false;
  menuOpen = false;

  readonly shopEnabled = SALON_INFO.shopEnabled;

  constructor() {
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe(() => {
      this.isScrolled = false;
      this.closeMenu();
    });
  }

  get isAuthPage(): boolean {
    return ['/login', '/registro'].includes(this.router.url.split('?')[0]);
  }

  // En los paneles de cliente y administración la cabecera se queda fija en su estado
  // inicial y sin menú de navegación: solo se ofrece volver al inicio.
  get isPanelPage(): boolean {
    const path = this.router.url.split(/[?#]/)[0];
    return ['/panel', '/admin'].some((base) => path === base || path.startsWith(base + '/'));
  }

  get headerScrolled(): boolean {
    return this.isScrolled && !this.isAuthPage && !this.isPanelPage;
  }

  get isLoggedIn(): boolean {
    return this.auth.isAuthenticated();
  }

  get userName(): string {
    return this.auth.getUser()?.name ?? '';
  }

  get isAdmin(): boolean {
    return this.auth.getUser()?.role?.toUpperCase() === 'ADMIN';
  }

  get userPanelUrl(): string {
    return this.isAdmin ? '/admin' : '/panel';
  }

  @HostListener('window:scroll')
  onWindowScroll(): void {
    this.isScrolled = !this.isAuthPage && !this.isPanelPage && window.scrollY > 50;
  }

  toggleMenu(): void {
    if (this.isAuthPage || this.isPanelPage) {
      return;
    }

    this.menuOpen = !this.menuOpen;
  }

  // Servicios y Contacto son secciones de la portada: si ya estamos en ella, solo se desplaza.
  goToSection(id: string, event: Event): void {
    this.closeMenu();

    const section = document.getElementById(id);

    if (this.router.url.split('#')[0].split('?')[0] === '/' && section) {
      event.preventDefault();
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  closeMenu(): void {
    this.menuOpen = false;
  }

  logout(): void {
    this.auth.logout();
    this.closeMenu();

    void this.router.navigate(['/']);
  }
}
