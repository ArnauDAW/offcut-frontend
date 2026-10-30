import { Component, HostListener, inject } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { SALON_INFO, salonFullAddress } from '../../../core/config/salon-info';

@Component({
  selector: 'app-footer',
  imports: [RouterLink, NgTemplateOutlet],
  templateUrl: './footer.html',
  styleUrl: './footer.css',
})
export class Footer {
  private readonly router = inject(Router);

  readonly salon = SALON_INFO;
  readonly address = salonFullAddress();
  readonly year = new Date().getFullYear();

  showBackToTop = false;

  // Los paneles de cliente y administración tienen su propio diseño a pantalla completa.
  get hidden(): boolean {
    const path = this.router.url.split(/[?#]/)[0];
    return ['/panel', '/admin'].some((base) => path === base || path.startsWith(base + '/'));
  }

  @HostListener('window:scroll')
  onWindowScroll(): void {
    this.showBackToTop = window.scrollY > 600;
  }

  backToTop(): void {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Servicios y Contacto son secciones de la portada: si ya estamos en ella, solo se desplaza.
  goToSection(id: string, event: Event): void {
    const section = document.getElementById(id);

    if (this.router.url.split(/[?#]/)[0] === '/' && section) {
      event.preventDefault();
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
}
