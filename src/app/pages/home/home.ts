import { TranslatePipe } from '../../core/i18n/i18n';
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnInit,
  ViewChild,
  inject,
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { SalonServiceApi } from '../../core/services/salon-service';
import { PublicHours } from '../../core/services/public-hours';
import { PwaInstall } from '../../core/services/pwa-install';
import { ServiciosSection } from './servicios-section/servicios-section';
import { RevealDirective } from '../../shared/directives/reveal.directive';
import {
  SALON_INFO,
  salonFullAddress,
  salonMapsEmbedUrl,
  salonMapsUrl,
} from '../../core/config/salon-info';

interface CarouselCut {
  image: string;
  number: string;
  title?: string | null;
}

@Component({
  selector: 'app-home',
  imports: [TranslatePipe, RouterLink, ServiciosSection, RevealDirective],
  templateUrl: './home.html',
  styleUrl: './home.css',
})
export class Home implements OnInit, AfterViewInit {
  private readonly salonServiceApi = inject(SalonServiceApi);
  private readonly cdr = inject(ChangeDetectorRef);

  // HERO
  // Horario real del servidor (lo edita el admin); hasta que llega, el de salon-info
  readonly hours = inject(PublicHours);

  scrollToSection(id: string, event: Event): void {
    const section = document.getElementById(id);

    if (section) {
      event.preventDefault();
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  // CONTACTO
  readonly salon = SALON_INFO;
  readonly address = salonFullAddress();
  readonly mapsUrl = salonMapsUrl();
  readonly directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    salonFullAddress(),
  )}`;
  // URL construida a partir de la configuración propia, no de datos del usuario.
  showMap = false;
  readonly mapsEmbedUrl = inject(DomSanitizer).bypassSecurityTrustResourceUrl(salonMapsEmbedUrl());

  // App instalable (PWA): botón o instrucciones según el dispositivo
  readonly pwa = inject(PwaInstall);

  @ViewChild('cutsCarousel')
  cutsCarousel!: ElementRef<HTMLDivElement>;

  // Imágenes por defecto mientras no haya fotos subidas desde el panel de administración.
  cuts: CarouselCut[] = [
    {
      image: '/images/cut-01.webp',
      number: '01',
    },
    {
      image: '/images/cut-02.webp',
      number: '02',
    },
    {
      image: '/images/cut-03.webp',
      number: '03',
    },
    {
      image: '/images/cut-04.webp',
      number: '04',
    },
    {
      image: '/images/cut-05.webp',
      number: '05',
    },
  ];

  carouselCuts: CarouselCut[] = [...this.cuts, ...this.cuts, ...this.cuts];

  currentSlide = 0;

  private currentIndex = this.cuts.length;

  private isNormalizing = false;

  private normalizeTimeout?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    // La galería gestionada desde el panel sustituye a las imágenes por defecto.
    this.salonServiceApi.getGallery().subscribe({
      next: (images) => {
        if (!images?.length) {
          return;
        }

        this.cuts = images.map((image, index) => ({
          image: this.salonServiceApi.galleryImageUrl(image),
          number: String(index + 1).padStart(2, '0'),
          title: image.title,
        }));
        this.carouselCuts = [...this.cuts, ...this.cuts, ...this.cuts];
        this.currentIndex = this.cuts.length;
        this.currentSlide = 0;
        this.cdr.detectChanges();
        this.scrollToIndex(this.currentIndex, false);
      },
      // Si la API no responde se mantienen las imágenes por defecto.
      error: () => undefined,
    });
  }

  ngAfterViewInit(): void {
    setTimeout(() => {
      this.scrollToIndex(this.currentIndex, false);
    });
  }

  scrollCarousel(direction: 'left' | 'right'): void {
    if (this.isNormalizing) {
      return;
    }

    const nextIndex = direction === 'right' ? this.currentIndex + 1 : this.currentIndex - 1;

    this.currentIndex = nextIndex;

    this.currentSlide = this.getRealSlideIndex(nextIndex);

    this.scrollToIndex(nextIndex, true);

    this.scheduleNormalization();
  }

  onCarouselScroll(): void {
    if (this.isNormalizing) {
      return;
    }

    const carousel = this.cutsCarousel.nativeElement;

    const slides = carousel.querySelectorAll('.cut-slide');

    if (!slides.length) {
      return;
    }

    const carouselCenter = carousel.scrollLeft + carousel.clientWidth / 2;

    let closestIndex = 0;
    let smallestDistance = Infinity;

    slides.forEach((slide, index) => {
      const element = slide as HTMLElement;

      const slideCenter = element.offsetLeft + element.offsetWidth / 2;

      const distance = Math.abs(slideCenter - carouselCenter);

      if (distance < smallestDistance) {
        smallestDistance = distance;
        closestIndex = index;
      }
    });

    this.currentIndex = closestIndex;

    this.currentSlide = this.getRealSlideIndex(closestIndex);

    this.scheduleNormalization();
  }

  private scrollToIndex(index: number, smooth: boolean): void {
    const carousel = this.cutsCarousel.nativeElement;

    const slides = carousel.querySelectorAll('.cut-slide');

    const selectedSlide = slides[index] as HTMLElement;

    if (!selectedSlide) {
      return;
    }

    const scrollPosition =
      selectedSlide.offsetLeft - (carousel.clientWidth - selectedSlide.offsetWidth) / 2;

    if (typeof carousel.scrollTo === "function") carousel.scrollTo({
      left: scrollPosition,
      behavior: smooth ? 'smooth' : 'auto',
    });
  }

  private getRealSlideIndex(index: number): number {
    const total = this.cuts.length;

    return (((index - total) % total) + total) % total;
  }

  private scheduleNormalization(): void {
    if (this.normalizeTimeout) {
      clearTimeout(this.normalizeTimeout);
    }

    this.normalizeTimeout = setTimeout(() => {
      this.normalizeInfinitePosition();
    }, 550);
  }

  private normalizeInfinitePosition(): void {
    const total = this.cuts.length;

    if (this.currentIndex >= total * 2 || this.currentIndex < total) {
      const realIndex = this.getRealSlideIndex(this.currentIndex);

      this.isNormalizing = true;

      this.currentIndex = total + realIndex;

      this.currentSlide = realIndex;

      this.scrollToIndex(this.currentIndex, false);

      setTimeout(() => {
        this.isNormalizing = false;
      });
    }
  }
}

