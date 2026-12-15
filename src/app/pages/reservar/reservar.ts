import { ChangeDetectorRef, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { downloadClassIcs } from '../../core/utils/calendar';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { TranslatePipe } from '../../core/i18n/i18n';
import {
  ClassFormat,
  FORMAT_LABELS,
  BookingResponse,
  ClassSession,
  GymApi,
  LATE_CANCEL_HOURS,
  MyMembership,
  PrivateActivity,
  PrivateFreeTime,
  dateKey,
  WaitlistEntry,
} from '../../core/services/gym-api';
import { Auth } from '../../core/services/auth';

/** Días que se muestran para reservar (hoy incluido). */
const DAYS_AHEAD = 14;
const WEEKDAY_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
/** Franjas horarias como en el perfil deportivo. */
const BANDS = [
  { key: 'ALL', label: 'Todo el día' },
  { key: 'MORNING', label: 'Mañana' },
  { key: 'AFTERNOON', label: 'Tarde' },
  { key: 'EVENING', label: 'Noche' },
] as const;
type Band = (typeof BANDS)[number]['key'];

const bandOf = (startTime: string): Band => {
  const hour = Number(startTime.slice(11, 13));
  return hour < 14 ? 'MORNING' : hour < 20 ? 'AFTERNOON' : 'EVENING';
};

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

interface DayOption {
  key: string;
  weekday: string;
  day: number;
  month: string;
  sessions: number;
}

/**
 * Reserva de plaza en una sesión de clase. El socio elige día, ve las sesiones
 * con sus plazas libres y reserva con un clic. Con `?clase=ID` se resalta esa clase.
 */
@Component({
  selector: 'app-reservar',
  imports: [TranslatePipe, RouterLink],
  templateUrl: './reservar.html',
  styleUrl: './reservar.css',
})
export class Reservar implements OnInit {
  private readonly api = inject(GymApi);
  private readonly auth = inject(Auth);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly sessions = signal<ClassSession[]>([]);
  readonly myBookings = signal<BookingResponse[]>([]);
  /** Listas de espera en las que está el socio. */
  readonly myWaitlist = signal<WaitlistEntry[]>([]);
  /** Aviso tras apuntarse o salir de una lista de espera. */
  readonly waitNotice = signal<{ ok: boolean; text: string; key: string } | null>(null);
  readonly waitSaving = signal<string | null>(null);
  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly selectedDay = signal(dateKey(new Date()));
  readonly category = signal<string>('ALL');
  /** En grupo, grupo reducido o entrenamiento personal (?formato=PERSONAL). */
  readonly format = signal<ClassFormat | 'ALL'>('ALL');
  readonly formatLabels = FORMAT_LABELS;

  /** Formatos con alguna sesión (el filtro solo sale si hay más de uno). */
  readonly formats = computed(() => {
    const present = new Set(this.sessions().map((s) => s.format ?? 'GRUPAL'));
    return (['GRUPAL', 'REDUCIDO', 'PERSONAL'] as ClassFormat[]).filter((f) => present.has(f));
  });
  readonly highlightClass = signal<number | null>(null);
  readonly bands = BANDS;
  readonly band = signal<Band>('ALL');
  readonly onlyFree = signal(false);
  /** Se actualiza cada minuto para esconder las sesiones que ya han empezado. */
  private readonly now = signal(Date.now());

  /** Qué se reserva: una sesión del horario o una clase particular a la carta (?modo=particular). */
  readonly mode = signal<'clases' | 'particular'>('clases');
  readonly privateActivities = signal<PrivateActivity[]>([]);
  readonly privateClass = signal<PrivateActivity | null>(null);
  readonly privateTimes = signal<PrivateFreeTime[]>([]);
  readonly loadingTimes = signal(false);
  readonly privateConfirm = signal<PrivateFreeTime | null>(null);
  readonly privateNote = signal('');

  readonly confirming = signal<ClassSession | null>(null);
  readonly saving = signal(false);
  readonly bookingError = signal('');
  readonly booked = signal<BookingResponse | null>(null);
  /** Plan del socio: cuántas clases le quedan (se enseña al confirmar). */
  readonly membership = signal<MyMembership | null>(null);
  readonly lateCancelHours = LATE_CANCEL_HOURS;
  readonly noClassesLeft = computed(() => this.membership()?.remainingClasses === 0);
  readonly planLine = computed(() => {
    const m = this.membership();
    if (!m?.plan) return '';
    if (m.remainingClasses === null) return `Tu plan ${m.plan.label} incluye todas las clases.`;
    if (m.remainingClasses === 0) {
      return m.plan.id === 'PRUEBA'
        ? 'Ya has usado las clases de tu prueba gratuita. Pasa por recepción para elegir un plan.'
        : `Ya has usado las ${m.includedClasses} clases de tu ${m.plan.label} este mes.`;
    }
    const n = m.remainingClasses;
    const where = m.plan.id === 'PRUEBA' ? 'de tu prueba gratuita' : `de tu ${m.plan.label} este mes`;
    return `Gastarás 1 clase: te quedan ${n} ${where}.`;
  });

  readonly isAdmin = this.auth.getUser()?.role?.toUpperCase() === 'ADMIN';
  readonly loggedIn = !!this.auth.getUser();

  readonly days = computed<DayOption[]>(() => {
    const result: DayOption[] = [];
    const start = new Date();
    for (let i = 0; i < DAYS_AHEAD; i++) {
      const date = new Date(start);
      date.setDate(start.getDate() + i);
      const key = dateKey(date);
      result.push({
        key,
        weekday: i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : WEEKDAY_SHORT[date.getDay()],
        day: date.getDate(),
        month: MONTHS[date.getMonth()],
        sessions: this.sessions().filter((s) => s.startTime.startsWith(key) && new Date(s.startTime).getTime() > this.now()).length,
      });
    }
    return result;
  });

  readonly categories = computed(() =>
    [...new Set(
      this.sessions()
        .filter((s) => this.format() === 'ALL' || (s.format ?? 'GRUPAL') === this.format())
        .map((s) => s.category),
    )].sort((a, b) => a.localeCompare(b)),
  );

  readonly daySessions = computed(() => {
    const day = this.selectedDay();
    const category = this.category();
    const format = this.format();
    const band = this.band();
    const onlyFree = this.onlyFree();
    const now = this.now();
    return this.sessions()
      .filter((s) => s.startTime.startsWith(day))
      .filter((s) => new Date(s.startTime).getTime() > now)
      .filter((s) => category === 'ALL' || s.category === category)
      .filter((s) => format === 'ALL' || (s.format ?? 'GRUPAL') === format)
      .filter((s) => band === 'ALL' || bandOf(s.startTime) === band)
      .filter((s) => !onlyFree || (s.free > 0 && !s.suspended))
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  });

  /** Sesiones que el socio ya tiene reservadas (clase + hora de inicio). */
  private readonly bookedKeys = computed(
    () =>
      new Set(
        this.myBookings()
          .filter((a) => a.status === 'CONFIRMED')
          .map((a) => `${a.classId}|${a.startTime.slice(0, 16)}`),
      ),
  );

  ngOnInit(): void {
    const classParam = Number(this.route.snapshot.queryParamMap.get('clase'));
    if (classParam) this.highlightClass.set(classParam);
    const formatParam = this.route.snapshot.queryParamMap.get('formato');
    if (formatParam === 'GRUPAL' || formatParam === 'REDUCIDO' || formatParam === 'PERSONAL') this.format.set(formatParam);
    if (this.route.snapshot.queryParamMap.get('modo') === 'particular') this.setMode('particular');
    const dayParam = this.route.snapshot.queryParamMap.get('dia');
    if (dayParam && /^\d{4}-\d{2}-\d{2}$/.test(dayParam)) this.selectedDay.set(dayParam);
    this.load();
    const timer = setInterval(() => this.now.set(Date.now()), 60_000);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  /** Filtros activos además del tipo de clase (para el botón «Quitar filtros»). */
  readonly hasExtraFilters = computed(() => this.band() !== 'ALL' || this.onlyFree() || this.category() !== 'ALL' || this.format() !== 'ALL');

  clearFilters(): void {
    this.band.set('ALL');
    this.onlyFree.set(false);
    this.category.set('ALL');
    this.format.set('ALL');
  }

  /** Texto de plazas según el formato: en personal no se habla de «plazas libres». */
  capacityText(session: ClassSession): string {
    if (session.format === 'PERSONAL') {
      if (session.capacity === 1) return 'Sesión 1 a 1 libre';
      return session.free === session.capacity ? 'Libre · 1 o 2 personas' : '1 plaza libre (en pareja)';
    }
    return `${session.free} ${session.free === 1 ? 'plaza libre' : 'plazas libres'}`;
  }

  /** «miércoles, 16 de diciembre». */
  longDate(value: string): string {
    return new Date(value).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  load(): void {
    const to = new Date();
    to.setDate(to.getDate() + DAYS_AHEAD - 1);
    this.loading.set(true);
    this.loadError.set('');
    forkJoin({
      sessions: this.api.getSessions(dateKey(new Date()), dateKey(to)),
      mine: this.isAdmin || !this.loggedIn ? of([]) : this.api.getMyBookings().pipe(catchError(() => of([]))),
      waits: this.isAdmin || !this.loggedIn ? of([]) : this.api.getMyWaitlist().pipe(catchError(() => of([]))),
      membership:
        this.isAdmin || !this.loggedIn ? of(null) : this.api.getMyMembership().pipe(catchError(() => of(null))),
    }).subscribe({
      next: ({ sessions, mine, waits, membership }) => {
        this.sessions.set(sessions);
        this.myBookings.set(mine);
        this.myWaitlist.set(waits);
        this.membership.set(membership);
        this.loading.set(false);
        // Si hoy ya no quedan sesiones, se salta al primer día que tenga
        if (!this.daySessions().length && !this.route.snapshot.queryParamMap.get('dia')) {
          const first = this.days().find((d) => d.sessions > 0);
          if (first) this.selectedDay.set(first.key);
        }
        this.cdr.markForCheck();
      },
      error: () => {
        this.loadError.set('No se han podido cargar las sesiones. Inténtalo de nuevo.');
        this.loading.set(false);
        this.cdr.markForCheck();
      },
    });
  }

  isBooked(session: ClassSession): boolean {
    return this.bookedKeys().has(`${session.classId}|${session.startTime.slice(0, 16)}`);
  }

  // ----- Lista de espera -----

  private sessionKey(classId: number, startTime: string): string {
    return `${classId}|${startTime.slice(0, 16)}`;
  }

  private readonly waitingKeys = computed(
    () => new Map(this.myWaitlist().map((w) => [this.sessionKey(w.classId, w.startTime), w])),
  );

  /** La espera del socio en esa sesión, si está apuntado. */
  waitingFor(session: ClassSession): WaitlistEntry | undefined {
    return this.waitingKeys().get(this.sessionKey(session.classId, session.startTime));
  }

  /**
   * Se puede pedir lista de espera en una sesión completa (no suspendida) que empieza
   * dentro de más de 2 horas: con menos margen la plaza que se libere es para quien llegue antes.
   */
  canWait(session: ClassSession): boolean {
    return (
      !this.isAdmin &&
      session.free === 0 &&
      !session.suspended &&
      new Date(session.startTime).getTime() - this.now() > LATE_CANCEL_HOURS * 3_600_000
    );
  }

  joinWaitlist(session: ClassSession): void {
    if (!this.loggedIn) {
      this.ask(session);
      return;
    }
    const key = this.sessionKey(session.classId, session.startTime);
    this.waitSaving.set(key);
    this.waitNotice.set(null);
    this.api.joinWaitlist(session.classId, session.startTime).subscribe({
      next: (entry) => {
        this.waitSaving.set(null);
        this.myWaitlist.update((list) => [...list, entry]);
        this.waitNotice.set({
          ok: true,
          key,
          text: `Estás en la lista de espera de ${entry.className} (puesto ${entry.position}). Si alguien cancela con más de ${LATE_CANCEL_HOURS} horas, la plaza pasa a ser tuya y la verás en Mis reservas.`,
        });
        this.cdr.markForCheck();
      },
      error: (error: HttpErrorResponse) => {
        this.waitSaving.set(null);
        this.waitNotice.set({ ok: false, key, text: error.error?.message ?? 'No te hemos podido apuntar. Inténtalo de nuevo.' });
        this.cdr.markForCheck();
      },
    });
  }

  leaveWaitlist(entry: WaitlistEntry): void {
    const key = this.sessionKey(entry.classId, entry.startTime);
    this.waitSaving.set(key);
    this.api.leaveWaitlist(entry.id).subscribe({
      next: () => {
        this.waitSaving.set(null);
        this.myWaitlist.update((list) => list.filter((w) => w.id !== entry.id));
        this.waitNotice.set({ ok: true, key, text: `Has salido de la lista de espera de ${entry.className}.` });
        this.cdr.markForCheck();
      },
      error: (error: HttpErrorResponse) => {
        this.waitSaving.set(null);
        this.waitNotice.set({ ok: false, key, text: error.error?.message ?? 'No se ha podido quitar la espera.' });
        this.cdr.markForCheck();
      },
    });
  }

  /** El aviso de la lista de espera se enseña en la fila de la sesión, junto al botón pulsado. */
  noticeFor(session: ClassSession): { ok: boolean; text: string } | null {
    const notice = this.waitNotice();
    return notice && notice.key === this.sessionKey(session.classId, session.startTime) ? notice : null;
  }

  isSaving(session: ClassSession): boolean {
    return this.waitSaving() === this.sessionKey(session.classId, session.startTime);
  }

  occupancy(session: ClassSession): number {
    return session.capacity ? Math.round((session.booked / session.capacity) * 100) : 0;
  }

  time(value: string): string {
    return value.slice(11, 16);
  }

  ask(session: ClassSession): void {
    if (!this.loggedIn) {
      // Sin sesión: al volver del login se abre el mismo día con la clase resaltada
      const returnUrl = `/reservar?clase=${session.classId}&dia=${session.startTime.slice(0, 10)}`;
      void this.router.navigate(['/login'], { queryParams: { returnUrl } });
      return;
    }
    this.booked.set(null);
    this.bookingError.set('');
    this.confirming.set(session);
  }

  confirm(): void {
    const session = this.confirming();
    if (!session || this.saving()) return;
    this.saving.set(true);
    this.bookingError.set('');
    this.api
      .createBooking({
        classId: session.classId,
        startTime: session.startTime,
      })
      .subscribe({
        next: (booking) => {
          this.saving.set(false);
          this.confirming.set(null);
          this.booked.set(booking);
          this.load();
        },
        error: (error: HttpErrorResponse) => {
          this.saving.set(false);
          this.bookingError.set(
            error.error?.message ?? 'No se ha podido reservar. Inténtalo de nuevo.',
          );
          this.cdr.markForCheck();
        },
      });
  }

  // ----- Clase particular -----

  setMode(mode: 'clases' | 'particular'): void {
    this.mode.set(mode);
    if (mode === 'particular' && this.privateActivities().length === 0) {
      this.api.getPrivateActivities().subscribe({
        next: (list) => {
          this.privateActivities.set(list);
          const wanted = Number(this.route.snapshot.queryParamMap.get('clase'));
          const preset = list.find((a) => a.classId === wanted);
          if (preset) this.pickActivity(preset);
          this.cdr.markForCheck();
        },
        error: () => this.loadError.set('No se han podido cargar las actividades.'),
      });
    }
  }

  selectDay(key: string): void {
    this.selectedDay.set(key);
    if (this.mode() === 'particular') this.loadPrivateTimes();
  }

  pickActivity(activity: PrivateActivity): void {
    this.privateClass.set(activity);
    this.loadPrivateTimes();
  }

  private loadPrivateTimes(): void {
    const activity = this.privateClass();
    if (!activity) return;
    const day = this.selectedDay();
    this.loadingTimes.set(true);
    this.api.getPrivateFreeTimes(activity.classId, day).subscribe({
      next: (times) => {
        // Si mientras tanto se ha cambiado de día o de actividad, esta respuesta ya no vale
        if (this.selectedDay() !== day || this.privateClass()?.classId !== activity.classId) return;
        this.privateTimes.set(times);
        this.loadingTimes.set(false);
        this.cdr.markForCheck();
      },
      error: () => {
        this.privateTimes.set([]);
        this.loadingTimes.set(false);
        this.cdr.markForCheck();
      },
    });
  }

  askPrivate(slot: PrivateFreeTime): void {
    const activity = this.privateClass();
    if (!activity) return;
    if (!this.loggedIn) {
      const returnUrl = `/reservar?modo=particular&clase=${activity.classId}&dia=${this.selectedDay()}`;
      void this.router.navigate(['/login'], { queryParams: { returnUrl } });
      return;
    }
    if (this.isAdmin) return;
    this.booked.set(null);
    this.bookingError.set('');
    this.privateNote.set('');
    this.privateConfirm.set(slot);
  }

  confirmPrivate(): void {
    const slot = this.privateConfirm();
    const activity = this.privateClass();
    if (!slot || !activity || this.saving()) return;
    this.saving.set(true);
    this.bookingError.set('');
    this.api
      .createPrivateBooking({
        classId: activity.classId,
        startTime: `${this.selectedDay()}T${slot.time.slice(0, 5)}:00`,
        notes: this.privateNote().trim() || undefined,
      })
      .subscribe({
        next: (booking) => {
          this.saving.set(false);
          this.privateConfirm.set(null);
          this.booked.set(booking);
          this.loadPrivateTimes();
          this.load();
        },
        error: (error: HttpErrorResponse) => {
          this.saving.set(false);
          this.bookingError.set(error.error?.message ?? 'No se ha podido reservar. Inténtalo de nuevo.');
          this.loadPrivateTimes();
          this.cdr.markForCheck();
        },
      });
  }

  addToCalendar(booking: BookingResponse): void {
    downloadClassIcs(booking);
  }

  intensityDots(value: number): boolean[] {
    return [1, 2, 3, 4, 5].map((step) => step <= value);
  }
}
