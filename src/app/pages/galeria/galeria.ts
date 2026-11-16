import { TranslatePipe } from '../../core/i18n/i18n';
import { ChangeDetectorRef, Component, HostListener, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SalonServiceApi } from '../../core/services/salon-service';
import { refreshView } from '../../core/utils/refresh-view';
import { RevealDirective } from '../../shared/directives/reveal.directive';

interface GalleryPhoto {
  src: string;
  title: string | null;
}

// Mismas fotos por defecto que el carrusel de la portada, mientras no se suban fotos desde el panel.
const DEFAULT_PHOTOS: GalleryPhoto[] = [1, 2, 3, 4, 5].map((n) => ({
  src: `/images/cut-0${n}.webp`,
  title: null,
}));

@Component({
  selector: 'app-galeria',
  imports: [TranslatePipe, RouterLink, RevealDirective],
  templateUrl: './galeria.html',
  styleUrl: './galeria.css',
})
export class Galeria implements OnInit {
  private readonly salonServiceApi = inject(SalonServiceApi);
  private readonly cdr = inject(ChangeDetectorRef);

  images: GalleryPhoto[] = [];
  loading = true;
  selectedIndex: number | null = null;

  ngOnInit(): void {
    this.salonServiceApi
      .getGallery()
      .pipe(refreshView(this.cdr))
      .subscribe({
        next: (images) => {
          this.images = images?.length
            ? images.map((image) => ({
                src: this.salonServiceApi.galleryImageUrl(image),
                title: image.title,
              }))
            : DEFAULT_PHOTOS;
          this.loading = false;
        },
        // Si la API no responde se muestran las fotos por defecto en lugar de una página vacía.
        error: () => {
          this.images = DEFAULT_PHOTOS;
          this.loading = false;
        },
      });
  }

  number(index: number): string {
    return String(index + 1).padStart(2, '0');
  }

  open(index: number): void {
    this.selectedIndex = index;
    document.body.style.overflow = 'hidden';
  }

  close(): void {
    this.selectedIndex = null;
    document.body.style.overflow = '';
  }

  move(step: number, event?: Event): void {
    event?.stopPropagation();

    if (this.selectedIndex === null || this.images.length === 0) {
      return;
    }

    this.selectedIndex = (this.selectedIndex + step + this.images.length) % this.images.length;
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (this.selectedIndex === null) return;

    if (event.key === 'Escape') this.close();
    if (event.key === 'ArrowRight') this.move(1);
    if (event.key === 'ArrowLeft') this.move(-1);
  }
}
