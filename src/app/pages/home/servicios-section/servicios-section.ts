import { TranslatePipe } from '../../../core/i18n/i18n';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  BEARD_SUPPLEMENT_OPTIONS,
  SalonService,
  SalonServiceApi,
} from '../../../core/services/salon-service';
import { SALON_INFO } from '../../../core/config/salon-info';
import { refreshView } from '../../../core/utils/refresh-view';
import { RevealDirective } from '../../../shared/directives/reveal.directive';

@Component({
  selector: 'app-servicios-section',
  imports: [TranslatePipe, RouterLink, RevealDirective],
  templateUrl: './servicios-section.html',
  styleUrl: './servicios-section.css',
})
export class ServiciosSection implements OnInit {
  private readonly api = inject(SalonServiceApi);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly supplements = BEARD_SUPPLEMENT_OPTIONS.filter((item) => item.value !== 'NONE');
  readonly hours = SALON_INFO.hours;

  services: SalonService[] = [];
  loading = true;
  errorMessage = '';

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading = true;
    this.errorMessage = '';

    this.api
      .getServices()
      .pipe(refreshView(this.cdr))
      .subscribe({
        next: (services) => {
          this.services = [...(services ?? [])].sort((a, b) => a.price - b.price);
          this.loading = false;
        },
        error: () => {
          this.errorMessage =
            'No se han podido cargar los servicios. Inténtalo de nuevo en unos segundos.';
          this.loading = false;
        },
      });
  }

  formatPrice(price: number): string {
    return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(
      Number(price) || 0,
    );
  }

  number(index: number): string {
    return String(index + 1).padStart(2, '0');
  }
}
