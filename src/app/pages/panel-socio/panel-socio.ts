import { I18n, LocalizedDatePipe, TranslatePipe } from '../../core/i18n/i18n';
import { Brand } from '../../shared/components/brand/brand';
import { ChangeDetectorRef, Component, inject, OnInit, NgZone, ViewEncapsulation } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Auth } from '../../core/services/auth';
import { RescheduleDialog } from '../../shared/components/reschedule-dialog/reschedule-dialog';
import { DialogHost, Dialogs } from '../../shared/panel/dialogs';
import { Icon, IconName } from '../../shared/panel/icon';
import { downloadClassIcs } from '../../core/utils/calendar';
import {
  BookingResponse,
  ChangePasswordRequest,
  UpdateProfileRequest,
  GymApi,
  CATEGORY_LABELS,
  ClassCategory,
  MyMembership,
  LATE_CANCEL_HOURS,
  WaitlistEntry,
} from '../../core/services/gym-api';

/** Resumen de actividad para la tarjeta «Tu actividad». */
interface Activity {
  goal: number;
  /** Clases de esta semana ya hechas o reservadas. */
  thisWeekDone: number;
  thisWeekBooked: number;
  /** Semanas seguidas (hasta la anterior, o esta si ya se cumplió) con al menos una clase. */
  streak: number;
  weeks: { label: string; count: number; current: boolean }[];
  maxWeek: number;
  total: number;
  favorite: string | null;
}

type ClientSection = 'resumen' | 'reservas' | 'historial' | 'datos' | 'contrasena';

const SECTIONS: ClientSection[] = ['resumen', 'reservas', 'historial', 'datos', 'contrasena'];

@Component({
  selector: 'app-panel-socio',
  imports: [
    Brand,
    LocalizedDatePipe,
    TranslatePipe,
    NgTemplateOutlet,
    RouterLink,
    FormsModule,
    RescheduleDialog,
    DialogHost,
    Icon,
  ],
  templateUrl: './panel-socio.html',
  styleUrls: ['../../shared/panel/panel-ui.css', './panel-socio.css'],
  // Todo cuelga de .pui / .client: ver shared/panel/panel-ui.css
  encapsulation: ViewEncapsulation.None,
})
export class PanelSocio implements OnInit {
  protected readonly auth = inject(Auth);
  protected readonly i18n = inject(I18n);
  private readonly dialogs = inject(Dialogs);
  private readonly route = inject(ActivatedRoute);
  private readonly gymApi = inject(GymApi);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly zone = inject(NgZone);

  private readonly router = inject(Router);

  // NAVEGACIÓN DEL PANEL
  activeSection: ClientSection = 'resumen';

  readonly tabs: { id: ClientSection; label: string; icon: IconName }[] = [
    { id: 'resumen', label: 'Resumen', icon: 'home' },
    { id: 'reservas', label: 'Mis reservas', icon: 'calendar' },
    { id: 'historial', label: 'Historial', icon: 'clock' },
    { id: 'datos', label: 'Mi perfil', icon: 'user' },
  ];

  /** La contraseña vive dentro de la pestaña del perfil. */
  isTabActive(id: ClientSection): boolean {
    return id === this.activeSection || (id === 'datos' && this.activeSection === 'contrasena');
  }

