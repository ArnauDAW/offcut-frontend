import { Component, ElementRef, ViewChild } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-home',
  imports: [RouterLink],
  templateUrl: './home.html',
  styleUrl: './home.css',
})
export class Home {
  @ViewChild('cutsCarousel')
  cutsCarousel!: ElementRef<HTMLDivElement>;

  scrollCarousel(direction: 'left' | 'right'): void {
    const carousel = this.cutsCarousel.nativeElement;

    const scrollAmount = carousel.clientWidth * 0.7;

    carousel.scrollBy({
      left: direction === 'right' ? scrollAmount : -scrollAmount,
      behavior: 'smooth',
    });
  }
}
