import { ChangeDetectorRef, Component, HostListener, ViewEncapsulation, inject } from '@angular/core';
import { Brand } from '../../shared/components/brand/brand';
import { Business } from '../../core/services/business';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  AdminClient,
  AdminSchedule,
  BookingResponse,
  GymClass,
  GymClassRequest,
  GymApi,
  CATEGORY_LABELS,
  ClassCategory,
  ClassSession,
  ClassSlot,
  CreateAdminBookingRequest,
  GOAL_LABELS,
  Goal,
  IMPACT_LABELS,
  Impact,
  LEVEL_LABELS,
  Level,
  FEE_METHOD_LABELS,
  FeeMethod,
  FeeRow,
  MembershipPlan,
  MembershipPlanId,
  ZONE_LABELS,
  BodyZone,
  ClassFormat,
  FORMAT_HINTS,
  FORMAT_LABELS,
  WaitlistEntry,
} from '../../core/services/gym-api';
import { Auth } from '../../core/services/auth';
import { DecimalPipe } from '@angular/common';
import { refreshView } from '../../core/utils/refresh-view';
import { Observable, forkJoin, from, of } from 'rxjs';
import { catchError, mergeMap, toArray } from 'rxjs/operators';
import {
  PERIOD_LABELS,
  StatisticsPeriod,
  isInRange,
  periodBuckets,
  periodRange,
} from './admin-stats';
import { AdminActividad } from './admin-actividad/admin-actividad';
import { AdminSocios } from './admin-socios/admin-socios';
import { formatPhone, initials } from './client-format';
import { AdminFinanzas } from './admin-finanzas/admin-finanzas';
import { AdminRecomendador } from './admin-recomendador/admin-recomendador';
import { AdminSesiones } from './admin-sesiones/admin-sesiones';
import { AdminGrupos } from './admin-grupos/admin-grupos';
import { RescheduleDialog } from '../../shared/components/reschedule-dialog/reschedule-dialog';
import { AdminHorario } from './admin-horario/admin-horario';
import { DialogHost, Dialogs } from '../../shared/panel/dialogs';
import { Icon, IconName } from '../../shared/panel/icon';
import { Modal } from '../../shared/panel/modal';

// Formateadores creados una sola vez: crear uno nuevo en cada llamada es caro y
// el panel formatea fechas y horas de cada reserva en cada repintado.
const FMT_FULL_DAY = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const FMT_MONTH_YEAR = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' });
const FMT_MONTH_LONG = new Intl.DateTimeFormat('es-ES', { month: 'long' });
const FMT_DAY_MONTH = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
const FMT_DAY_MONTH_YEAR = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const FMT_TODAY = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const FMT_SHORT_DATE = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const FMT_MONTH = new Intl.DateTimeFormat('es-ES', { month: 'short' });
const FMT_WEEKDAY = new Intl.DateTimeFormat('es-ES', { weekday: 'short' });
const FMT_DATE = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });
const FMT_EUR = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });

type AdminSection =
  | 'resumen'
  | 'reservas'
  | 'socios'
  | 'clases'
  | 'sesiones'
  | 'grupos'
  | 'recomendador'
  | 'apertura'
  | 'actividad'
  | 'finanzas'
  | 'cuenta';

const SECTIONS: AdminSection[] = [
  'resumen', 'reservas', 'socios', 'clases', 'sesiones', 'grupos', 'recomendador', 'apertura', 'actividad', 'finanzas', 'cuenta',
];

/** Páginas anchas: el menú lateral empieza plegado para que quepa todo de un vistazo. */
const WIDE_SECTIONS: ReadonlySet<AdminSection> = new Set(['reservas', 'sesiones', 'grupos', 'finanzas']);

/** Alto de una hora en el calendario. */
const HOUR_PX = 84;
/** Filas que se pintan de golpe en los listados largos. */
const PAGE_SIZE = 30;

/** Franja sombreada del calendario: cerrado o bloqueado. */
interface CalendarBand {
  top: number;
  height: number;
  label: string;
  blocked: boolean;
}

interface ChartBucket {
  label: string;
  bookings: number;
  /** Socios distintos que vinieron */
  members: number;
}

type NavGroup = 'dia' | 'oferta' | 'negocio' | 'ajustes';

/** Una opción de la búsqueda rápida. */
interface PaletteItem {
  kind: string;
  label: string;
  hint?: string;
  icon: IconName;
  run: () => void;
}

/** Minúsculas y sin tildes, para buscar «nuria» y encontrar «Nuria». */
function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

@Component({
  selector: 'app-panel-admin',
  standalone: true,
  imports: [
    Brand,
    RouterLink,
    FormsModule,
    DecimalPipe,
    NgTemplateOutlet,
    AdminActividad,
    AdminSocios,
    AdminFinanzas,
    AdminRecomendador,
    AdminSesiones,
    AdminGrupos,
    AdminHorario,
    RescheduleDialog,
    DialogHost,
    Icon,
    Modal,
  ],
  templateUrl: './panel-admin.html',
  styleUrls: ['../../shared/panel/panel-ui.css', './panel-admin.css'],
  // Todo cuelga de .pui / .admin: ver shared/panel/panel-ui.css
  encapsulation: ViewEncapsulation.None,
})
export class PanelAdmin {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly business = inject(Business);
  private readonly gymApi = inject(GymApi);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly route = inject(ActivatedRoute);
  private readonly dialogs = inject(Dialogs);

  get user() {
    return this.auth.getUser();
  }

  activeSection: AdminSection = 'resumen';

  // Las estadísticas se recalculan solo cuando cambian las reservas o el periodo,
  // no en cada ciclo de detección de cambios.
  private _statisticsPeriod: StatisticsPeriod = 'month';
  private _bookings: BookingResponse[] = [];

  get statisticsPeriod(): StatisticsPeriod {
    return this._statisticsPeriod;
  }

  set statisticsPeriod(period: StatisticsPeriod) {
    this._statisticsPeriod = period;
    this.recomputeStatistics();
  }

  // CACHÉ DE CÁLCULOS DE LA VISTA
  //
  // Angular vuelve a evaluar el template en cada interacción. Los listados y
  // contadores se guardan y solo se recalculan cuando cambian sus datos de
  // entrada (las reservas, los filtros o, si dependen de la hora, el minuto).
  private readonly memoCache = new Map<string, { deps: unknown[]; value: unknown }>();

  private memo<T>(key: string, deps: unknown[], compute: () => T): T {
    const hit = this.memoCache.get(key);

    if (hit && hit.deps.length === deps.length && hit.deps.every((dep, i) => dep === deps[i])) {
      return hit.value as T;
    }

    const value = compute();
    this.memoCache.set(key, { deps, value });
    return value;
  }

  private get minute(): number {
    return Math.floor(Date.now() / 60000);
  }

  get bookings(): BookingResponse[] {
    return this._bookings;
  }

  set bookings(bookings: BookingResponse[]) {
    this._bookings = bookings;
    this.recomputeStatistics();
  }

  periodBookings: BookingResponse[] = [];
  chartData: ChartBucket[] = [];
  maxChartBookings = 1;
  maxChartMembers = 1;

  loadingBookings = false;
  bookingsError = '';

  // GESTIÓN DE SOCIOS
  clients: AdminClient[] = [];
  loadingClients = false;
  clientsError = '';

  // CATÁLOGO DE CLASES
  gymClasses: GymClass[] = [];
  loadingClasses = false;
  classesError = '';
  classSuccess = '';
  editingClassId: number | null = null;
  showClassForm = false;
  classForm: GymClassRequest = this.emptyClassForm();


  bookingSearch = '';
  bookingStatusFilter = 'ALL';
  bookingDateFilter = '';

  // FICHA DE SOCIO E HISTORIAL
  selectedClient: AdminClient | null = null;
  /** Plan y cuota de este mes del socio abierto. */
  clientFee: FeeRow | null = null;
  plans: MembershipPlan[] = [];
  savingPlan = false;
  planMessage = '';
  readonly feeMethodLabels = FEE_METHOD_LABELS;
  readonly feeMethods: FeeMethod[] = ['DOMICILIACION', 'TARJETA', 'EFECTIVO'];
  clientBookings: BookingResponse[] = [];
  loadingClientBookings = false;
  clientBookingsError = false;
  showAllHistory = false;
  clientTab: 'upcoming' | 'history' = 'upcoming';
  showNoShowPicker = false;
  noShowPickerShown = 8;
  readonly closeNoShowPicker = () => (this.showNoShowPicker = false);
  /** Ficha pedida en la URL (?c=) antes de tener la lista de socios. */
  private pendingClientId: number | null = null;
  readonly initials = initials;
  readonly formatPhone = formatPhone;

  // NUEVA RESERVA PRESENCIAL (ADMIN)
  showNewBookingModal = false;

  // ALTA PRESENCIAL DE SOCIO
  showNewClientModal = false;
  creatingClient = false;
  newClientError = '';
  newClientForm = { name: '', email: '', phone: '' };
  /** Si el alta se abrió desde una reserva, el socio creado se selecciona en ella. */
  private newClientForBooking = false;
  submittingNewBooking = false;
  newBookingError = '';
  newBookingSuccess = '';
  loadingSlots = false;
  availableSlotsForDate: string[] = [];
  /** Monitor libre de cada hora, en modo clase particular. */
  privateCoachByTime: Record<string, string> = {};
  /** Reserva a una hora libre elegida a mano, aunque el gimnasio esté cerrado. */
  newBookingForm = {
    clientId: null as number | null,
    classId: null as number | null,
    date: '',
    time: '',
    notes: '',
    privateSession: false,
  };

  // CONTROL MENÚ MÓVIL
  mobileMenuOpen = false;

  // CALENDARIO DE RESERVAS
  // En el móvil no cabe la semana: se empieza por el día.
  calendarView: CalendarView = globalThis.innerWidth < 860 ? 'day' : 'week';
  calendarDate = new Date();
  showBookingList = false;
  selectedCalendarBooking: BookingResponse | null = null;

  // HORARIO DEL GIMNASIO (Admin → Horario)
  schedule: AdminSchedule | null = null;

  loadSchedule(): void {
    this.gymApi.getAdminSchedule().pipe(refreshView(this.cdr)).subscribe({
      next: (schedule) => (this.schedule = schedule),
      // Sin horario, el calendario se pinta igual, sin las franjas cerradas
      error: () => undefined,
    });
  }

  /** Turnos de un día de la semana (1 = lunes … 7 = domingo), en minutos. */
  private shiftsFor(dayOfWeek: number): [number, number][] {
    const day = this.schedule?.weeklyHours.find((item) => item.dayOfWeek === dayOfWeek);
    if (!day) return [];
    const shifts: [string | null, string | null][] = [
      [day.morningStart, day.morningEnd],
      [day.afternoonStart, day.afternoonEnd],
    ];
    return shifts
      .filter(([start, end]) => start && end)
      .map(([start, end]): [number, number] => [timeToMinutes(start!), timeToMinutes(end!)]);
  }

