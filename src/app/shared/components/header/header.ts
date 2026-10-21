import { Component, HostListener, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs';
import { Auth } from '../../../core/services/auth';

@Component({
  selector: 'app-header',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './header.html',
  styleUrl: './header.css',
})
export class Header {
  private auth = inject(Auth);
  private router = inject(Router);

  isScrolled = false;
  menuOpen = false;

  constructor() {
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe(() => {
      this.isScrolled = false;
      this.closeMenu();
    });
  }

  get isAuthPage(): boolean {
    return ['/login', '/registro'].includes(this.router.url.split('?')[0]);
  }

  get headerScrolled(): boolean {
    return this.isScrolled && !this.isAuthPage;
  }

  get isLoggedIn(): boolean {
    return this.auth.isAuthenticated();
  }

  get userName(): string {
    return this.auth.getUser()?.name ?? '';
  }

  @HostListener('window:scroll')
  onWindowScroll(): void {
    this.isScrolled = !this.isAuthPage && window.scrollY > 50;
  }

  toggleMenu(): void {
    if (this.isAuthPage) {
      return;
    }

    this.menuOpen = !this.menuOpen;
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