  constructor() {
    // La sección va en la URL (?s=reservas): recargar o volver atrás la conserva.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const section = params.get('s') as ClientSection | null;
      this.activeSection = section && SECTIONS.includes(section) ? section : 'resumen';
      this.cdr.markForCheck();
    });
  }

  // PERFIL DEL SOCIO
  profileName = '';
  // Recepción ha fijado el nombre: el socio ya no puede cambiarlo
  nameLocked = false;
  profileEmail = '';
  profilePhone = '';
  savingProfile = false;
  profileErrorMessage = '';
  profileSuccessMessage = '';

  // CAMBIO DE CONTRASEÑA
  currentPassword = '';
  newPassword = '';
  confirmNewPassword = '';

  showCurrentPassword = false;
  showNewPassword = false;
  showConfirmPassword = false;

  changingPassword = false;
  passwordErrorMessage = '';
  passwordSuccessMessage = '';

  // RESERVAS
  // Las listas se recalculan al cambiar las reservas o el minuto, no en cada repintado.
  private _bookings: BookingResponse[] = [];
  private listsMinute = -1;
  private upcoming: BookingResponse[] = [];
  private history: BookingResponse[] = [];

  get bookings(): BookingResponse[] {
    return this._bookings;
  }

  set bookings(bookings: BookingResponse[]) {
    this._bookings = bookings;
    this.listsMinute = -1;
  }

  private refreshLists(): void {
    const now = Date.now();
    const minute = Math.floor(now / 60_000);
    if (minute === this.listsMinute) return;
    this.listsMinute = minute;

    const closed = ['CANCELLED', 'COMPLETED', 'NO_SHOW'];
    const time = (item: BookingResponse) => new Date(item.startTime).getTime();
    // Una sesión de grupo a la que dijo «No voy» sigue a la vista, por si cambia de idea
    const declinedGroup = (item: BookingResponse) =>
      !!item.groupId && item.attendanceConfirmed === false && item.status === 'CANCELLED' && !item.cancelledByGym;
    const isUpcoming = (item: BookingResponse) =>
      time(item) >= now && (!closed.includes(item.status) || declinedGroup(item));

    this.upcoming = this._bookings.filter(isUpcoming).sort((a, b) => time(a) - time(b));
    this.history = this._bookings.filter((item) => !isUpcoming(item)).sort((a, b) => time(b) - time(a));
    this.activityCache = this.buildActivity();
  }

  // ACTIVIDAD (como los anillos o las rachas de las apps de deporte)
  /** Clases por semana que el socio se propone: los días que marcó en su perfil deportivo. */
  weeklyGoal = 3;
  /** Plan del socio y clases que le quedan este mes. */
  membership: MyMembership | null = null;
  private activityCache: Activity | null = null;

  get activity(): Activity {
    this.refreshLists();
    return this.activityCache ?? this.buildActivity();
  }

  private buildActivity(): Activity {
    const weekStart = (date: Date) => {
      const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      return d.getTime();
    };
    const WEEK = 7 * 86_400_000;
    const current = weekStart(new Date());
    const counts = new Map<number, number>();
    const categories = new Map<string, number>();
    let thisWeekDone = 0;
    let thisWeekBooked = 0;

    for (const item of this._bookings) {
      const start = new Date(item.startTime);
      const week = weekStart(start);
      if (item.status === 'COMPLETED') {
        counts.set(week, (counts.get(week) ?? 0) + 1);
        if (item.category) categories.set(item.category, (categories.get(item.category) ?? 0) + 1);
        if (week === current) thisWeekDone++;
      } else if (week === current && item.status === 'CONFIRMED') {
        thisWeekBooked++;
      }
    }

    // Racha: la semana actual cuenta solo si ya tiene alguna clase hecha (aún no ha terminado)
    let streak = 0;
    let week = (counts.get(current) ?? 0) > 0 ? current : current - WEEK;
    // Se retrocede media semana y se busca su lunes: así los cambios de hora no descuadran
    while ((counts.get(week) ?? 0) > 0) {
      streak++;
      week = weekStart(new Date(week - WEEK / 2));
    }

    const weeks: Activity['weeks'] = [];
    let cursor = current;
    for (let i = 0; i < 12; i++) {
      const date = new Date(cursor);
      weeks.unshift({
        label: date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }),
        count: counts.get(cursor) ?? 0,
        current: cursor === current,
      });
      cursor = weekStart(new Date(cursor - WEEK / 2));
    }

    let favorite: string | null = null;
    let best = 0;
    for (const [category, n] of categories) {
      if (n > best) {
        best = n;
        favorite = CATEGORY_LABELS[category as ClassCategory] ?? category;
      }
    }

    return {
      goal: this.weeklyGoal,
      thisWeekDone,
      thisWeekBooked,
      streak,
      weeks,
      maxWeek: Math.max(this.weeklyGoal, ...weeks.map((w) => w.count)),
      total: [...counts.values()].reduce((a, b) => a + b, 0),
      favorite,
    };
  }

  /** Porcentaje del anillo del objetivo semanal (hechas + reservadas, máx. 100). */
  goalPercent(a: Activity): number {
    return Math.min(100, Math.round(((a.thisWeekDone + a.thisWeekBooked) / a.goal) * 100));
  }

  private loadMembership(): void {
    this.gymApi.getMyMembership().subscribe({
      next: (membership) => {
        this.membership = membership;
        this.cdr.detectChanges();
      },
      error: () => {
        // Sin datos del plan: la tarjeta no se muestra
      },
    });
  }

  /** Porcentaje de clases gastadas del bono (0 en el ilimitado). */
  membershipPercent(m: MyMembership): number {
    return m.includedClasses ? Math.min(100, Math.round((m.usedClasses / m.includedClasses) * 100)) : 0;
  }

  private loadWeeklyGoal(): void {
    this.gymApi.getSportProfile().subscribe({
      next: (profile) => {
        const days = profile?.availableDays?.length ?? 0;
        if (days > 0) {
          this.weeklyGoal = days;
          this.listsMinute = -1;
          this.cdr.detectChanges();
        }
      },
      error: () => {
        // Sin perfil: se queda el objetivo por defecto
      },
    });
  }

  loading = true;
  refreshing = false;
  cancellingId: number | null = null;

  /** Sesiones completas en las que el socio espera plaza. */
  waitlist: WaitlistEntry[] = [];
  leavingWaitId: number | null = null;

  errorMessage = '';
  successMessage = '';

  // HISTORIAL
  readonly historyPageSize = 6;
  historyVisibleCount = this.historyPageSize;

  userName = this.auth.getUser()?.name ?? 'Socio';

  // CAMBIAR DE SECCIÓN DEL PANEL
  navigateSection(section: ClientSection): void {
    this.activeSection = section;
    void this.router.navigate([], { queryParams: { s: section === 'resumen' ? null : section } });
  }

  // CERRAR SESIÓN
  logout(): void {
    this.auth.logout();
    void this.router.navigate(['/']);
  }

  ngOnInit(): void {
    const user = this.auth.getUser();

    this.profileName = user?.name ?? '';
    this.profileEmail = user?.email ?? '';
    this.profilePhone = user?.phone ?? '';
    this.nameLocked = !!user?.nameLocked;

    this.loadBookings();
    this.loadWeeklyGoal();
    this.loadMembership();
  }

  // GUARDAR PERFIL
  saveProfile(): void {
    if (this.savingProfile) {
      return;
    }

    this.profileErrorMessage = '';
    this.profileSuccessMessage = '';

    const name = this.profileName.trim();
    const emailInput = this.profileEmail.trim();
    const email = emailInput.toLowerCase();

    if (!name) {
      this.profileErrorMessage = 'El nombre es obligatorio.';
      return;
    }

    if (name.length > 100) {
      this.profileErrorMessage = 'El nombre no puede superar los 100 caracteres.';
      return;
    }

    if (!email) {
      this.profileErrorMessage = 'El correo es obligatorio: lo usas para entrar.';
      return;
    }

    if (email.length > 150) {
      this.profileErrorMessage = 'El correo no puede superar los 150 caracteres.';
      return;
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.profileErrorMessage = 'Introduce un correo electrónico válido.';
      return;
    }

    const request: UpdateProfileRequest = {
      name,
      email,
      phone: this.profilePhone.trim() || null,
    };

    this.savingProfile = true;

    this.gymApi.updateProfile(request).subscribe({
      next: (response) => {
        this.zone.run(() => {
          this.profileName = response.name;
          this.profileEmail = response.email ?? '';
          this.profilePhone = response.phone ?? '';
          this.userName = response.name;

          // Si cambia el correo, el servidor devuelve un token nuevo: se guarda la sesión entera.
          this.auth.saveSession({ ...response, nameLocked: this.nameLocked });

          this.savingProfile = false;
          this.profileSuccessMessage = 'Tus datos personales se han actualizado correctamente.';

          this.cdr.detectChanges();
        });
      },
      error: (error: HttpErrorResponse) => {
        console.error('[PULSO] Error actualizando el perfil:', error);

        this.zone.run(() => {
          this.savingProfile = false;

          const serverMessage = error.error?.detail ?? error.error?.message ?? error.error?.title;

          if (error.status === 409) {
            this.profileErrorMessage = 'Este correo ya está asociado a otra cuenta.';
          } else if (error.status === 400) {
            this.profileErrorMessage =
              typeof serverMessage === 'string'
                ? serverMessage
                : 'Revisa el nombre, el correo y el teléfono.';
          } else if (error.status === 401) {
            this.profileErrorMessage = 'Tu sesión ha caducado. Inicia sesión de nuevo.';
          } else if (error.status === 403 && String(serverMessage).includes('nombre')) {
            // Recepción fijó el nombre mientras tanto: se bloquea el campo.
            this.nameLocked = true;
            this.profileName = this.auth.getUser()?.name ?? this.profileName;
            this.profileErrorMessage = serverMessage;
          } else {
            this.profileErrorMessage =
              typeof serverMessage === 'string'
                ? serverMessage
                : 'No se han podido actualizar tus datos. Inténtalo de nuevo.';
          }

          this.cdr.detectChanges();
        });
      },
    });
  }

  // CARGAR RESERVAS
  loadBookings(isRefresh = false): void {
    if (this.refreshing || (this.loading && isRefresh)) {
      return;
    }

    this.loading = !isRefresh;
    this.refreshing = isRefresh;
    this.errorMessage = '';

    // La lista de espera va aparte: si falla, las reservas se ven igual
    this.gymApi.getMyWaitlist().subscribe({
      next: (entries) => {
        this.waitlist = entries ?? [];
        this.cdr.detectChanges();
      },
      error: () => (this.waitlist = []),
    });

    this.gymApi.getMyBookings().subscribe({
      next: (bookings) => {
        this.zone.run(() => {
          this.bookings = bookings ?? [];
          this.loading = false;
          this.refreshing = false;
          this.cdr.detectChanges();
        });
      },
      error: (error: HttpErrorResponse) => {
        console.error('[PULSO] Error cargando las reservas:', error);

        this.zone.run(() => {
          this.errorMessage =
            error.status === 401
              ? 'Tu sesión ha caducado. Inicia sesión de nuevo.'
              : 'No se han podido cargar tus reservas. Inténtalo de nuevo.';

          this.loading = false;
          this.refreshing = false;
          this.cdr.detectChanges();
        });
      },
    });
  }

  /** Sale de la lista de espera de una sesión. */
  leaveWaitlist(entry: WaitlistEntry): void {
    if (this.leavingWaitId !== null) return;
    this.leavingWaitId = entry.id;
    this.gymApi.leaveWaitlist(entry.id).subscribe({
      next: () => {
        this.waitlist = this.waitlist.filter((w) => w.id !== entry.id);
        this.leavingWaitId = null;
        this.successMessage = 'Has salido de la lista de espera.';
        this.cdr.detectChanges();
      },
      error: (error: HttpErrorResponse) => {
        this.leavingWaitId = null;
        this.errorMessage = error.error?.message ?? 'No se ha podido quitar la espera.';
        this.cdr.detectChanges();
      },
    });
  }

  /** «Añadir al calendario»: descarga la clase como .ics. */
  addToCalendar(booking: BookingResponse): void {
    downloadClassIcs(booking);
  }

  // PRÓXIMA RESERVA PARA EL RESUMEN
  get nextBooking(): BookingResponse | null {
    return this.upcomingBookings.find((b) => b.status === 'CONFIRMED') ?? null;
  }

  /** Sesiones de grupo en las que aún no ha dicho si va. */
  get pendingGroupAnswers(): BookingResponse[] {
    return this.upcomingBookings.filter((b) => b.groupId && b.status === 'CONFIRMED' && b.attendanceConfirmed == null);
  }

  answeringId: number | null = null;

  /** «Voy» / «No voy» a una sesión del grupo. «No voy» libera la plaza (regla de las 2 horas). */
  async answerGroup(booking: BookingResponse, going: boolean): Promise<void> {
    if (this.answeringId !== null) return;
    if (!going && booking.status === 'CONFIRMED' && this.isLateCancel(booking)) {
      const ok = await this.dialogs.confirm({
        title: this.i18n.t('¿No vas a {className}?', { className: booking.className }),
        message: this.i18n.t('Faltan menos de {hours} horas: la plaza se libera pero la clase contará en tu plan.', { hours: LATE_CANCEL_HOURS }),
        confirmLabel: this.i18n.t('No voy'),
        cancelLabel: this.i18n.t('Volver'),
        danger: true,
      });
      if (!ok) return;
    }
    this.answeringId = booking.id;
    this.errorMessage = '';
    this.successMessage = '';
    this.cdr.markForCheck();
    this.gymApi.answerAttendance(booking.id, going).subscribe({
      next: (updated) => {
        this.zone.run(() => {
          this.bookings = this.bookings.map((b) => (b.id === updated.id ? { ...b, ...updated } : b));
          this.answeringId = null;
          this.successMessage = going
            ? this.i18n.t('Apuntado: el grupo cuenta contigo.')
            : this.i18n.t('Hecho: tu plaza queda libre para esa sesión.');
          this.cdr.detectChanges();
        });
      },
      error: (error: HttpErrorResponse) => {
        this.zone.run(() => {
          this.answeringId = null;
          this.errorMessage = error.error?.message ?? this.i18n.t('No se ha podido guardar tu respuesta.');
          this.cdr.detectChanges();
        });
      },
    });
  }

  // PRÓXIMAS RESERVAS
  get upcomingBookings(): BookingResponse[] {
    this.refreshLists();
    return this.upcoming;
  }

  /** «Hoy», «Mañana» o «En 5 días». */
  daysUntil(dateTime: string): string {
    const [year, month, day] = dateTime.substring(0, 10).split('-').map(Number);
    const today = new Date();
    const days = Math.round(
      (Date.UTC(year, month - 1, day) -
        Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) /
        86_400_000,
    );
    if (days <= 0) return this.i18n.t('Hoy');
    return days === 1 ? this.i18n.t('Mañana') : this.i18n.t('En {n} días', { n: days });
  }

  // HISTORIAL COMPLETO
  get historyBookings(): BookingResponse[] {
    this.refreshLists();
    return this.history;
  }

  // RESERVAS VISIBLES DEL HISTORIAL
  /** Filtro del historial: todas o solo las clases hechas que aún no ha valorado. */
  historyFilter: 'all' | 'unrated' = 'all';

  get unratedCount(): number {
    return this.historyBookings.filter((a) => a.status === 'COMPLETED' && !a.rating).length;
  }

  private get filteredHistory(): BookingResponse[] {
    return this.historyFilter === 'unrated'
      ? this.historyBookings.filter((a) => a.status === 'COMPLETED' && !a.rating)
      : this.historyBookings;
  }

  setHistoryFilter(filter: 'all' | 'unrated'): void {
    this.historyFilter = filter;
    this.historyVisibleCount = this.historyPageSize;
  }

  get visibleHistoryBookings(): BookingResponse[] {
    return this.filteredHistory.slice(0, this.historyVisibleCount);
  }

  // COMPROBAR SI QUEDAN RESERVAS POR MOSTRAR
  get hasMoreHistory(): boolean {
    return this.historyVisibleCount < this.filteredHistory.length;
  }

  // MOSTRAR MÁS O CONTRAER EL HISTORIAL
  toggleHistory(): void {
    if (this.hasMoreHistory) {
      this.historyVisibleCount += this.historyPageSize;
    } else {
      this.historyVisibleCount = this.historyPageSize;
    }
  }

  // COMPROBAR SI SE PUEDE CANCELAR
  /** Cancelar ahora sería una cancelación tardía (gasta la clase del plan). */
  isLateCancel(booking: BookingResponse): boolean {
    return new Date(booking.startTime).getTime() - Date.now() < LATE_CANCEL_HOURS * 3_600_000;
  }

  canCancel(booking: BookingResponse): boolean {
    return (
      booking.status !== 'CANCELLED' &&
      booking.status !== 'COMPLETED' &&
      new Date(booking.startTime).getTime() > Date.now()
    );
  }

  // VALORACIONES (1–5) DE LAS CLASES A LAS QUE HA IDO
  ratingId: number | null = null;
  hoverRating: { id: number; value: number } | null = null;
  readonly stars = [1, 2, 3, 4, 5];

  canRate(booking: BookingResponse): boolean {
    return booking.status === 'COMPLETED';
  }

  starOn(booking: BookingResponse, star: number): boolean {
    const hover = this.hoverRating?.id === booking.id ? this.hoverRating.value : null;
    return star <= (hover ?? booking.rating ?? 0);
  }

  get pendingRatings(): BookingResponse[] {
    return this.historyBookings.filter((a) => a.status === 'COMPLETED' && !a.rating).slice(0, 3);
  }

  rate(booking: BookingResponse, rating: number): void {
    if (this.ratingId !== null) return;
    this.ratingId = booking.id;
    this.gymApi.rateBooking(booking.id, rating).subscribe({
      next: (updated) => {
        this.bookings = this.bookings.map((current) =>
          current.id === updated.id ? { ...current, ...updated } : current,
        );
        this.ratingId = null;
        this.successMessage = this.i18n.t('¡Gracias! Tu valoración mejora tus recomendaciones.');
        this.cdr.detectChanges();
      },
      error: (error: HttpErrorResponse) => {
        this.ratingId = null;
        this.errorMessage = error.error?.message ?? 'No se ha podido guardar la valoración.';
        this.cdr.detectChanges();
      },
    });
  }

  // CAMBIAR LA HORA DE UNA RESERVA
  reschedulingBooking: BookingResponse | null = null;

  onRescheduled(updated: BookingResponse): void {
    this.reschedulingBooking = null;
    this.bookings = this.bookings.map((current) =>
      current.id === updated.id ? { ...current, ...updated } : current,
    );
    this.errorMessage = '';
    this.successMessage = this.i18n.t('Tu reserva se ha movido al {date}.', {
      date: this.formatDate(updated.startTime),
    });
    this.cdr.detectChanges();
    this.loadBookings(true);
  }

  // CANCELAR RESERVA
  async cancelBooking(booking: BookingResponse): Promise<void> {
    if (this.cancellingId !== null || this.refreshing || !this.canCancel(booking)) {
      return;
    }

    const late = this.isLateCancel(booking);
    const confirmed = await this.dialogs.confirm({
      title: this.i18n.t('Cancelar reserva'),
      message:
        this.i18n.t('¿Quieres cancelar tu plaza en {className} del {date}? Quedará libre para otro socio.', {
          className: booking.className,
          date: this.formatDate(booking.startTime),
        }) +
        (late
          ? ' ' + this.i18n.t('Faltan menos de {hours} horas: la clase contará en tu plan igualmente.', { hours: LATE_CANCEL_HOURS })
          : ''),
      confirmLabel: this.i18n.t('Cancelar reserva'),
      cancelLabel: this.i18n.t('Volver'),
      danger: true,
    });

    // Mientras se preguntaba ha podido empezar la reserva o lanzarse otra acción
    if (!confirmed || this.cancellingId !== null || !this.canCancel(booking)) {
      return;
    }

    this.cancellingId = booking.id;
    this.errorMessage = '';
    this.successMessage = '';
    this.cdr.markForCheck();

    this.gymApi.cancelBooking(booking.id).subscribe({
      next: (cancelledBooking) => {
        this.zone.run(() => {
          this.bookings = this.bookings.map((current) =>
            current.id === booking.id
              ? {
                  ...current,
                  ...cancelledBooking,
                  status: 'CANCELLED',
                }
              : current,
          );

          this.cancellingId = null;
          this.successMessage = 'La reserva se ha cancelado correctamente.';

          this.cdr.detectChanges();
          this.loadBookings(true);
        });
      },
      error: (error: HttpErrorResponse) => {
        console.error('[PULSO] Error cancelando la reserva:', error);

        this.zone.run(() => {
          this.cancellingId = null;
          this.errorMessage =
            error.error?.detail ??
            error.error?.message ??
            'No se ha podido confirmar la cancelación. Comprueba el estado de tus reservas.';

          this.cdr.detectChanges();
          this.loadBookings(true);
        });
      },
    });
  }

  // ACTUALIZAR RESERVAS
  refresh(): void {
    this.successMessage = '';
    this.loadBookings(true);
  }

  // CAMBIAR CONTRASEÑA
  changePassword(): void {
    if (this.changingPassword) {
      return;
    }

    this.passwordErrorMessage = '';
    this.passwordSuccessMessage = '';

    if (!this.currentPassword || !this.newPassword || !this.confirmNewPassword) {
      this.passwordErrorMessage = 'Completa todos los campos.';
      return;
    }

    if (this.newPassword.length < 8 || this.newPassword.length > 72) {
      this.passwordErrorMessage = 'La nueva contraseña debe tener entre 8 y 72 caracteres.';
      return;
    }

    if (this.newPassword !== this.confirmNewPassword) {
      this.passwordErrorMessage = 'Las nuevas contraseñas no coinciden.';
      return;
    }

    if (this.currentPassword === this.newPassword) {
      this.passwordErrorMessage = 'La nueva contraseña debe ser diferente de la actual.';
      return;
    }

    const request: ChangePasswordRequest = {
      currentPassword: this.currentPassword,
      newPassword: this.newPassword,
    };

    this.changingPassword = true;

    this.gymApi.changePassword(request).subscribe({
      next: () => {
        this.zone.run(() => {
          this.currentPassword = '';
          this.newPassword = '';
          this.confirmNewPassword = '';

          this.showCurrentPassword = false;
          this.showNewPassword = false;
          this.showConfirmPassword = false;

          this.changingPassword = false;
          this.passwordSuccessMessage = 'Tu contraseña se ha cambiado correctamente.';

          this.cdr.detectChanges();
        });
      },
      error: (error: HttpErrorResponse) => {
        console.error('[PULSO] Error cambiando la contraseña:', error);

        this.zone.run(() => {
          this.changingPassword = false;

          const serverMessage = error.error?.detail ?? error.error?.message ?? error.error?.title;

          this.passwordErrorMessage =
            typeof serverMessage === 'string'
              ? serverMessage
              : error.status === 401
                ? 'Tu sesión ha caducado. Inicia sesión de nuevo.'
                : 'No se ha podido cambiar la contraseña. Inténtalo de nuevo.';

          this.cdr.detectChanges();
        });
      },
    });
  }

  // TRADUCIR ESTADOS
  statusLabel(status: string, lateCancellation = false, cancelledByGym = false): string {
    if (status === 'CANCELLED' && cancelledByGym) {
      return this.i18n.t('Suspendida por el gimnasio · no gasta clase');
    }
    if (status === 'CANCELLED' && lateCancellation) {
      return this.i18n.t('Cancelada tarde · cuenta en tu plan');
    }
    return this.i18n.t(this.statusText(status));
  }

  private statusText(status: string): string {
    switch (status) {
      case 'CONFIRMED':
        return 'Confirmada';
      case 'CANCELLED':
        return 'Cancelada';
      case 'COMPLETED':
        return 'Asististe';
      case 'NO_SHOW':
        return 'No asististe';
      default:
        return status;
    }
  }

  // FORMATO COMPLETO DE FECHA
  protected formatDate(value: string): string {
    return new Date(value).toLocaleString(this.i18n.intlLocale(), {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
}