  /** Horas que se pintan: las de apertura y, si alguna reserva se sale, también la suya. */
  get calendarHours(): number[] {
    return this.memo('calendarHours', [this.schedule, this._bookings, this.calendarDate, this.calendarView], () => {
      const minutes = [1, 2, 3, 4, 5, 6, 7].flatMap((day) => this.shiftsFor(day).flat());
      for (const day of this.calendarDays) {
        for (const item of this.bookingsForDay(day)) {
          minutes.push(timeToMinutes(item.startTime.substring(11)), timeToMinutes(item.endTime.substring(11)));
        }
      }
      if (minutes.length === 0) minutes.push(9 * 60, 20 * 60);
      const first = Math.floor(Math.min(...minutes) / 60);
      const last = Math.ceil(Math.max(...minutes) / 60);
      return Array.from({ length: Math.max(1, last - first) }, (_, i) => first + i);
    });
  }

  /** Alto de la ventana: la semana se ajusta para verse entera sin desplazarse. */
  private viewportHeight = globalThis.innerHeight || 900;

  @HostListener('window:resize')
  onWindowResize(): void {
    this.viewportHeight = globalThis.innerHeight;
    this.cdr.markForCheck();
  }

  /** Alto de una hora: lo que cabe en la pantalla, entre 34 y 84 px. */
  get hourPx(): number {
    const free = this.viewportHeight - 190;
    return Math.max(34, Math.min(HOUR_PX, Math.floor(free / Math.max(1, this.calendarHours.length))));
  }

  private minutesToTop(minutes: number): number {
    return ((minutes - this.calendarHours[0] * 60) / 60) * this.hourPx;
  }

  /** Franjas cerradas y horas bloqueadas de un día. */
  bandsForDay(date: Date): CalendarBand[] {
    const key = this.getLocalDateKey(date);
    return this.memo('bands' + key, [this.schedule, this.calendarHours, this.hourPx], () => {
      const schedule = this.schedule;
      if (!schedule) return [];
      const hours = this.calendarHours;
      const dayStart = hours[0] * 60;
      const dayEnd = (hours[hours.length - 1] + 1) * 60;
      const bands: CalendarBand[] = [];
      const add = (from: number, to: number, label: string, blocked = false) => {
        const start = Math.max(from, dayStart);
        const end = Math.min(to, dayEnd);
        if (end <= start) return;
        bands.push({ top: this.minutesToTop(start), height: ((end - start) / 60) * this.hourPx, label, blocked });
      };

      const closure = schedule.closures.find(
        (item) => key >= item.startDate && key <= (item.endDate ?? item.startDate),
      );
      const shifts = closure ? [] : this.shiftsFor(((date.getDay() + 6) % 7) + 1);

      if (shifts.length === 0) {
        add(dayStart, dayEnd, closure?.reason || 'Cerrado');
        return bands;
      }

      let cursor = dayStart;
      for (const [start, end] of shifts) {
        add(cursor, start, '');
        cursor = end;
      }
      add(cursor, dayEnd, '');

      for (const slot of schedule.blockedSlots) {
        const startKey = slot.startTime.substring(0, 10);
        if (startKey !== key) continue;
        add(
          timeToMinutes(slot.startTime.substring(11)),
          timeToMinutes(slot.endTime.substring(11)),
          slot.reason || 'Bloqueado',
          true,
        );
      }
      return bands;
    });
  }

  /** Línea de la hora actual (null si queda fuera de lo que se ve). */
  get nowTop(): number | null {
    const now = new Date();
    const minutes = now.getHours() * 60 + now.getMinutes();
    const hours = this.calendarHours;
    if (minutes < hours[0] * 60 || minutes > (hours[hours.length - 1] + 1) * 60) return null;
    return this.minutesToTop(minutes);
  }

  get calendarDays(): Date[] {
    return this.calendarView === 'day'
      ? this.memo('calendarDay', [this.calendarDate], () => [new Date(this.calendarDate)])
      : this.weekDays;
  }

  /** Días de la semana del calendario. El domingo solo sale si el gimnasio abre o hay alguna reserva. */
  get weekDays(): Date[] {
    return this.memo('weekDays', [this.calendarDate, this.schedule, this._bookings], () => {
      const monday = new Date(this.calendarDate);
      const offset = (monday.getDay() + 6) % 7;
      monday.setDate(monday.getDate() - offset);
      monday.setHours(0, 0, 0, 0);

      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      const count = this.shiftsFor(7).length > 0 || this.bookingsForDay(sunday).length > 0 ? 7 : 6;
      return Array.from({ length: count }, (_, i) => {
        const date = new Date(monday);
        date.setDate(monday.getDate() + i);
        return date;
      });
    });
  }

  get calendarTitle(): string {
    return this.memo('calendarTitle', [this.calendarDate, this.calendarView], () => {
      const days = this.calendarDays;

      if (this.calendarView === 'day') {
        return FMT_FULL_DAY.format(days[0]);
      }
      if (this.calendarView === 'month') return FMT_MONTH_YEAR.format(this.calendarDate);
      if (this.calendarView === 'year') return String(this.calendarDate.getFullYear());

      const first = FMT_DAY_MONTH.format(days[0]);

      const last = FMT_DAY_MONTH_YEAR.format(days[days.length - 1]);

      return `${first} – ${last}`;
    });
  }

  /** Semanas del mes (de lunes a domingo) con lo que pasa cada día. */
  monthWeeks(month: Date = this.calendarDate): CalMonthDay[][] {
    const key = month.getFullYear() + '-' + month.getMonth();
    return this.memo('month' + key, [this._bookings, this.weeklySlots], () => {
      const first = new Date(month.getFullYear(), month.getMonth(), 1);
      const start = new Date(first);
      start.setDate(1 - ((first.getDay() + 6) % 7));
      const weeks: CalMonthDay[][] = [];
      const cursor = new Date(start);
      do {
        const week: CalMonthDay[] = [];
        for (let i = 0; i < 7; i++) {
          const date = new Date(cursor);
          const bookings = this.bookingsForDay(date);
          const groups = [...new Set(bookings.map((b) => b.groupName).filter((g): g is string => !!g))];
          week.push({
            date,
            key: this.getLocalDateKey(date),
            inMonth: date.getMonth() === month.getMonth(),
            bookings: bookings.length,
            sessions: new Set(bookings.map((b) => b.classId + '|' + b.startTime.slice(11, 16))).size,
            groups,
          });
          cursor.setDate(cursor.getDate() + 1);
        }
        weeks.push(week);
      } while (cursor.getMonth() === month.getMonth());
      return weeks;
    });
  }

  /** Los 12 meses del año con sus días, el total de reservas y el día con más (para la escala de color). */
  get yearMonths(): { date: Date; label: string; total: number; weeks: CalMonthDay[][] }[] {
    const year = this.calendarDate.getFullYear();
    return this.memo('year' + year, [this._bookings, this.weeklySlots], () =>
      Array.from({ length: 12 }, (_, m) => {
        const date = new Date(year, m, 1);
        const weeks = this.monthWeeks(date);
        const total = weeks.flat().filter((d) => d.inMonth).reduce((sum, d) => sum + d.bookings, 0);
        return { date, label: FMT_MONTH_LONG.format(date), total, weeks };
      }),
    );
  }

  /** Reservas del día con más reservas del año: la escala del mapa de calor. */
  get yearPeak(): number {
    return this.memo('yearPeak' + this.calendarDate.getFullYear(), [this._bookings], () =>
      Math.max(1, ...this.yearMonths.flatMap((m) => m.weeks.flat().filter((d) => d.inMonth).map((d) => d.bookings))),
    );
  }

  heatLevel(bookings: number): number {
    if (!bookings) return 0;
    return Math.min(4, Math.ceil((bookings / this.yearPeak) * 4));
  }

  /** Socios del grupo que han confirmado (true) o aún no han respondido (null). */
  groupAnswer(session: CalSession, answer: true | null): number {
    return session.members.filter((m) => m.groupId && m.status !== 'CANCELLED' && (m.attendanceConfirmed ?? null) === answer).length;
  }

  openMonth(date: Date): void {
    this.calendarDate = new Date(date);
    this.setCalendarView('month');
  }

  isToday(date: Date): boolean {
    return this.getLocalDateKey(date) === this.getLocalDateKey(new Date());
  }

  moveCalendar(direction: number): void {
    const next = new Date(this.calendarDate);
    if (this.calendarView === 'month') next.setMonth(next.getMonth() + direction, 1);
    else if (this.calendarView === 'year') next.setFullYear(next.getFullYear() + direction, 0, 1);
    else next.setDate(next.getDate() + direction * (this.calendarView === 'day' ? 1 : 7));
    this.calendarDate = next;
    this.selectedCalendarBooking = null;
  }

  goToToday(): void {
    this.calendarDate = new Date();
    this.selectedCalendarBooking = null;
  }

  setCalendarView(view: CalendarView): void {
    this.calendarView = view;
    this.showBookingList = view === 'list';
    this.selectedCalendarBooking = null;
  }

  // ----- Calendario por sesiones: cada bloque es una clase a una hora, con su ocupación -----

  /** Horario semanal (para saber el aforo y el formato de cada sesión, aunque esté vacía). */
  weeklySlots: ClassSlot[] = [];
  selectedSession: CalSession | null = null;

  loadWeeklySlots(): void {
    this.gymApi.getWeeklyClasses().pipe(refreshView(this.cdr)).subscribe({
      next: (slots) => (this.weeklySlots = slots ?? []),
      error: () => undefined,
    });
  }

