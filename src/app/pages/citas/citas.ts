import { ChangeDetectorRef, Component, inject, OnInit } from '@angular/core';
import { DecimalPipe, SlicePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import {
  SalonService,
  SalonServiceApi,
  OccupiedSlot,
  BeardSupplement,
  AppointmentResponse,
} from '../../core/services/salon-service';

interface BeardSupplementOption {
  value: BeardSupplement;
  name: string;
  price: number;
  description: string;
}

@Component({
  selector: 'app-citas',
  imports: [RouterLink, DecimalPipe, SlicePipe],
  templateUrl: './citas.html',
  styleUrl: './citas.css',
})
export class Citas implements OnInit {
  private readonly salonServiceApi = inject(SalonServiceApi);
  private readonly cdr = inject(ChangeDetectorRef);

  services: SalonService[] = [];
  selectedServiceId: number | null = null;

  readonly beardSupplements: BeardSupplementOption[] = [
    {
      value: 'NONE',
      name: 'Sin complemento',
      price: 0,
      description: 'Solo el servicio principal.',
    },
    {
      value: 'BEARD_TOUCH_UP',
      name: 'Repaso barba',
      price: 2,
      description: 'Un repaso rápido para mantener la barba.',
    },
    {
      value: 'SHORT_FULL_BEARD',
      name: 'Repaso barba completa corta',
      price: 4,
      description: 'Arreglo de barba completa corta.',
    },
    {
      value: 'LONG_FULL_BEARD',
      name: 'Repaso barba completa larga',
      price: 6,
      description: 'Arreglo de barba completa larga.',
    },
  ];

  selectedBeardSupplement: BeardSupplement = 'NONE';

  bookingStep = 1;
  selectedDate = this.getLocalDateString(new Date());
  selectedTime: string | null = null;

  occupiedSlots: OccupiedSlot[] = [];
  availableTimes: string[] = [];
  loadingAvailability = false;
  availabilityError = '';

  loading = true;
  errorMessage = '';

  submittingAppointment = false;
  appointmentCreated: AppointmentResponse | null = null;
  bookingError = '';

  readonly openingHour = 9;
  readonly closingHour = 20;
  readonly slotIntervalMinutes = 45;

  ngOnInit(): void {
    this.loadServices();
  }

  loadServices(): void {
    this.loading = true;
    this.errorMessage = '';

    this.salonServiceApi.getServices().subscribe({
      next: (services) => {
        this.services = services;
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
      return;
    }

    if (this.bookingStep === 2 && this.selectedTime !== null) {
      this.bookingError = '';
      this.bookingStep = 3;
    }
  }

  goBack(): void {
    if (this.submittingAppointment || this.appointmentCreated) {
      return;
    }

    if (this.bookingStep > 1) {
      this.bookingStep--;
      this.bookingError = '';
    }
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

    this.salonServiceApi.getAvailability(this.selectedDate).subscribe({
      next: (slots) => {
        this.occupiedSlots = slots ?? [];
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
    this.availableTimes = [];

    const service = this.getSelectedService();

    if (!service || !this.selectedDate) {
      return;
    }

    const now = new Date();
    const today = this.getLocalDateString(now);
    const serviceDuration = service.durationMinutes;

    // Franjas de apertura: mañana y tarde.
    const openingPeriods = [
      { start: 9 * 60, end: 14 * 60 },
      { start: 16 * 60, end: 20 * 60 },
    ];

    for (const period of openingPeriods) {
      for (
        let minutes = period.start;
        minutes + serviceDuration <= period.end;
        minutes += this.slotIntervalMinutes
      ) {
        const hour = Math.floor(minutes / 60);
        const minute = minutes % 60;

        const time = `${String(hour).padStart(2, '0')}:` + `${String(minute).padStart(2, '0')}`;

        const start = new Date(`${this.selectedDate}T${time}:00`);
        const end = new Date(start.getTime() + serviceDuration * 60_000);

        // No mostrar horas que ya han pasado hoy.
        if (this.selectedDate === today && start <= now) {
          continue;
        }

        // Excluir horarios que se solapan con citas ocupadas.
        const overlaps = this.occupiedSlots.some((slot) => {
          const occupiedStart = new Date(slot.startTime);
          const occupiedEnd = new Date(slot.endTime);

          return start < occupiedEnd && end > occupiedStart;
        });

        if (!overlaps) {
          this.availableTimes.push(time);
        }
      }
    }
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
