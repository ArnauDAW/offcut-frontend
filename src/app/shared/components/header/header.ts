import { ChangeDetectorRef, Component, HostListener, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs';
import { Auth } from '../../../core/services/auth';
import { SALON_INFO } from '../../../core/config/salon-info';
import { I18n, LANGS, TranslatePipe } from '../../../core/i18n/i18n';

type NavItem = 'inicio' | 'galeria' | 'servicios' | 'contacto';

// Secciones de la portada (en orden) y la opción del menú que activan.
const HOME_SECTIONS: [string, NavItem][] = [
  ['ultimos-cortes', 'galeria'],
  ['servicios', 'servicios'],
  ['contacto', 'contacto'],
];

@Component({
  selector: 'app-header',
  imports: [RouterLink, RouterLinkActive, TranslatePipe],
  templateUrl: './header.html',
  styleUrl: './header.css',
})
export class Header {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly cdr = inject(ChangeDetectorRef);
  protected readonly i18n = inject(I18n);
  protected readonly langs = LANGS;

  isScrolled = false;
  menuOpen = false;
  private homeSection: NavItem = 'inicio';

  readonly shopEnabled = SALON_INFO.shopEnabled;

  constructor() {
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe(() => {
      this.isScrolled = false;
      this.homeSection = 'inicio';
      this.closeMenu();
      // Sin zone.js la cabecera no se repinta sola al cambiar de página.
      this.cdr.markForCheck();

      // Al llegar a la portada con un ancla (/#servicios), marcar la sección tras el desplazamiento.
      setTimeout(() => {
        this.onWindowScroll();
        this.cdr.markForCheck();
      }, 400);
    });
  }

  get isAuthPage(): boolean {
    return ['/login', '/registro', '/activar-cuenta'].includes(this.router.url.split('?')[0]);
  }

  // En los paneles de cliente y administración la cabecera se queda fija en su estado
  // inicial y sin menú de navegación: solo se ofrece volver al inicio.
  get isPanelPage(): boolean {
    const path = this.router.url.split(/[?#]/)[0];
    return ['/panel', '/admin'].some((base) => path === base || path.startsWith(base + '/'));
  }

  // En la portada, antes de hacer scroll, la cabecera es transparente sobre la foto.
  get overHero(): boolean {
    return !this.isScrolled && this.router.url.split(/[?#]/)[0] === '/';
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

  /**
   * Opción del menú marcada como activa. En la portada depende de la sección
   * que se está viendo; en el resto de páginas, de la ruta.
   */
  get activeNav(): NavItem | null {
    const path = this.router.url.split(/[?#]/)[0];

    if (path === '/') return this.homeSection;
    if (path === '/galeria') return 'galeria';

    return null;
  }

  @HostListener('window:scroll')
  onWindowScroll(): void {
    this.isScrolled = !this.isAuthPage && !this.isPanelPage && window.scrollY > 50;
    this.updateHomeSection();
  }

  private updateHomeSection(): void {
    if (this.router.url.split(/[?#]/)[0] !== '/') return;

    // Una sección cuenta como "actual" cuando su parte superior ha pasado el 40 % de la pantalla.
    const line = window.innerHeight * 0.4;
    const atBottom = window.innerHeight + window.scrollY >= document.body.scrollHeight - 4;
    let current: NavItem = 'inicio';

    for (const [id, item] of HOME_SECTIONS) {
      const section = document.getElementById(id);
      if (section && section.getBoundingClientRect().top <= line) current = item;
    }

    this.homeSection = atBottom && document.getElementById('contacto') ? 'contacto' : current;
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

    if (this.router.url.split(/[?#]/)[0] !== '/') return;

    if (id === 'inicio') {
      event.preventDefault();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const section = document.getElementById(id);

    if (section) {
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