  /** Sesiones de un día: las del horario (aunque no tengan reservas) y las que tengan reservas. */
  sessionsForDay(date: Date): CalSession[] {
    const key = this.getLocalDateKey(date);
    return this.memo('sessions' + key, [this._bookings, this.weeklySlots], () => {
      const dow = ((date.getDay() + 6) % 7) + 1;
      const sessions = new Map<string, CalSession>();
      const make = (classId: number, className: string, startTime: string, endTime: string, coach: string | null,
                    room: string | null, capacity: number | null, format: ClassFormat): CalSession => ({
        key: `${classId}|${startTime.slice(0, 16)}`, classId, className, startTime, endTime, coach, room, capacity, format,
        members: [], confirmed: 0, completed: 0, noShow: 0, toClose: 0, groups: [], lane: 0, lanes: 1,
      });
      for (const slot of this.weeklySlots) {
        if (slot.dayOfWeek !== dow) continue;
        const start = `${key}T${slot.startTime.slice(0, 5)}:00`;
        const end = new Date(new Date(start).getTime() + slot.durationMinutes * 60000);
        const endText = `${this.getLocalDateKey(end)}T${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}:00`;
        const session = make(slot.classId, slot.className, start, endText, slot.coach, slot.room, slot.capacity, slot.format ?? 'GRUPAL');
        sessions.set(session.key, session);
      }
      for (const booking of this.bookingsForDay(date)) {
        const k = `${booking.classId}|${booking.startTime.slice(0, 16)}`;
        let session = sessions.get(k);
        if (!session) {
          // Clase particular a la carta (o sesión que ya no está en el horario)
          session = make(booking.classId, booking.className, booking.startTime, booking.endTime, booking.coach ?? null,
            booking.privateSession ? 'Particular' : booking.room ?? null, booking.privateSession ? 1 : null,
            booking.privateSession ? 'PERSONAL' : 'GRUPAL');
          sessions.set(k, session);
        }
        session.members.push(booking);
        if (booking.groupName && !session.groups.includes(booking.groupName)) session.groups.push(booking.groupName);
        if (this.isAwaitingClosure(booking)) session.toClose++;
        else if (booking.status === 'CONFIRMED') session.confirmed++;
        else if (booking.status === 'COMPLETED') session.completed++;
        else if (booking.status === 'NO_SHOW') session.noShow++;
      }
      const list = [...sessions.values()].sort((a, b) => a.startTime.localeCompare(b.startTime) || a.className.localeCompare(b.className));
      // Sesiones a la misma hora: se ponen una al lado de otra
      let cluster: CalSession[] = [];
      let clusterEnd = '';
      const closeCluster = () => cluster.forEach((s) => (s.lanes = Math.max(...cluster.map((c) => c.lane)) + 1));
      for (const session of list) {
        if (cluster.length && session.startTime >= clusterEnd) {
          closeCluster();
          cluster = [];
        }
        const used = new Set(cluster.filter((c) => c.endTime > session.startTime).map((c) => c.lane));
        let lane = 0;
        while (used.has(lane)) lane++;
        session.lane = lane;
        cluster.push(session);
        if (cluster.length === 1 || session.endTime > clusterEnd) clusterEnd = session.endTime;
      }
      closeCluster();
      return list;
    });
  }

  sessionFill(session: CalSession): number {
    if (!session.capacity) return 0;
    return Math.min(100, Math.round((session.members.length / session.capacity) * 100));
  }

  /** Tono según lo llena que está: libre, casi llena o completa. */
  sessionTone(session: CalSession): string {
    if (session.toClose > 0) return 'close';
    const fill = this.sessionFill(session);
    return fill >= 100 ? 'full' : fill >= 75 ? 'high' : session.members.length === 0 ? 'empty' : 'ok';
  }

  sessionTop(session: CalSession): number {
    return this.minutesToTop(timeToMinutes(session.startTime.substring(11)));
  }

  sessionHeight(session: CalSession): number {
    const minutes = Math.max(15, (new Date(session.endTime).getTime() - new Date(session.startTime).getTime()) / 60000);
    return Math.max(30, (minutes / 60) * this.hourPx - 3);
  }

  /** Quién espera plaza en la sesión abierta, por orden de llegada. */
  sessionWaitlist: WaitlistEntry[] = [];

  openSession(session: CalSession): void {
    this.selectedSession = session;
    this.bookingActionError = '';
    this.bookingActionSuccess = '';
    this.sessionWaitlist = [];
    if (new Date(session.startTime).getTime() > Date.now()) {
      const key = session.startTime.slice(0, 16);
      this.gymApi.getAdminWaitlist().subscribe({
        next: (entries) => {
          if (this.selectedSession?.key !== session.key) return;
          this.sessionWaitlist = entries.filter((e) => e.classId === session.classId && e.startTime.slice(0, 16) === key);
          this.cdr.markForCheck();
        },
        error: () => (this.sessionWaitlist = []),
      });
    }
  }

  closeSession(): void {
    this.selectedSession = null;
  }

  /** La sesión abierta, recalculada (tras marcar a alguien se actualizan los números). */
  get liveSession(): CalSession | null {
    const open = this.selectedSession;
    if (!open) return null;
    return this.sessionsForDay(new Date(open.startTime)).find((s) => s.key === open.key) ?? open;
  }

  /** Reservar en esta sesión: el formulario sale con la clase, el día y la hora puestos. */
  bookIntoSession(session: CalSession): void {
    this.closeSession();
    this.openNewBookingModal();
    this.newBookingForm.classId = session.classId;
    this.newBookingForm.date = session.startTime.slice(0, 10);
    this.onNewBookingDateChange(session.startTime.slice(11, 16));
  }

  bookingsForDay(date: Date): BookingResponse[] {
    const byDay = this.memo('bookingsByDay', [this._bookings], () => {
      const map = new Map<string, BookingResponse[]>();

      for (const booking of this._bookings) {
        if (booking.status === 'CANCELLED') continue;
        const key = this.getDateKey(booking.startTime);
        map.set(key, [...(map.get(key) ?? []), booking]);
      }

      for (const list of map.values()) {
        list.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
      }

      return map;
    });

    return byDay.get(this.getLocalDateKey(date)) ?? [];
  }

  selectCalendarDate(date: Date): void {
    this.calendarDate = new Date(date);
    this.calendarView = 'day';
  }

  selectCalendarBooking(booking: BookingResponse): void {
    this.selectedCalendarBooking = booking;
    this.bookingActionError = '';
    this.bookingActionSuccess = '';
  }

  closeCalendarBooking(): void {
    this.selectedCalendarBooking = null;
  }

  // AVISOS DE LAS ACCIONES
  bookingActionError = '';
  private _actionSuccess = '';
  private actionSuccessTimer: ReturnType<typeof setTimeout> | undefined;

  get bookingActionSuccess(): string {
    return this._actionSuccess;
  }

  /** El aviso de que todo ha ido bien se quita solo. */
  set bookingActionSuccess(message: string) {
    clearTimeout(this.actionSuccessTimer);
    this._actionSuccess = message;
    if (!message) return;
    this.actionSuccessTimer = setTimeout(() => {
      this._actionSuccess = '';
      this.cdr.markForCheck();
    }, 7000);
  }

  processingBookingId: number | null = null;

  readonly navigation: {
    id: AdminSection;
    label: string;
    icon: IconName;
    group: NavGroup;
  }[] = [
    { id: 'resumen', label: 'Resumen', icon: 'home', group: 'dia' },
    { id: 'reservas', label: 'Reservas', icon: 'calendar', group: 'dia' },
    { id: 'socios', label: 'Socios', icon: 'users', group: 'dia' },
    { id: 'clases', label: 'Clases', icon: 'dumbbell', group: 'oferta' },
    { id: 'sesiones', label: 'Sesiones', icon: 'grid', group: 'oferta' },
    { id: 'grupos', label: 'Grupos', icon: 'users', group: 'oferta' },
    { id: 'recomendador', label: 'Rutinas', icon: 'sparkle', group: 'oferta' },
    { id: 'apertura', label: 'Apertura', icon: 'clock', group: 'negocio' },
    { id: 'finanzas', label: 'Finanzas', icon: 'chart', group: 'negocio' },
    { id: 'actividad', label: 'Actividad', icon: 'activity', group: 'negocio' },
    { id: 'cuenta', label: 'Mi cuenta', icon: 'settings', group: 'ajustes' },
  ];

  readonly navGroupLabels: Record<NavGroup, string> = {
    dia: 'Día a día',
    oferta: 'Oferta',
    negocio: 'Negocio',
    ajustes: 'Ajustes',
  };

  /** El menú agrupado (Día a día, Oferta, Negocio, Ajustes). */
  readonly navGroups = (['dia', 'oferta', 'negocio', 'ajustes'] as NavGroup[]).map((group) => ({
    group,
    label: this.navGroupLabels[group],
    items: this.navigation.filter((item) => item.group === group),
  }));

  // ----- Menú lateral plegable (se recuerda en el navegador) -----

  /**
   * En las páginas con mucha información (calendario, horario, grupos, finanzas) el menú
   * empieza plegado en iconos para dejar sitio; en las demás, abierto. Si el admin lo abre
   * o lo pliega a mano, se recuerda para esa página.
   */
  private readonly sideChoices: Partial<Record<AdminSection, boolean>> = this.readSideChoices();

  get sideCollapsed(): boolean {
    return this.sideChoices[this.activeSection] ?? WIDE_SECTIONS.has(this.activeSection);
  }

  toggleSide(): void {
    this.sideChoices[this.activeSection] = !this.sideCollapsed;
    try {
      localStorage.setItem('pulso_admin_side_by_page', JSON.stringify(this.sideChoices));
    } catch {
      // Sin almacenamiento (modo privado): vale para esta visita
    }
  }

  private readSideChoices(): Partial<Record<AdminSection, boolean>> {
    try {
      return JSON.parse(localStorage.getItem('pulso_admin_side_by_page') ?? '{}');
    } catch {
      return {};
    }
  }

  // ----- Búsqueda rápida (Ctrl + K): ir a una sección, hacer una acción o abrir un socio -----

  paletteOpen = false;
  paletteQuery = '';
  paletteIndex = 0;
  readonly isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  openPalette(): void {
    this.paletteOpen = true;
    this.paletteQuery = '';
    this.paletteIndex = 0;
    if (this.clients.length === 0) this.loadClients();
  }

  closePalette(): void {
    this.paletteOpen = false;
  }

  get paletteResults(): PaletteItem[] {
    const q = normalizeText(this.paletteQuery);
    const actions: PaletteItem[] = [
      { kind: 'Acción', label: 'Nueva reserva', icon: 'plus', run: () => this.openNewBookingModal() },
      { kind: 'Acción', label: 'Dar de alta un ' + this.business.lower(this.business.settings().memberTerm), icon: 'user', run: () => { this.selectSection('socios'); this.openNewClientModal(); } },
      { kind: 'Acción', label: 'Crear ' + this.business.lower(this.business.settings().classTerm), icon: 'dumbbell', run: () => { this.selectSection('clases'); this.newClass(); } },
    ];
    const sections: PaletteItem[] = this.navigation.map((item) => ({
      kind: this.navGroupLabels[item.group],
      label: this.navLabel(item),
      icon: item.icon,
      run: () => this.selectSection(item.id),
    }));
    const all = [...sections, ...actions];
    if (!q) return all;
    const members: PaletteItem[] = this.clients
      .filter((c) => normalizeText(c.name + ' ' + (c.email ?? '')).includes(q))
      .slice(0, 6)
      .map((c) => ({ kind: this.business.settings().memberTerm, label: c.name, hint: c.email ?? undefined, icon: 'user' as IconName, run: () => this.openClientById(c.id) }));
    return [...all.filter((item) => normalizeText(item.label).includes(q)), ...members];
  }

  runPalette(item: PaletteItem | undefined): void {
    if (!item) return;
    this.closePalette();
    item.run();
  }

