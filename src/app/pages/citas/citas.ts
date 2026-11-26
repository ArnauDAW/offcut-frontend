import {
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  ViewEncapsulation,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { LocalizedDatePipe, TranslatePipe } from '../../core/i18n/i18n';
import {
  AppointmentResponse,
  BEARD_SUPPLEMENT_OPTIONS,
  BeardSupplement,
  DayHours,
  DaySchedule,
  OccupiedSlot,
  PenaltyStatus,
  SalonService,
  SalonServiceApi,
  freeStartTimes,
} from '../../core/services/salon-service';
import { Icon } from '../../shared/panel/icon';

/** Días vista que se pueden reservar. */
const DAYS_AHEAD = 60;

/**
 * Reserva en una sola pantalla: servicio, barba, día y hora, con el resumen siempre
 * a la vista. Al entrar ya está elegido el primer día con hueco.
 */
@Component({
  selector: 'app-citas',
  imports: [TranslatePipe, LocalizedDatePipe, RouterLink, DecimalPipe, Icon],
  templateUrl: './citas.html',
  styleUrls: ['../../shared/panel/panel-ui.css', './citas.css'],
  // Todo cuelga de .pui / .booking: ver shared/panel/panel-ui.css
  encapsulation: ViewEncapsulation.None,
})
export class Citas implements OnInit {
  private readonly api = inject(SalonServiceApi);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  private readonly strip = viewChild<ElementRef<HTMLElement>>('strip');

  // SERVICIO Y BARBA
  readonly services = signal<SalonService[]>([]);
  readonly loading = signal(true);
  readonly errorMessage = signal('');
  readonly serviceId = signal<number | null>(null);
  readonly supplements = BEARD_SUPPLEMENT_OPTIONS;
  readonly supplementValue = signal<BeardSupplement>('NONE');

  readonly service = computed(() => this.services().find((item) => item.id === this.serviceId()) ?? null);
  readonly supplement = computed(
    () => this.supplements.find((item) => item.value === this.supplementValue()) ?? this.supplements[0],
  );
  /** Cliente con dos faltas sin avisar: paga por adelantado, con recargo. */
  readonly penalty = signal<PenaltyStatus | null>(null);
  readonly penaltyFee = computed(() => (this.penalty()?.penalized ? Number(this.penalty()!.fee) : 0));
  readonly prepay = computed(() => !!this.penalty()?.penalized);
  readonly total = computed(() => Number(this.service()?.price ?? 0) + this.supplement().price + this.penaltyFee());
  /** Al volver de la página de pago */
  readonly paymentNotice = signal('');
  readonly checkingPayment = signal(false);

  // DÍA
  readonly days = nextDays(DAYS_AHEAD);
  /** Los mismos días por meses: el nombre de cada mes se ve mientras se recorre. */
  readonly months = [...new Set(this.days.map((key) => key.slice(0, 7)))].map((month) => ({
    month,
    days: this.days.filter((key) => key.startsWith(month)),
  }));
  readonly today = this.days[0];
  readonly date = signal(this.today);
  private readonly week = signal<DayHours[]>([]);
  private weekReady = false;
  private started = false;

  // HORA
  readonly schedule = signal<DaySchedule | null>(null);
  private readonly occupied = signal<OccupiedSlot[]>([]);
  readonly loadingTimes = signal(true);
  readonly timesError = signal('');
  private readonly chosenTime = signal<string | null>(null);

  readonly times = computed(() => {
    const service = this.service();
    return service
      ? freeStartTimes(this.date(), this.schedule(), service.durationMinutes, this.occupied())
      : [];
  });

  /** Las horas libres, por turnos. */
  readonly shifts = computed(() => {
    const times = this.times();
    return [
      { label: 'Por la mañana', times: times.filter((time) => time < '14:00') },
      { label: 'Por la tarde', times: times.filter((time) => time >= '14:00') },
    ].filter((shift) => shift.times.length > 0);
  });

  /** La hora elegida, si sigue libre (puede dejar de estarlo al cambiar de servicio). */
  readonly time = computed(() => {
    const time = this.chosenTime();
    return time !== null && this.times().includes(time) ? time : null;
  });

  readonly canBook = computed(
    () =>
      this.service() !== null &&
      this.time() !== null &&
      !this.loadingTimes() &&
      !this.booking() &&
      !(this.prepay() && !this.penalty()?.onlinePayments),
  );

  // RESERVA, FIDELIDAD Y LISTA DE ESPERA
  readonly booking = signal(false);
  readonly bookingError = signal('');
  readonly created = signal<AppointmentResponse | null>(null);
  readonly rewardPercent = signal(0);
  readonly waitlistState = signal<'idle' | 'joining' | 'joined'>('idle');
  readonly waitlistError = signal('');

  ngOnInit(): void {
    this.loadServices();
    this.handlePaymentReturn();

    this.api
      .getMyPenalty()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (status) => this.penalty.set(status), error: () => undefined });

    this.api
      .getWeekSchedule()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (week) => {
          this.week.set(week ?? []);
          this.weekReady = true;
          this.start();
        },
        // Sin el horario semanal se empieza por hoy; cada día dirá si está cerrado
        error: () => {
          this.weekReady = true;
          this.start();
        },
      });

    this.api
      .getMyLoyalty()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (loyalty) => this.rewardPercent.set(loyalty.enabled && loyalty.rewardReady ? loyalty.discountPercent : 0),
        error: () => undefined,
      });
  }

  loadServices(): void {
    this.loading.set(true);
    this.errorMessage.set('');

    this.api
      .getServices()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (services) => {
          this.services.set(services ?? []);
          // El que pide el panel del cliente («Reservar de nuevo») o, si no, el primero
          const requested = Number(this.route.snapshot.queryParamMap.get('servicio'));
          const initial = this.services().find((item) => item.id === requested) ?? this.services()[0];
          this.serviceId.set(initial?.id ?? null);
          this.loading.set(false);
          this.start();
        },
        error: () => {
          this.errorMessage.set('No se han podido cargar los servicios. Inténtalo de nuevo más tarde.');
          this.loading.set(false);
        },
      });
  }

  /** Día de la semana en que la barbería no abre (festivos y vacaciones se ven al elegir el día). */
  isClosedWeekday(key: string): boolean {
    const dayOfWeek = new Date(key + 'T12:00:00').getDay() || 7;
    const hours = this.week().find((item) => item.dayOfWeek === dayOfWeek);
    return !!hours && !hours.morningStart && !hours.afternoonStart;
  }

  selectService(id: number): void {
    this.serviceId.set(id);
    this.bookingError.set('');
  }

  selectDate(key: string): void {
    this.bookingError.set('');
    this.chosenTime.set(null);
    this.loadTimes(key);
  }

  selectTime(time: string): void {
    this.chosenTime.set(time);
    this.bookingError.set('');
  }

  scrollDays(direction: number): void {
    const strip = this.strip()?.nativeElement;
    strip?.scrollBy({ left: direction * strip.clientWidth * 0.8, behavior: 'smooth' });
  }

  reloadTimes(): void {
    this.loadTimes(this.date());
  }

  /** Con los servicios y el horario semanal ya cargados, busca el primer hueco (una vez). */
  private start(): void {
    if (this.started || !this.weekReady || !this.service()) return;
    this.started = true;
    this.loadFirstFreeDay();
  }

  /** Busca el primer día con hueco en la próxima quincena. */
  private loadFirstFreeDay(): void {
    const candidates = this.days.filter((key) => !this.isClosedWeekday(key)).slice(0, 12);
    const tryDay = (index: number) =>
      this.loadTimes(candidates[index], () => {
        if (this.times().length > 0) {
          this.revealDate();
        } else if (index + 1 < candidates.length) {
          tryDay(index + 1);
        } else {
          this.loadTimes(candidates[0]);
        }
      });
    if (candidates.length > 0) tryDay(0);
  }

  private loadTimes(key: string, done?: () => void): void {
    this.date.set(key);
    this.loadingTimes.set(true);
    this.timesError.set('');
    this.schedule.set(null);
    this.occupied.set([]);
    this.waitlistState.set('idle');
    this.waitlistError.set('');

    // Horario del día (turnos, cierres) y horas ocupadas, a la vez
    forkJoin({
      slots: this.api.getAvailability(key),
      schedule: this.api.getDaySchedule(key),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ slots, schedule }) => {
          if (key !== this.date()) return; // Ya se ha elegido otro día
          this.occupied.set(slots ?? []);
          this.schedule.set(schedule);
          this.loadingTimes.set(false);
          done?.();
        },
        error: () => {
          if (key !== this.date()) return;
          this.timesError.set('No se han podido consultar los horarios. Inténtalo de nuevo.');
          this.loadingTimes.set(false);
        },
      });
  }

  /** Deja el día elegido a la vista en la tira. */
  private revealDate(): void {
    setTimeout(() => {
      const strip = this.strip()?.nativeElement;
      const day = strip?.querySelector<HTMLElement>('.active');
      if (!strip || !day) return;
      const padding = parseFloat(getComputedStyle(strip).paddingLeft);
      strip.scrollLeft = Math.max(0, day.offsetLeft - strip.offsetLeft - padding);
    });
  }

  confirm(): void {
    const serviceId = this.serviceId();
    const time = this.time();
    if (!this.canBook() || serviceId === null || time === null) return;

    this.booking.set(true);
    this.bookingError.set('');

    this.api
      .createAppointment({
        serviceId,
        startTime: `${this.date()}T${time}:00`,
        beardSupplement: this.supplementValue(),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (appointment) => {
          // Penalizado: se paga en Stripe y se vuelve aquí (handlePaymentReturn)
          if (appointment.status === 'PENDING' && appointment.checkoutUrl) {
            window.location.href = appointment.checkoutUrl;
            return;
          }
          this.created.set(appointment);
          this.booking.set(false);
          setTimeout(() => window.scrollTo({ top: 0 }));
        },
        error: (error: HttpErrorResponse) => {
          this.booking.set(false);
          if (error.status === 409 && this.prepay() && error.error?.message) {
            this.bookingError.set(error.error.message);
          } else if (error.status === 409) {
            this.bookingError.set('Este horario acaba de ocuparse. Elige otra hora.');
            this.reloadTimes();
          } else if (error.status === 401 || error.status === 403) {
            this.bookingError.set(
              'Debes iniciar sesión con una cuenta de cliente activa y verificada para reservar.',
            );
          } else {
            this.bookingError.set(
              error.error?.message ||
                'No se ha podido crear la reserva. Comprueba los datos e inténtalo de nuevo.',
            );
          }
        },
      });
  }

  /**
   * Vuelta desde la página de pago de Stripe (?pago=ok|cancelado&cita=ID).
   * Si pagó, se espera a que llegue la confirmación; si no, se libera el hueco.
   */
  private handlePaymentReturn(): void {
    const params = this.route.snapshot.queryParamMap;
    const result = params.get('pago');
    const id = Number(params.get('cita'));
    if (!result || !id) return;
    // Que al recargar no se repita
    history.replaceState(history.state, '', '/citas');

    if (result === 'cancelado') {
      this.api
        .abandonPayment(id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (appointment) =>
            appointment.status === 'CONFIRMED'
              ? this.created.set(appointment)
              : this.paymentNotice.set('No has completado el pago, así que no se ha reservado nada. Puedes elegir otra hora.'),
          error: () => this.paymentNotice.set('No has completado el pago, así que no se ha reservado nada.'),
        });
      return;
    }

    this.checkingPayment.set(true);
    let tries = 0;
    const check = () => {
      this.api
        .getPaymentStatus(id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (appointment) => {
            if (appointment.status === 'CONFIRMED') {
              this.checkingPayment.set(false);
              this.created.set(appointment);
            } else if (appointment.status === 'PENDING' && ++tries < 15) {
              setTimeout(check, 2000);
            } else {
              this.checkingPayment.set(false);
              this.paymentNotice.set(
                appointment.status === 'PENDING'
                  ? 'Aún no nos ha llegado la confirmación del pago. Mira tus citas en unos minutos.'
                  : 'El pago no se ha completado y la hora ha quedado libre. Elige otra.',
              );
            }
          },
          error: () => {
            this.checkingPayment.set(false);
            this.paymentNotice.set('No hemos podido comprobar el pago. Mira tus citas en unos minutos.');
          },
        });
    };
    check();
  }

  // LISTA DE ESPERA: el día está lleno y el cliente quiere que le avisen
  joinWaitlist(): void {
    if (this.waitlistState() !== 'idle') return;
    const key = this.date();
    this.waitlistState.set('joining');
    this.waitlistError.set('');

    this.api
      .joinWaitlist(key)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (key === this.date()) this.waitlistState.set('joined');
        },
        error: (error: HttpErrorResponse) => {
          if (key !== this.date()) return;
          this.waitlistState.set('idle');
          this.waitlistError.set(
            error.status === 401
              ? 'Inicia sesión para apuntarte a la lista de espera.'
              : (error.error?.message ?? 'No se ha podido apuntarte. Inténtalo de nuevo.'),
          );
        },
      });
  }
}

/** Hoy y los `count` días siguientes (AAAA-MM-DD). */
function nextDays(count: number): string[] {
  const start = new Date();
  return Array.from({ length: count + 1 }, (_, i) => {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  });
}
