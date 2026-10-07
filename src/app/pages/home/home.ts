import { AfterViewInit, Component, ElementRef, ViewChild } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-home',
  imports: [RouterLink],
  templateUrl: './home.html',
  styleUrl: './home.css',
})
export class Home implements AfterViewInit {
  @ViewChild('cutsCarousel')
  cutsCarousel!: ElementRef<HTMLDivElement>;

  readonly cuts = [
    {
      image: '/images/cut-01.jpg',
      number: '01',
    },
    {
      image: '/images/cut-02.jpg',
      number: '02',
    },
    {
      image: '/images/cut-03.jpg',
      number: '03',
    },
    {
      image: '/images/cut-04.jpg',
      number: '04',
    },
    {
      image: '/images/cut-05.jpg',
      number: '05',
    },
  ];

  readonly carouselCuts = [...this.cuts, ...this.cuts, ...this.cuts];

  currentSlide = 0;

  private readonly originalStart = this.cuts.length;

  private currentIndex = this.originalStart;

  private isNormalizing = false;

  private normalizeTimeout?: ReturnType<typeof setTimeout>;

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

    carousel.scrollTo({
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
