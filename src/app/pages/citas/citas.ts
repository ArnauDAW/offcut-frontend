import { TranslatePipe } from '../../core/i18n/i18n';
import { ChangeDetectorRef, Component, inject, OnInit } from '@angular/core';
import { DecimalPipe, SlicePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import {
  SalonService,
  SalonServiceApi,
  OccupiedSlot,
  BeardSupplement,
  AppointmentResponse,
  BEARD_SUPPLEMENT_OPTIONS,
  BeardSupplementOption,
  DaySchedule,
  freeStartTimes,
} from '../../core/services/salon-service';

@Component({
  selector: 'app-citas',
  imports: [TranslatePipe, RouterLink, DecimalPipe, SlicePipe],
  templateUrl: './citas.html',
  styleUrl: './citas.css',
})
export class Citas implements OnInit {
  private readonly salonServiceApi = inject(SalonServiceApi);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly route = inject(ActivatedRoute);

  services: SalonService[] = [];
  selectedServiceId: number | null = null;

  readonly beardSupplements = BEARD_SUPPLEMENT_OPTIONS;

  selectedBeardSupplement: BeardSupplement = 'NONE';

  bookingStep = 1;
  selectedDate = this.getLocalDateString(new Date());
  selectedTime: string | null = null;

  occupiedSlots: OccupiedSlot[] = [];
  availableTimes: string[] = [];
  loadingAvailability = false;
  availabilityError = '';
  daySchedule: DaySchedule | null = null;

  joiningWaitlist = false;
  waitlistJoined = false;
  waitlistError = '';

  loading = true;
  errorMessage = '';

  submittingAppointment = false;
  appointmentCreated: AppointmentResponse | null = null;
  bookingError = '';


  ngOnInit(): void {
    this.loadServices();
  }

  loadServices(): void {
    this.loading = true;
    this.errorMessage = '';

    this.salonServiceApi.getServices().subscribe({
      next: (services) => {
        this.services = services ?? [];

        // Recuperar el servicio solicitado desde el panel del cliente.
        const serviceParam = this.route.snapshot.queryParamMap.get('servicio');

        if (serviceParam && /^\d+$/.test(serviceParam)) {
          const requestedServiceId = Number(serviceParam);

          const requestedService = this.services.find(
            (service) => service.id === requestedServiceId,
          );

          if (requestedService) {
            this.selectedServiceId = requestedService.id;
          }
        }

        this.loading = false;
        this.cdr.detectChanges();
      },
      error: (error) => {
        console.error('[OFFCUT] Error cargando servicios:', error);
        this.errorMessage = 'No se han podido cargar los servicios. Inténtalo de nuevo más tarde.';
        this.loading = false;
        this.cdr.detectChanges();
      },
    });
  }

  selectService(serviceId: number): void {
    if (this.selectedServiceId === serviceId) {
      return;
    }

    this.selectedServiceId = serviceId;
    this.selectedTime = null;
    this.bookingError = '';

    if (this.bookingStep >= 2) {
      this.loadAvailability();
    }
  }

  selectBeardSupplement(value: BeardSupplement): void {
    const optionExists = this.beardSupplements.some((supplement) => supplement.value === value);

    if (optionExists) {
      this.selectedBeardSupplement = value;
    }
  }

  getSelectedBeardSupplement(): BeardSupplementOption {
    return (
      this.beardSupplements.find(
        (supplement) => supplement.value === this.selectedBeardSupplement,
      ) ?? this.beardSupplements[0]
    );
  }

  getSelectedService(): SalonService | undefined {
    return this.services.find((service) => service.id === this.selectedServiceId);
  }

  getSelectedServiceName(): string {
    return this.getSelectedService()?.name ?? '';
  }

  getTotalPrice(): number {
    const servicePrice = Number(this.getSelectedService()?.price ?? 0);
    return servicePrice + this.getSelectedBeardSupplement().price;
  }

  continueBooking(): void {
    if (this.selectedServiceId === null) {
      return;
    }

    if (this.bookingStep === 1) {
      this.bookingStep = 2;
      this.selectedTime = null;
      this.bookingError = '';
      this.loadAvailability();
      this.scrollToTop();
      return;
    }

    if (this.bookingStep === 2 && this.selectedTime !== null) {
      this.bookingError = '';
      this.bookingStep = 3;
      this.scrollToTop();
    }
  }

  goBack(): void {
    if (this.submittingAppointment || this.appointmentCreated) {
      return;
    }

    if (this.bookingStep > 1) {
      this.bookingStep--;
      this.bookingError = '';
      this.scrollToTop();
    }
  }

  /**
   * Al cambiar de paso, el botón «Continuar» está abajo del todo: sin esto el
   * cliente se quedaría viendo el final de la página del paso siguiente.
   */
  private scrollToTop(): void {
    // Tras pintar el paso nuevo, para que la altura de la página ya sea la final
    setTimeout(() => {
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }

  onDateChange(date: string): void {
    if (!date) {
      return;
    }

    this.selectedDate = date;
    this.selectedTime = null;
    this.bookingError = '';
    this.loadAvailability();
  }

  loadAvailability(): void {
    this.loadingAvailability = true;
    this.availabilityError = '';
    this.availableTimes = [];
    this.occupiedSlots = [];
    this.selectedTime = null;
    this.waitlistJoined = false;
    this.waitlistError = '';

    // Horario del día (turnos, cierres) y horas ocupadas, a la vez
    forkJoin({
      slots: this.salonServiceApi.getAvailability(this.selectedDate),
      schedule: this.salonServiceApi.getDaySchedule(this.selectedDate),
    }).subscribe({
      next: ({ slots, schedule }) => {
        this.occupiedSlots = slots ?? [];
        this.daySchedule = schedule;
        this.generateAvailableTimes();
        this.loadingAvailability = false;
        this.cdr.detectChanges();
      },
      error: (error) => {
        console.error('[OFFCUT] Error consultando disponibilidad:', error);
        this.availabilityError = 'No se han podido consultar los horarios. Inténtalo de nuevo.';
        this.loadingAvailability = false;
        this.cdr.detectChanges();
      },
    });
  }

  selectTime(time: string): void {
    this.selectedTime = time;
    this.bookingError = '';
  }

  confirmAppointment(): void {
    if (
      this.submittingAppointment ||
      this.appointmentCreated ||
      this.selectedServiceId === null ||
      this.selectedTime === null
    ) {
      return;
    }

    const startTime = `${this.selectedDate}T${this.selectedTime}:00`;

    this.submittingAppointment = true;
    this.bookingError = '';

    this.salonServiceApi
      .createAppointment({
        serviceId: this.selectedServiceId,
        startTime,
        beardSupplement: this.selectedBeardSupplement,
      })
      .subscribe({
        next: (appointment) => {
          this.appointmentCreated = appointment;
          this.scrollToTop();
          this.submittingAppointment = false;
          this.cdr.detectChanges();
        },
        error: (error: HttpErrorResponse) => {
          console.error('[OFFCUT] Error creando la cita:', error);

          if (error.status === 409) {
            this.bookingError = 'Este horario acaba de ocuparse. Elige otra hora.';
            this.loadAvailability();
          } else if (error.status === 401 || error.status === 403) {
            this.bookingError =
              'Debes iniciar sesión con una cuenta de cliente activa y verificada para reservar.';
          } else {
            this.bookingError =
              error.error?.message ||
              'No se ha podido crear la reserva. Comprueba los datos e inténtalo de nuevo.';
          }

          this.submittingAppointment = false;
          this.cdr.detectChanges();
        },
      });
  }

  private generateAvailableTimes(): void {
    const service = this.getSelectedService();
    this.availableTimes =
      service && this.selectedDate
        ? freeStartTimes(this.selectedDate, this.daySchedule, service.durationMinutes, this.occupiedSlots)
        : [];
  }

  // LISTA DE ESPERA: el día está lleno y el cliente quiere que le avisen
  joinWaitlist(): void {
    if (this.joiningWaitlist) return;
    this.joiningWaitlist = true;
    this.waitlistError = '';

    this.salonServiceApi.joinWaitlist(this.selectedDate).subscribe({
      next: () => {
        this.joiningWaitlist = false;
        this.waitlistJoined = true;
        this.cdr.detectChanges();
      },
      error: (error: HttpErrorResponse) => {
        this.joiningWaitlist = false;
        this.waitlistError =
          error.status === 401
            ? 'Inicia sesión para apuntarte a la lista de espera.'
            : (error.error?.message ?? 'No se ha podido apuntarte. Inténtalo de nuevo.');
        this.cdr.detectChanges();
      },
    });
  }

  private getLocalDateString(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
  }

  get minimumDate(): string {
    return this.getLocalDateString(new Date());
  }

  get maximumDate(): string {
    const date = new Date();
    date.setDate(date.getDate() + 60);
    return this.getLocalDateString(date);
  }
}