  onPaletteKey(event: KeyboardEvent): void {
    const count = this.paletteResults.length;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.paletteIndex = count ? (this.paletteIndex + 1) % count : 0;
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.paletteIndex = count ? (this.paletteIndex - 1 + count) % count : 0;
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.runPalette(this.paletteResults[this.paletteIndex]);
    }
  }

  @HostListener('document:keydown', ['$event'])
  onGlobalKey(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (this.paletteOpen) this.closePalette();
      else this.openPalette();
      this.cdr.markForCheck();
    }
  }

  /** Nombre del menú con los términos del negocio («WODs», «Atletas»…). */
  navLabel(item: { id: AdminSection; label: string }): string {
    const s = this.business.settings();
    if (item.id === 'clases') return s.classTermPlural;
    if (item.id === 'socios') return s.memberTermPlural;
    return item.label;
  }

  /** Pestañas de la barra inferior del móvil; el resto está en «Más». */
  readonly mobileTabs: AdminSection[] = ['resumen', 'reservas', 'socios', 'finanzas'];

  get mobileNavigation() {
    return this.navigation.filter((item) => this.mobileTabs.includes(item.id));
  }

  get moreNavigation() {
    return this.navigation.filter((item) => !this.mobileTabs.includes(item.id));
  }

  constructor() {
    this.loadBookings();
    this.loadSchedule();
    this.loadWeeklySlots();

    // La sección va en la URL (?s=reservas): recargar o volver atrás la conserva.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const requested = params.get('s') as AdminSection | null;
      const section = requested && SECTIONS.includes(requested) ? requested : 'resumen';
      if (section !== this.activeSection) this.activateSection(section);

      // La ficha de un socio también va en la URL (?s=socios&c=12): atrás vuelve a la lista
      const clientId = section === 'socios' ? Number(params.get('c')) || null : null;
      if (clientId === null) {
        if (this.selectedClient) this.resetClientDetails();
      } else if (this.selectedClient?.id !== clientId) {
        this.pendingClientId = clientId;
        this.openPendingClient();
      }
      this.cdr.markForCheck();
    });
  }

  selectSection(section: AdminSection): void {
    this.closeMobileMenu();
    this.activateSection(section);
    void this.router.navigate([], { queryParams: { s: section === 'resumen' ? null : section } });
  }

  private activateSection(section: AdminSection): void {
    // Al salir de Horario puede haber cambiado lo que se ve en el calendario
    if (this.activeSection === 'apertura') this.loadSchedule();
    this.activeSection = section;
    this.selectedCalendarBooking = null;
    this.bookingActionError = '';
    this.bookingActionSuccess = '';

    if (section !== 'socios') this.resetClientDetails();
    if (section === 'socios') this.loadClients();
    if (section === 'clases') this.loadClasses();
    if (section === 'cuenta') this.loadAccount();
  }

  // GESTIÓN DE SOCIOS

  loadClients(): void {
    if (this.loadingClients) {
      return;
    }

    this.loadingClients = true;
    this.clientsError = '';

    this.gymApi.getAdminClients().pipe(refreshView(this.cdr)).subscribe({
      next: (clients) => {
        this.clients = clients ?? [];
        this.openPendingClient();
        this.loadingClients = false;
      },
      error: (error) => {
        console.error('Error al cargar los socios:', error);

        this.clientsError =
          error.status === 401 || error.status === 403
            ? 'No tienes autorización para consultar los socios. Comprueba tu sesión de administrador.'
            : 'No se han podido cargar los socios. Comprueba que el backend está funcionando e inténtalo de nuevo.';

        this.loadingClients = false;
      },
    });
  }

  private emptyClassForm(): GymClassRequest {
    return {
      name: '',
      description: '',
      category: 'FUERZA',
      categoryName: '',
      format: 'GRUPAL',
      intensity: 3,
      level: 'INTERMEDIO',
      goals: [],
      impact: 'MEDIO',
      stressedZones: [],
      durationMinutes: 50,
    };
  }

  // Opciones del formulario de clase
  readonly categoryOptions = (Object.entries(CATEGORY_LABELS) as [ClassCategory, string][]).filter(([k]) => k !== 'OTRA');
  /** Sugerencias del campo «Tipo»: los de la lista más los que ya ha escrito el admin. */
  get categorySuggestions(): string[] {
    const own = (this.gymClasses ?? []).map((c) => c.categoryLabel).filter((l): l is string => !!l);
    return [...new Set([...this.categoryOptions.map((o) => o[1]), ...own])];
  }
  readonly formatOptions = (['GRUPAL', 'REDUCIDO', 'PERSONAL'] as ClassFormat[]).map((id) => ({
    id,
    label: FORMAT_LABELS[id],
    hint: FORMAT_HINTS[id],
  }));
  readonly levelOptions = Object.entries(LEVEL_LABELS) as [Level, string][];
  readonly goalOptions = Object.entries(GOAL_LABELS) as [Goal, string][];
  readonly impactOptions = Object.entries(IMPACT_LABELS) as [Impact, string][];
  readonly zoneOptions = Object.entries(ZONE_LABELS) as [BodyZone, string][];
  readonly levelLabels = LEVEL_LABELS;
  readonly goalLabels = GOAL_LABELS;

  toggleInList<T>(list: T[], value: T): void {
    const index = list.indexOf(value);
    if (index >= 0) list.splice(index, 1);
    else list.push(value);
  }

  // Recomendador: socio que se está explicando
  recommenderClientId: number | null = null;

  openClientRecommendations(clientId: number): void {
    this.recommenderClientId = clientId;
    this.selectSection('recomendador');
  }

  loadClasses(): void {
    if (this.loadingClasses) return;
    this.loadingClasses = true;
    this.classesError = '';
    this.gymApi.getAdminClasses().pipe(refreshView(this.cdr)).subscribe({
      next: (items) => {
        this.gymClasses = items ?? [];
        this.loadingClasses = false;
        // «Nueva reserva» se abrió antes de tener el catálogo
        if (this.showNewBookingModal && this.newBookingForm.classId === null) {
          this.newBookingForm.classId = this.gymClasses.find((gymClass) => gymClass.active)?.id ?? null;
          this.onNewBookingDateChange();
        }
      },
      error: (error) => {
        this.classesError = error.status === 401 || error.status === 403
          ? 'No tienes permisos para gestionar las clases.'
          : 'No se han podido cargar las clases.';
        this.loadingClasses = false;
      },
    });
  }

  editClass(gymClass: GymClass): void {
    this.editingClassId = gymClass.id;
    this.classForm = {
      name: gymClass.name,
      description: gymClass.description,
      category: gymClass.category,
      categoryName: gymClass.categoryLabel,
      format: gymClass.format ?? 'GRUPAL',
      intensity: gymClass.intensity,
      level: gymClass.level,
      goals: [...(gymClass.goals ?? [])],
      impact: gymClass.impact,
      stressedZones: [...(gymClass.stressedZones ?? [])],
      durationMinutes: gymClass.durationMinutes,
    };
    this.classSuccess = '';
    this.classesError = '';
    this.showClassForm = true;
  }

  newClass(): void {
    this.resetClassForm();
    this.classSuccess = '';
    this.classesError = '';
    this.showClassForm = true;
  }

  resetClassForm(): void {
    this.showClassForm = false;
    this.editingClassId = null;
    this.classForm = this.emptyClassForm();
  }

  saveClass(): void {
    const request: GymClassRequest = {
      name: this.classForm.name.trim(),
      description: this.classForm.description?.trim() || null,
      category: this.classForm.category,
      categoryName: this.classForm.categoryName?.trim() || undefined,
      format: this.classForm.format ?? 'GRUPAL',
      intensity: Number(this.classForm.intensity),
      level: this.classForm.level,
      goals: [...this.classForm.goals],
      impact: this.classForm.impact,
      stressedZones: [...this.classForm.stressedZones],
      durationMinutes: Number(this.classForm.durationMinutes),
    };
    if (!request.name || !Number.isInteger(request.durationMinutes) || request.durationMinutes < 15) {
      this.classesError = 'Revisa el nombre y la duración (mínimo 15 minutos).';
      return;
    }
    if (request.goals.length === 0) {
      this.classesError = 'Marca al menos un objetivo: el recomendador lo necesita.';
      return;
    }
    this.classesError = '';
    const request$ = this.editingClassId === null
      ? this.gymApi.createClass(request)
      : this.gymApi.updateClass(this.editingClassId, request);
    request$.pipe(refreshView(this.cdr)).subscribe({
      next: () => { this.classSuccess = this.editingClassId === null ? 'Clase creada.' : 'Clase actualizada.'; this.resetClassForm(); this.loadClasses(); },
      error: (error) => { this.classesError = error.error?.message ?? 'No se ha podido guardar la clase.'; },
    });
  }

  async deactivateClass(gymClass: GymClass): Promise<void> {
    if (!gymClass.active) return;
    const confirmed = await this.dialogs.confirm({
      title: `¿Desactivar «${gymClass.name}»?`,
      message: 'Dejará de poder reservarse. Puedes reactivarlo cuando quieras.',
      confirmLabel: 'Desactivar',
      danger: true,
    });
    if (!confirmed) return;
    this.gymApi.deactivateClass(gymClass.id).pipe(refreshView(this.cdr)).subscribe({
      next: () => { this.classSuccess = `«${gymClass.name}» se ha desactivado.`; this.loadClasses(); },
      error: (error) => { this.classesError = error.error?.message ?? 'No se ha podido desactivar la clase.'; },
    });
  }

  reactivateClass(gymClass: GymClass): void {
    if (gymClass.active) return;
    this.classesError = '';
    this.classSuccess = '';
    this.gymApi.reactivateClass(gymClass.id).pipe(refreshView(this.cdr)).subscribe({
      next: () => { this.classSuccess = `«${gymClass.name}» vuelve a estar disponible para reservar.`; this.loadClasses(); },
      error: (error) => { this.classesError = error.error?.message ?? 'No se ha podido reactivar la clase.'; },
    });
  }

  // MI CUENTA (ADMINISTRADOR)

  accountName = '';
  accountEmail = '';
  accountPhone = '';
  savingAccount = false;
  accountMessage = '';
  accountError = '';
  passwordForm = { current: '', next: '', confirm: '' };
  savingPassword = false;
  passwordMessage = '';
  passwordError = '';

  private loadAccount(): void {
    const user = this.auth.getUser();
    this.accountName = user?.name ?? '';
    this.accountEmail = user?.email ?? '';
    this.accountPhone = user?.phone ?? '';
    this.accountMessage = '';
    this.accountError = '';
    this.passwordMessage = '';
    this.passwordError = '';
  }

  saveAccount(): void {
    if (this.savingAccount) return;

    const name = this.accountName.trim();
    const email = this.accountEmail.trim().toLowerCase();
    this.accountMessage = '';
    this.accountError = '';

    if (!name) {
      this.accountError = 'El nombre no puede estar vacío.';
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.accountError = 'El correo no tiene un formato válido.';
      return;
    }

    this.savingAccount = true;
    this.gymApi.updateProfile({ name, email, phone: this.accountPhone.trim() || null }).pipe(refreshView(this.cdr)).subscribe({
      next: (response) => {
        this.savingAccount = false;
        this.auth.saveSession({ ...response, nameLocked: false });
        this.accountName = response.name;
        this.accountEmail = response.email ?? '';
        this.accountMessage = 'Tus datos se han guardado.';
      },
      error: (error) => {
        this.savingAccount = false;
        this.accountError = error.error?.message ?? 'No se han podido guardar tus datos.';
      },
    });
  }

  savePassword(): void {
    if (this.savingPassword) return;

    const { current, next, confirm } = this.passwordForm;
    this.passwordMessage = '';
    this.passwordError = '';

    if (!current || !next) {
      this.passwordError = 'Escribe la contraseña actual y la nueva.';
      return;
    }
    if (next.length < 8 || next.length > 72) {
      this.passwordError = 'La nueva contraseña debe tener entre 8 y 72 caracteres.';
      return;
    }
    if (next !== confirm) {
      this.passwordError = 'Las contraseñas nuevas no coinciden.';
      return;
    }

    this.savingPassword = true;
    this.gymApi
      .changePassword({ currentPassword: current, newPassword: next })
      .pipe(refreshView(this.cdr))
      .subscribe({
        next: () => {
          this.savingPassword = false;
          this.passwordForm = { current: '', next: '', confirm: '' };
          this.passwordMessage = 'Contraseña cambiada. La próxima vez entra con la nueva.';
        },
        error: (error) => {
          this.savingPassword = false;
          this.passwordError = error.error?.message ?? 'No se ha podido cambiar la contraseña.';
        },
      });
  }

  loadBookings(): void {
    if (this.loadingBookings) {
      return;
    }

    this.loadingBookings = true;
    this.bookingsError = '';

    this.gymApi.getAllBookings().pipe(refreshView(this.cdr)).subscribe({
      next: (bookings) => {
        this.bookings = [...(bookings ?? [])].sort(
          (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime(),
        );

        this.loadingBookings = false;
      },
      error: (error) => {
        console.error('Error al cargar las reservas del administrador:', error);

        this.bookingsError =
          error.status === 401 || error.status === 403
            ? 'No tienes autorización para consultar las reservas. Comprueba que has iniciado sesión con una cuenta de administrador.'
            : 'No se han podido cargar las reservas. Comprueba que el backend está funcionando e inténtalo de nuevo.';

        this.loadingBookings = false;
      },
    });
  }

  // FILTROS DE RESERVAS

  get filteredBookings(): BookingResponse[] {
    return this.memo('filteredBookings', [this._bookings, this.bookingSearch, this.bookingStatusFilter, this.bookingDateFilter], () => {
      const search = this.bookingSearch.trim().toLocaleLowerCase('es');

      return this.bookings.filter((booking) => {
        const matchesSearch =
          !search ||
          (booking.clientName ?? '').toLocaleLowerCase('es').includes(search) ||
          (booking.className ?? '').toLocaleLowerCase('es').includes(search) ||
          (booking.clientPhone ?? '').includes(search) ||
          (booking.clientEmail ?? '').toLowerCase().includes(search) ||
          String(booking.id).includes(search) ||
          String(booking.clientId).includes(search);

        const matchesStatus =
          this.bookingStatusFilter === 'ALL' ||
          booking.status === this.bookingStatusFilter;

        const matchesDate =
          !this.bookingDateFilter ||
          this.getDateKey(booking.startTime) === this.bookingDateFilter;

        return matchesSearch && matchesStatus && matchesDate;
      });
    });
  }

  // Los listados largos se pintan por tramos
  bookingsShown = PAGE_SIZE;

  showMoreBookings(): void {
    this.bookingsShown += PAGE_SIZE;
  }

  clearBookingFilters(): void {
    this.bookingsShown = PAGE_SIZE;
    this.bookingSearch = '';
    this.bookingStatusFilter = 'ALL';
    this.bookingDateFilter = '';
  }

  // CANCELACIÓN DE RESERVAS

  async cancelBooking(booking: BookingResponse): Promise<void> {
    if (
      this.processingBookingId !== null ||
      booking.status === 'CANCELLED' ||
      booking.status === 'COMPLETED' ||
      booking.status === 'NO_SHOW'
    ) {
      return;
    }

    const confirmed = await this.dialogs.confirm({
      title: `¿Cancelar la reserva de ${booking.clientName}?`,
      message:
        `${this.formatDate(booking.startTime)} a las ${this.formatTime(booking.startTime)}. La plaza quedará libre.`,
      confirmLabel: 'Cancelar reserva',
      cancelLabel: 'Volver',
      danger: true,
    });

    if (!confirmed || this.processingBookingId !== null) {
      return;
    }

    this.processingBookingId = booking.id;
    this.bookingActionError = '';
    this.bookingActionSuccess = '';

    this.gymApi.cancelBooking(booking.id).pipe(refreshView(this.cdr)).subscribe({
      next: (updatedBooking) => {
        this.onBookingUpdated(updatedBooking);

        this.bookingActionSuccess = `La reserva #${booking.id} se ha cancelado correctamente.`;

        this.processingBookingId = null;
      },
      error: (error) => {
        console.error('Error al cancelar la reserva:', error);

        this.bookingActionError =
          error.error?.message ??
          'No se ha podido cancelar la reserva. Puede que ya se haya cancelado o que no tengas permisos suficientes.';

        this.processingBookingId = null;
      },
    });
  }

  // CIERRE DE RESERVAS PASADAS
  //
  // Las reservas quedan confirmadas al momento. Cuando la reserva ya ha empezado,
  // el administrador indica si el socio vino (completada) o no se presentó.
  // Si no hace nada, el backend la completa sola a las 00:00 (al terminar el día),
  // así que solo quedan por cerrar las reservas del día en curso.

  isAwaitingClosure(booking: BookingResponse): boolean {
    return (
      booking.status === 'CONFIRMED' &&
      new Date(booking.startTime).getTime() <= Date.now()
    );
  }

  /**
   * Corregir una reserva ya cerrada: una completada que en realidad fue una falta
   * o una falta marcada por error.
   */
  canCorrect(booking: BookingResponse): boolean {
    return (
      (booking.status === 'COMPLETED' && new Date(booking.startTime).getTime() <= Date.now()) ||
      booking.status === 'NO_SHOW'
    );
  }

  /** Se puede marcar como completada cualquier reserva confirmada de hoy (o anterior). */
  canComplete(booking: BookingResponse): boolean {
    return (
      booking.status === 'CONFIRMED' &&
      this.getDateKey(booking.startTime) <= this.getLocalDateKey(new Date())
    );
  }

  get bookingsToClose(): BookingResponse[] {
    return this.memo('bookingsToClose', [this._bookings, this.minute], () => {
      return this.bookings
        .filter((booking) => this.isAwaitingClosure(booking))
        .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
    });
  }

  /** En el resumen se ven las primeras; «Ver todas» despliega el resto. */
  showAllToClose = false;
  readonly toClosePreview = 6;
  closingAll = false;

  get visibleToClose(): BookingResponse[] {
    return this.showAllToClose ? this.bookingsToClose : this.bookingsToClose.slice(0, this.toClosePreview);
  }

  /** La próxima sesión de hoy (para la tira de cifras del resumen). */
  get nextTodaySession(): AgendaSession | null {
    const key = this.nextTodaySessionKey;
    return key ? (this.todaySessions.find((item) => item.key === key) ?? null) : null;
  }

  /**
   * Pasar lista rápido: marca como completadas todas las reservas por cerrar de una vez.
   * Las faltas se marcan antes, una a una.
   */
  async completeAllToClose(): Promise<void> {
    const pending = this.bookingsToClose.filter((booking) => this.canComplete(booking));
    if (pending.length === 0 || this.closingAll) return;
    const confirmed = await this.dialogs.confirm({
      title: `¿Marcar las ${pending.length} como completadas?`,
      message: 'Úsalo cuando ya hayas pasado lista: si alguien no vino, márcalo antes como «No se presentó».',
      confirmLabel: `Completar ${pending.length}`,
      cancelLabel: 'Volver',
    });
    if (!confirmed) return;
    this.closingAll = true;
    this.bookingActionError = '';
    this.bookingActionSuccess = '';
    from(pending)
      .pipe(
        mergeMap((booking) => this.gymApi.completeBooking(booking.id).pipe(catchError(() => of(null))), 4),
        toArray(),
        refreshView(this.cdr),
      )
      .subscribe((results) => {
        const done = results.filter((item): item is BookingResponse => item !== null);
        done.forEach((item) => this.onBookingUpdated(item));
        const failed = pending.length - done.length;
        if (failed > 0) this.bookingActionError = `Se han completado ${done.length}; ${failed} no se han podido cerrar.`;
        else this.bookingActionSuccess = `${done.length} reservas marcadas como completadas.`;
        this.closingAll = false;
        this.showAllToClose = false;
      });
  }

  async closeBooking(booking: BookingResponse, result: 'COMPLETED' | 'NO_SHOW'): Promise<void> {
    const correction = this.canCorrect(booking);
    const allowed =
      correction || (result === 'COMPLETED' ? this.canComplete(booking) : this.isAwaitingClosure(booking));

    if (this.processingBookingId !== null || !allowed) {
      return;
    }

    if (correction && result === 'COMPLETED') {
      const confirmed = await this.dialogs.confirm({
        title: `¿${booking.clientName} sí vino?`,
        message: 'Se quita la falta. Si por ella pagaba por adelantado, deja de hacerlo.',
        confirmLabel: 'Quitar la falta',
        cancelLabel: 'Volver',
      });
      if (!confirmed || this.processingBookingId !== null) return;
    }

    if (result === 'NO_SHOW') {
      const confirmed = await this.dialogs.confirm({
        title: `¿${booking.clientName} no se presentó?`,
        message:
          `Reserva del ${this.formatDate(booking.startTime)} a las ${this.formatTime(booking.startTime)}.` +
          (correction ? ' Aunque salga como completada, cuenta como falta: se quita su cobro.' : '') +
          '',
        confirmLabel: 'No se presentó',
        cancelLabel: 'Volver',
        danger: true,
      });
      if (!confirmed || this.processingBookingId !== null) return;
    }

    this.processingBookingId = booking.id;
    this.bookingActionError = '';
    this.bookingActionSuccess = '';

    const request$ =
      result === 'COMPLETED'
        ? this.gymApi.completeBooking(booking.id)
        : this.gymApi.markNoShow(booking.id);

    request$.pipe(refreshView(this.cdr)).subscribe({
      next: (updated) => {
        this.onBookingUpdated(updated);
        this.bookingActionSuccess =
          booking.status === 'NO_SHOW'
            ? `Falta quitada a ${booking.clientName}.`
            : booking.status === 'COMPLETED'
              ? `Falta anotada a ${booking.clientName}: la reserva cuenta como no presentada.`
              : result === 'COMPLETED'
                ? `La reserva #${booking.id} se ha marcado como completada.`
                : `La reserva #${booking.id} se ha marcado como no presentada.`;
        this.processingBookingId = null;
        if (result === 'NO_SHOW') void this.suggestBlockAfterNoShows(updated);
        if (result === 'NO_SHOW' || booking.status === 'NO_SHOW') this.refreshClient(updated.clientId);
      },
      error: (error) => {
        this.bookingActionError = error.error?.message ?? 'No se ha podido cerrar la reserva.';
        this.processingBookingId = null;
      },
    });
  }

  // CONTROL DE NO PRESENTADOS

  /** A partir de este número de reservas sin presentarse se propone bloquear al socio. */
  readonly noShowBlockThreshold = 3;

  /** Reservas en las que cada socio no se presentó (según las reservas cargadas). */
  get noShowsByClient(): Map<number, number> {
    return this.memo('noShowsByClient', [this._bookings], () => {
      const counts = new Map<number, number>();
      for (const booking of this.bookings) {
        if (booking.status === 'NO_SHOW') {
          counts.set(booking.clientId, (counts.get(booking.clientId) ?? 0) + 1);
        }
      }
      return counts;
    });
  }

  noShowsFor(clientId: number): number {
    return this.noShowsByClient.get(clientId) ?? 0;
  }

  /** Para la ficha de socio: el dato del servidor o, si no, el de las reservas cargadas. */
  clientNoShows(client: AdminClient): number {
    return Math.max(client.noShowCount ?? 0, this.noShowsFor(client.id));
  }

  private async suggestBlockAfterNoShows(booking: BookingResponse): Promise<void> {
    const count = this.noShowsFor(booking.clientId);
    const client = this.clients.find((c) => c.id === booking.clientId);
    if (count < this.noShowBlockThreshold || client?.blocked) return;

    const block = await this.dialogs.confirm({
      title: `${booking.clientName} ya lleva ${count} reservas sin presentarse`,
      message: '¿Quieres bloquearlo? No podrá reservar por la web hasta que lo desbloquees (desde Socios).',
      confirmLabel: 'Bloquear',
      cancelLabel: 'Ahora no',
      danger: true,
    });
    if (!block) return;

    this.gymApi
      .setAdminClientBlocked(booking.clientId, true)
      .pipe(refreshView(this.cdr))
      .subscribe({
        next: (updated) => {
          this.clients = this.clients.map((c) => (c.id === updated.id ? updated : c));
          this.bookingActionSuccess = `${updated.name} está bloqueado por no presentarse a ${count} reservas.`;
        },
        error: (error) => {
          this.bookingActionError = error.error?.message ?? 'No se ha podido bloquear al socio.';
        },
      });
  }

  // CAMBIAR LA HORA DE UNA RESERVA

  reschedulingBooking: BookingResponse | null = null;

  onRescheduled(updated: BookingResponse): void {
    this.reschedulingBooking = null;
    this.onBookingUpdated(updated);
    this.bookingActionError = '';
    this.bookingActionSuccess = `Reserva #${updated.id} movida al ${this.formatDate(updated.startTime)} a las ${this.formatTime(updated.startTime)}. `;
  }

  // Sustituye una reserva actualizada sin volver a descargar todo el listado.
  onBookingUpdated(updated: BookingResponse): void {
    this.bookings = this.bookings.map((item) =>
      item.id === updated.id ? { ...item, ...updated } : item,
    );

    if (this.selectedCalendarBooking?.id === updated.id) {
      this.selectedCalendarBooking = { ...this.selectedCalendarBooking, ...updated };
    }

    this.clientBookings = this.clientBookings.map((item) =>
      item.id === updated.id ? { ...item, ...updated } : item,
    );
  }

  // GESTIÓN DE SOCIOS: NOMBRE, BLOQUEO Y ELIMINACIÓN

  processingClientId: number | null = null;

  /** Socios a los que se puede reservar reserva (los bloqueados no). */
  get bookableClients(): AdminClient[] {
    return this.memo('bookableClients', [this.clients], () => this.clients.filter((c) => !c.blocked));
  }

  async renameClient(client: AdminClient): Promise<void> {
    if (this.processingClientId !== null) return;

    const name = (
      await this.dialogs.prompt({
        title: 'Editar nombre',
        message: 'Después el socio ya no podrá cambiarlo desde su cuenta.',
        label: 'Nombre completo',
        value: client.name,
        maxLength: 100,
        confirmLabel: 'Guardar nombre',
      })
    )?.trim();

    if (!name || name === client.name) return;
    if (name.length > 100) {
      this.bookingActionError = 'El nombre no puede superar los 100 caracteres.';
      return;
    }

    this.runClientAction(client, this.gymApi.renameAdminClient(client.id, name), (updated) =>
      `El nombre se ha cambiado a «${updated.name}». El socio ya no podrá modificarlo.`,
    );
  }

  async toggleClientBlocked(client: AdminClient): Promise<void> {
    if (this.processingClientId !== null) return;

    const block = !client.blocked;
    const confirmed = await this.dialogs.confirm({
      title: `¿${block ? 'Bloquear' : 'Desbloquear'} a ${client.name}?`,
      message: block
        ? 'No podrá iniciar sesión ni reservar reservas hasta que lo desbloquees. Sus reservas ya reservadas se mantienen.'
        : 'Podrá volver a iniciar sesión y reservar.',
      confirmLabel: block ? 'Bloquear' : 'Desbloquear',
      danger: block,
    });
    if (!confirmed) return;

    this.runClientAction(client, this.gymApi.setAdminClientBlocked(client.id, block), (updated) =>
      block ? `${updated.name} está bloqueado.` : `${updated.name} se ha desbloqueado.`,
    );
  }

  async deleteClient(client: AdminClient): Promise<void> {
    if (this.processingClientId !== null) return;

    const confirmed = await this.dialogs.confirm({
      title: `¿Eliminar a ${client.name}?`,
      message:
        `Se borrarán su nombre, correo (${client.email}), teléfono y contraseña, y se cancelarán sus reservas futuras. ` +
        'Las reservas pasadas se conservan de forma anónima para la contabilidad.\n\nNo se puede deshacer.',
      confirmLabel: 'Eliminar socio',
      danger: true,
    });
    if (!confirmed) return;

    this.processingClientId = client.id;
    this.bookingActionError = '';
    this.bookingActionSuccess = '';

    this.gymApi.deleteAdminClient(client.id).pipe(refreshView(this.cdr)).subscribe({
      next: ({ cancelledBookings }) => {
        this.processingClientId = null;
        this.clients = this.clients.filter((c) => c.id !== client.id);
        if (this.selectedClient?.id === client.id) this.closeClientDetails();
        this.bookingActionSuccess =
          `${client.name} se ha eliminado.` +
          (cancelledBookings > 0
            ? ` Se han cancelado ${cancelledBookings} reservas futuras.`
            : '');
        if (cancelledBookings > 0) this.loadBookings();
      },
      error: (error) => {
        this.processingClientId = null;
        this.bookingActionError = error.error?.message ?? 'No se ha podido eliminar el socio.';
      },
    });
  }

  private runClientAction(
    client: AdminClient,
    request: Observable<AdminClient>,
    successMessage: (updated: AdminClient) => string,
  ): void {
    this.processingClientId = client.id;
    this.bookingActionError = '';
    this.bookingActionSuccess = '';

    request.pipe(refreshView(this.cdr)).subscribe({
      next: (updated) => {
        this.processingClientId = null;
        this.clients = this.clients.map((c) => (c.id === updated.id ? updated : c));
        if (this.selectedClient?.id === updated.id) this.selectedClient = updated;
        this.bookingActionSuccess = successMessage(updated);
      },
      error: (error) => {
        this.processingClientId = null;
        this.bookingActionError = error.error?.message ?? 'No se ha podido actualizar el socio.';
      },
    });
  }

  /** Vuelve a pedir un socio (faltas) tras cambiarle algo. */
  private refreshClient(clientId: number): void {
    this.gymApi.getAdminClient(clientId).pipe(refreshView(this.cdr)).subscribe({
      next: (client) => {
        this.clients = this.clients.map((c) => (c.id === client.id ? client : c));
        if (this.selectedClient?.id === client.id) this.selectedClient = client;
      },
      error: () => undefined,
    });
  }

  // FICHA DE SOCIO E HISTORIAL

  /** Desde la ventana «¿A qué reserva no vino?» */
  markNoShowFromPicker(booking: BookingResponse): void {
    this.showNoShowPicker = false;
    void this.closeBooking(booking, 'NO_SHOW');
  }

  /** Abre la ficha y la pone en la URL. */
  private currentMonth(): string {
    return new Date().toISOString().slice(0, 7);
  }

  private loadClientPlan(client: AdminClient): void {
    this.clientFee = null;
    this.planMessage = '';
    if (this.plans.length === 0) {
      this.gymApi.getPlans().pipe(refreshView(this.cdr)).subscribe({ next: (plans) => (this.plans = plans) });
    }
    this.gymApi
      .getMonthFees(this.currentMonth())
      .pipe(refreshView(this.cdr))
      .subscribe({
        next: (month) => {
          if (this.selectedClient?.id === client.id) this.clientFee = month.rows.find((r) => r.userId === client.id) ?? null;
        },
      });
  }

  changeClientPlan(client: AdminClient, plan: MembershipPlanId): void {
    if (this.savingPlan || plan === client.plan) return;
    this.savingPlan = true;
    this.gymApi
      .changePlan(client.id, plan)
      .pipe(refreshView(this.cdr))
      .subscribe({
        next: (info) => {
          const updated = { ...client, plan: info.id, planLabel: info.label };
          this.clients = this.clients.map((c) => (c.id === client.id ? updated : c));
          this.selectedClient = updated;
          this.planMessage = `Ahora tiene el plan ${info.label}.`;
          this.savingPlan = false;
          this.loadClientPlan(updated);
        },
        error: (error) => {
          this.planMessage = error.error?.message ?? 'No se ha podido cambiar el plan.';
          this.savingPlan = false;
        },
      });
  }

  registerClientFee(client: AdminClient, method: FeeMethod): void {
    if (this.savingPlan) return;
    this.savingPlan = true;
    this.gymApi
      .registerFee(client.id, this.currentMonth(), method)
      .pipe(refreshView(this.cdr))
      .subscribe({
        next: (fee) => {
          this.planMessage = `Cuota de este mes cobrada (${FEE_METHOD_LABELS[fee.paymentMethod].toLowerCase()}).`;
          this.savingPlan = false;
          this.loadClientPlan(client);
        },
        error: (error) => {
          this.planMessage = error.error?.message ?? 'No se ha podido cobrar la cuota.';
          this.savingPlan = false;
        },
      });
  }

  openClientDetails(client: AdminClient): void {
    this.showClient(client);
    void this.router.navigate([], { queryParams: { s: 'socios', c: client.id } });
  }

  /** Desde otra sección (el detalle de una reserva): la ficha del socio. */
  openClientById(clientId: number): void {
    this.selectedCalendarBooking = null;
    void this.router.navigate([], { queryParams: { s: 'socios', c: clientId } });
  }

  private openPendingClient(): void {
    if (this.pendingClientId === null || this.clients.length === 0) return;
    const client = this.clients.find((c) => c.id === this.pendingClientId);
    this.pendingClientId = null;
    if (client) this.showClient(client);
    else void this.router.navigate([], { queryParams: { s: 'socios' } });
  }

  private showClient(client: AdminClient): void {
    if (this.selectedClient?.id !== client.id) {
      this.clientTab = 'upcoming';
      this.showNoShowPicker = false;
      this.noShowPickerShown = 8;
      window.scrollTo({ top: 0 });
    }
    this.selectedClient = client;
    this.loadClientPlan(client);
    this.loadingClientBookings = true;
    this.clientBookingsError = false;
    this.showAllHistory = false;
    this.clientBookings = [];
    this.bookingActionError = '';
    this.bookingActionSuccess = '';
    this.gymApi.getAdminClientBookings(client.id).pipe(refreshView(this.cdr)).subscribe({
      next: (res) => {
        // Se puede haber abierto otra ficha mientras tanto
        if (this.selectedClient?.id !== client.id) return;
        this.clientBookings = res ?? [];
        this.loadingClientBookings = false;
      },
      error: (err) => {
        console.error('Error al cargar historial del socio:', err);
        if (this.selectedClient?.id !== client.id) return;
        this.clientBookingsError = true;
        this.loadingClientBookings = false;
      },
    });
  }

  /** Lo importante de un socio, a partir de todas sus reservas. */
  get clientSummary() {
    return this.memo('clientSummary', [this.clientBookings, this.minute], () => {
      const now = Date.now();
      const items = [...this.clientBookings].sort((a, b) => b.startTime.localeCompare(a.startTime));
      const upcoming = items
        .filter((item) => this.isActive(item) && new Date(item.endTime).getTime() > now)
        .reverse();
      const done = items.filter((item) => item.status === 'COMPLETED');

      const gymClasses = new Map<string, number>();
      for (const item of done) {
        const supplement = item.coach ?? '';
        const name = item.className + (supplement ? ` + ${supplement}` : '');
        gymClasses.set(name, (gymClasses.get(name) ?? 0) + 1);
      }

      const first = done[done.length - 1];
      const days = first ? (new Date(done[0].startTime).getTime() - new Date(first.startTime).getTime()) / 86_400_000 : 0;

      return {
        upcoming,
        past: items.filter((item) => !upcoming.includes(item)),
        noShowList: items.filter((item) => item.status === 'NO_SHOW'),
        // Reservas ya empezadas que se pueden marcar como falta (las de hoy sin cerrar o completadas)
        noShowCandidates: items.filter(
          (item) =>
            new Date(item.startTime).getTime() <= now &&
            (item.status === 'COMPLETED' || item.status === 'CONFIRMED'),
        ),
        lastVisit: done[0]?.startTime ?? '',
        visits: done.length,
        noShows: items.filter((item) => item.status === 'NO_SHOW').length,
        // Con tres visitas ya se ve una costumbre
        every: done.length >= 3 ? Math.round(days / (done.length - 1)) : 0,
        usual: done.length >= 3 ? [...gymClasses.entries()].sort((a, b) => b[1] - a[1])[0][0] : '',
      };
    });
  }

  /** Vuelve a la lista de socios. */
  closeClientDetails(): void {
    this.resetClientDetails();
    void this.router.navigate([], { queryParams: { s: 'socios' } });
  }

  private resetClientDetails(): void {
    this.selectedClient = null;
    this.clientBookings = [];
    this.pendingClientId = null;
  }

  // NUEVA RESERVA PRESENCIAL (ADMIN)

  /** Desde una ficha, con el socio ya elegido. */
  openNewBookingModal(clientId: number | null = null): void {
    if (this.clients.length === 0) {
      this.loadClients();
    }
    if (this.gymClasses.length === 0) {
      this.loadClasses();
    }
    const today = this.getLocalDateKey(new Date());
    this.newBookingForm = {
      // Si no viene de una ficha se elige a mano: con uno ya puesto es fácil equivocarse
      clientId,
      classId: this.gymClasses.find((gymClass) => gymClass.active)?.id ?? null,
      date: today,
      time: '',
      notes: '',
      privateSession: false,
    };
    this.newBookingError = '';
    this.newBookingSuccess = '';
    this.showNewBookingModal = true;
    this.onNewBookingDateChange();
  }

  // ALTA PRESENCIAL DE SOCIO

  openNewClientModal(fromBooking = false): void {
    this.newClientForBooking = fromBooking;
    this.newClientForm = { name: '', email: '', phone: '' };
    this.newClientError = '';
    this.showNewClientModal = true;
  }

  closeNewClientModal(): void {
    this.showNewClientModal = false;
    this.newClientError = '';
  }

  submitNewClient(): void {
    const name = this.newClientForm.name.trim();
    const email = this.newClientForm.email.trim().toLowerCase();
    const phone = this.newClientForm.phone.trim() || null;

    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.newClientError = 'Indica el nombre completo y un correo válido.';
      return;
    }

    this.creatingClient = true;
    this.newClientError = '';

    this.gymApi
      .createInPersonClient(name, email, phone)
      .pipe(refreshView(this.cdr))
      .subscribe({
        next: (client) => {
          this.creatingClient = false;
          this.clients = [...this.clients, client].sort((a, b) => a.name.localeCompare(b.name, 'es'));

          if (this.newClientForBooking) {
            this.newBookingForm.clientId = client.id;
          }

          this.bookingActionSuccess =
            `${client.name} se ha dado de alta. Para activar su cuenta, que entre en la web ` +
            `en «Activa tu cuenta» con su correo (${client.email}).`;
          this.closeNewClientModal();
        },
        error: (error) => {
          this.creatingClient = false;
          this.newClientError =
            error.status === 409
              ? 'Ya existe un socio con este correo: búscalo en la lista.'
              : error.status === 404 || error.status === 405
                ? 'El servidor no reconoce esta acción: reinicia el backend para cargar la última versión.'
                : error.status === 0
                  ? 'No se ha podido conectar con el servidor.'
                  : (error.error?.message ??
                    `No se ha podido dar de alta al socio (error ${error.status}).`);
        },
      });
  }

  registrationSourceLabel(client: AdminClient): string {
    return { WEB: 'Web', IN_PERSON: 'Presencial' }[client.registrationSource];
  }

  closeNewBookingModal(): void {
    this.showNewBookingModal = false;
    this.newBookingError = '';
    this.newBookingSuccess = '';
  }

  onNewBookingDateChange(preferredTime?: string): void {
    if (!this.newBookingForm.date || !this.newBookingForm.classId) {
      this.availableSlotsForDate = [];
      return;
    }
    const date = this.newBookingForm.date;
    const classId = Number(this.newBookingForm.classId);
    this.loadingSlots = true;
    this.newBookingForm.time = '';
    this.availableSlotsForDate = [];
    this.privateCoachByTime = {};

    if (this.newBookingForm.privateSession) {
      // Horas en las que algún monitor de esa actividad está libre (igual que las ve el socio)
      this.gymApi
        .getPrivateFreeTimes(classId, date)
        .pipe(refreshView(this.cdr))
        .subscribe({
          next: (times) => {
            if (date !== this.newBookingForm.date || classId !== Number(this.newBookingForm.classId) || !this.newBookingForm.privateSession) return;
            this.availableSlotsForDate = times.map((t) => t.time.slice(0, 5));
            this.privateCoachByTime = Object.fromEntries(times.map((t) => [t.time.slice(0, 5), t.coach]));
            this.newBookingForm.time = '';
            this.loadingSlots = false;
          },
          error: () => {
            if (date === this.newBookingForm.date) this.loadingSlots = false;
          },
        });
      return;
    }

    // Sesiones de esa clase ese día con plazas libres (igual que las ve el socio)
    this.gymApi
      .getSessions(date, date)
      .pipe(refreshView(this.cdr))
      .subscribe({
        next: (sessions: ClassSession[]) => {
          if (date !== this.newBookingForm.date || classId !== Number(this.newBookingForm.classId) || this.newBookingForm.privateSession) return;
          this.availableSlotsForDate = sessions
            .filter((s) => s.classId === classId && s.free > 0 && !s.suspended)
            .map((s) => s.startTime.slice(11, 16));
          this.newBookingForm.time =
            preferredTime && this.availableSlotsForDate.includes(preferredTime) ? preferredTime : (this.availableSlotsForDate[0] ?? '');
          this.loadingSlots = false;
        },
        error: () => {
          if (date === this.newBookingForm.date) this.loadingSlots = false;
        },
      });
  }

  submitNewBooking(): void {
    const { clientId, classId, date, time, notes, privateSession } =
      this.newBookingForm;
    if (!clientId || !classId || !date || !time) {
      this.newBookingError = 'Por favor, completa socio, clase, día y sesión.';
      return;
    }

    this.submittingNewBooking = true;
    this.newBookingError = '';

    const startTimeIso = `${date}T${time}:00`;
    const payload: CreateAdminBookingRequest = {
      clientId: Number(clientId),
      classId: Number(classId),
      startTime: startTimeIso,
      notes: notes.trim() || undefined,
    };

    const request = privateSession ? this.gymApi.createAdminPrivateBooking(payload) : this.gymApi.createAdminBooking(payload);
    request.pipe(refreshView(this.cdr)).subscribe({
      next: (created) => {
        this.submittingNewBooking = false;
        this.bookings = [...this.bookings, created].sort(
          (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime(),
        );
        if (this.selectedClient?.id === created.clientId) {
          this.clientBookings = [...this.clientBookings, created];
        }
        this.bookingActionSuccess = created.privateSession
          ? `Clase particular #${created.id} para ${created.clientName} con ${created.coach}.`
          : `Reserva #${created.id} creada para ${created.clientName}.`;
        this.closeNewBookingModal();
      },
      error: (err) => {
        this.submittingNewBooking = false;
        this.newBookingError =
          err.error?.message ?? 'No se ha podido crear la reserva presencial.';
      },
    });
  }

  // AUXILIARES DE FECHA

  /** «2 sept 2026» */
  shortDate(dateTime: string): string {
    return FMT_SHORT_DATE.format(new Date(dateTime));
  }

  getDayNumber(dateTime: string): string {
    const parts = dateTime.substring(0, 10).split('-');
    return parts.length === 3 ? parts[2] : '';
  }

  getMonthShort(dateTime: string): string {
    const parts = dateTime.substring(0, 10).split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return '';
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    return FMT_MONTH.format(date)
      .toUpperCase()
      .replace('.', '');
  }

  getWeekdayShort(dateTime: string): string {
    const parts = dateTime.substring(0, 10).split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return '';
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    return FMT_WEEKDAY.format(date)
      .toUpperCase()
      .replace('.', '');
  }

  // Botón de cerrar de cada ventana (se pasan a la plantilla común del botón)
  readonly closeDetail = () => this.closeCalendarBooking();
  readonly closeClass = () => this.resetClassForm();
  readonly closeNewBooking = () => this.closeNewBookingModal();
  readonly closeNewClient = () => this.closeNewClientModal();

  // CONTROL MENÚ MÓVIL

  toggleMobileMenu(): void {
    this.mobileMenuOpen = !this.mobileMenuOpen;
  }

  closeMobileMenu(): void {
    this.mobileMenuOpen = false;
  }

  // FECHAS

  getDateKey(dateTime: string): string {
    return dateTime.substring(0, 10);
  }

  getLocalDateKey(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
  }

  // ESTADÍSTICAS (basadas en reservas COMPLETADAS)

  get periodLabel(): string {
    return PERIOD_LABELS[this.statisticsPeriod];
  }

  private recomputeStatistics(): void {
    const range = periodRange(this.statisticsPeriod);
    const buckets = periodBuckets(this.statisticsPeriod, range).map((bucket) => ({
      ...bucket,
      bookings: 0,
      members: new Set<number>(),
    }));

    this.periodBookings = this._bookings.filter((booking) =>
      isInRange(booking, range),
    );

    for (const booking of this.periodBookings) {
      if (booking.status !== 'COMPLETED') {
        continue;
      }

      const time = new Date(booking.startTime).getTime();
      const bucket = buckets.find((item) => time >= item.start && time < item.end);

      if (bucket) {
        bucket.bookings++;
        bucket.members.add(booking.clientId);
      }
    }

    this.chartData = buckets.map((bucket) => ({
      label: bucket.label,
      bookings: bucket.bookings,
      members: bucket.members.size,
    }));
    this.maxChartBookings = Math.max(1, ...this.chartData.map((item) => item.bookings));
    this.maxChartMembers = Math.max(1, ...this.chartData.map((item) => item.members));
  }

  get todayBookings(): BookingResponse[] {
    return this.memo('todayBookings', [this._bookings, this.minute], () => {
      const today = this.getLocalDateKey(new Date());

      return this.bookings.filter(
        (booking) =>
          this.getDateKey(booking.startTime) === today && booking.status !== 'CANCELLED',
      );
    });
  }

  /** Agenda de hoy por horas; las no presentadas también, para ver el día entero. */
  get todayLabel(): string {
    return FMT_TODAY.format(new Date());
  }


  /** Próximas reservas a partir de mañana (las de hoy ya salen en la agenda del día). */
  /** Asistencias, faltas y valoración media de cada clase (con las reservas cargadas, últimos 13 meses). */
  get classStats(): Map<number, { attended: number; noShows: number; ratingAvg: number | null; ratings: number }> {
    return this.memo('classStats', [this._bookings], () => {
      const stats = new Map<number, { attended: number; noShows: number; ratingSum: number; ratings: number }>();
      for (const item of this.bookings) {
        const entry = stats.get(item.classId) ?? { attended: 0, noShows: 0, ratingSum: 0, ratings: 0 };
        if (item.status === 'COMPLETED') entry.attended++;
        if (item.status === 'NO_SHOW') entry.noShows++;
        if (item.rating) {
          entry.ratingSum += item.rating;
          entry.ratings++;
        }
        stats.set(item.classId, entry);
      }
      return new Map(
        [...stats].map(([id, e]) => [id, { attended: e.attended, noShows: e.noShows, ratings: e.ratings, ratingAvg: e.ratings ? e.ratingSum / e.ratings : null }]),
      );
    });
  }

  /** Agenda de hoy agrupada por sesión: una fila por clase y hora. */
  get todaySessions(): AgendaSession[] {
    return this.memo('todaySessions', [this.todayBookings], () => groupBySession(this.todayBookings));
  }

  /** La próxima sesión de hoy que aún no ha empezado. */
  get nextTodaySessionKey(): string | null {
    const now = Date.now();
    return this.todaySessions.find((item) => item.active > 0 && new Date(item.startTime).getTime() > now)?.key ?? null;
  }

  /** Próximos días, también por sesión (las 5 primeras). */
  get laterSessions(): AgendaSession[] {
    return this.memo('laterSessions', [this._bookings, this.minute], () => {
      const today = this.getLocalDateKey(new Date());
      const upcoming = this.bookings.filter(
        (item) =>
          this.getDateKey(item.startTime) > today && item.status === 'CONFIRMED',
      );
      return groupBySession(upcoming).slice(0, 5);
    });
  }

  /** «Rocío, Raúl, Mateo y 5 más». */
  sessionNames(session: AgendaSession): string {
    const names = session.members.map((item) => item.clientName.split(' ')[0]);
    return names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} y ${names.length - 3} más`;
  }

  isActive(booking: BookingResponse): boolean {
    return booking.status === 'CONFIRMED';
  }

  /** Etiquetas del eje del mes: solo algunos días, para que se lean. */
  showChartLabel(index: number): boolean {
    return this.chartData.length <= 12 || index === 0 || (index + 1) % 5 === 0;
  }

  get toCloseCount(): number {
    return this.bookingsToClose.length;
  }

  get noShowBookings(): number {
    return this.memo('noShowBookings', [this._bookings], () => {
      return this.bookings.filter((booking) => booking.status === 'NO_SHOW').length;
    });
  }

  get confirmedBookings(): number {
    return this.memo('confirmedBookings', [this._bookings], () => {
      return this.bookings.filter((booking) => booking.status === 'CONFIRMED').length;
    });
  }

  get cancelledBookings(): number {
    return this.memo('cancelledBookings', [this._bookings], () => {
      return this.bookings.filter((booking) => booking.status === 'CANCELLED').length;
    });
  }

  get completedBookings(): number {
    return this.memo('completedBookings', [this._bookings], () => {
      return this.bookings.filter((booking) => booking.status === 'COMPLETED').length;
    });
  }

  get periodTotalBookings(): number {
    return this.memo('periodTotalBookings', [this.periodBookings], () => {
      return this.periodBookings.length;
    });
  }

  get periodCompletedBookings(): number {
    return this.memo('periodCompletedBookings', [this.periodBookings], () => {
      return this.periodBookings.filter((booking) => booking.status === 'COMPLETED')
        .length;
    });
  }

  get periodCancelledBookings(): number {
    return this.memo('periodCancelledBookings', [this.periodBookings], () => {
      return this.periodBookings.filter((booking) => booking.status === 'CANCELLED')
        .length;
    });
  }

  /** Socios distintos que vinieron al menos a una clase en el periodo. */
  get periodActiveMembers(): number {
    return this.memo('periodActiveMembers', [this.periodBookings], () =>
      new Set(this.periodBookings.filter((a) => a.status === 'COMPLETED').map((a) => a.clientId)).size,
    );
  }

  get periodClassesPerMember(): number {
    return this.periodActiveMembers ? this.periodCompletedBookings / this.periodActiveMembers : 0;
  }

  get periodNoShowRate(): number {
    return this.memo('periodNoShowRate', [this.periodBookings], () => {
      const closed = this.periodBookings.filter((a) => a.status === 'COMPLETED' || a.status === 'NO_SHOW');
      return closed.length ? (closed.filter((a) => a.status === 'NO_SHOW').length / closed.length) * 100 : 0;
    });
  }

  get periodCancellationRate(): number {
    return this.memo('periodCancellationRate', [this.periodBookings], () => {
      return this.periodTotalBookings > 0
        ? (this.periodCancelledBookings / this.periodTotalBookings) * 100
        : 0;
    });
  }

  // FORMATO

  formatDate(dateTime: string): string {
    const parts = this.getDateKey(dateTime).split('-').map(Number);

    if (parts.length !== 3 || parts.some(Number.isNaN)) {
      return dateTime;
    }

    const [year, month, day] = parts;

    return FMT_DATE.format(new Date(year, month - 1, day));
  }

  formatTime(dateTime: string): string {
    const timePart = dateTime.substring(11, 16);
    return /^\d{2}:\d{2}$/.test(timePart) ? timePart : dateTime;
  }

  formatPrice(price: number): string {
    const amount = Number(price);

    return FMT_EUR.format(Number.isFinite(amount) ? amount : 0);
  }

  getStatusLabel(status: string, lateCancellation = false, cancelledByGym = false): string {
    if (status === 'CANCELLED' && cancelledByGym) {
      return 'Suspendida por el gimnasio';
    }
    if (status === 'CANCELLED' && lateCancellation) {
      return 'Cancelada tarde';
    }
    const labels: Record<string, string> = {
      CONFIRMED: 'Confirmada',
      CANCELLED: 'Cancelada',
      COMPLETED: 'Completada',
      NO_SHOW: 'No presentado',
    };

    return labels[status] ?? status;
  }

  logout(): void {
    this.auth.logout();
    void this.router.navigate(['/login']);
  }
}

/** «10:45» o «10:45:00» en minutos desde medianoche. */
function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

/** Una sesión de la agenda del resumen con los socios apuntados. */
/** Una sesión del calendario: clase, hora, aforo y quién ha reservado. */
type CalendarView = 'day' | 'week' | 'month' | 'year' | 'list';

/** Un día en la vista de mes o de año. */
interface CalMonthDay {
  date: Date;
  key: string;
  inMonth: boolean;
  bookings: number;
  sessions: number;
  groups: string[];
}

interface CalSession {
  key: string;
  classId: number;
  className: string;
  startTime: string;
  endTime: string;
  coach: string | null;
  room: string | null;
  capacity: number | null;
  format: ClassFormat;
  members: BookingResponse[];
  confirmed: number;
  completed: number;
  noShow: number;
  toClose: number;
  /** Grupos de entreno con plazas en esta sesión. */
  groups: string[];
  /** Columna dentro del día cuando hay varias a la vez, y cuántas hay. */
  lane: number;
  lanes: number;
}

interface AgendaSession {
  key: string;
  startTime: string;
  className: string;
  coach: string | null;
  members: BookingResponse[];
  /** Reservas aún vivas (pendientes o confirmadas). */
  active: number;
}

function groupBySession(items: BookingResponse[]): AgendaSession[] {
  const groups = new Map<string, AgendaSession>();
  for (const item of items) {
    const key = `${item.classId}|${item.startTime.slice(0, 16)}`;
    let group = groups.get(key);
    if (!group) {
      group = { key, startTime: item.startTime, className: item.className, coach: item.coach ?? null, members: [], active: 0 };
      groups.set(key, group);
    }
    group.members.push(item);
    if (item.status === 'CONFIRMED') group.active++;
  }
  return [...groups.values()].sort((a, b) => a.startTime.localeCompare(b.startTime));
}
