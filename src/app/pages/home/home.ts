import { DecimalPipe } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../../shared/panel/icon';
import { TranslatePipe } from '../../core/i18n/i18n';
import {
  CATEGORY_LABELS,
  ClassCategory,
  ClassSession,
  ClassSlot,
  LEVEL_LABELS,
  GymClass,
  GymApi,
  MembershipPlan,
  dateKey,
  LATE_CANCEL_HOURS,
} from '../../core/services/gym-api';
import { PublicHours } from '../../core/services/public-hours';
import { Auth } from '../../core/services/auth';
import { RevealDirective } from '../../shared/directives/reveal.directive';
import { BUSINESS_TYPE_LABELS, Business } from '../../core/services/business';
import { Brand } from '../../shared/components/brand/brand';

const WEEKDAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

/**
 * Portada del gimnasio: presentación, cómo ayuda la app a entrenar, catálogo de
 * clases con su horario semanal y contacto.
 */
@Component({
  selector: 'app-home',
  imports: [Icon, TranslatePipe, RouterLink, RevealDirective, DecimalPipe, Brand],
  templateUrl: './home.html',
  styleUrl: './home.css',
})
export class Home implements OnInit {
  private readonly api = inject(GymApi);
  private readonly auth = inject(Auth);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly hours = inject(PublicHours);
  readonly business = inject(Business);
  readonly typeLabels = BUSINESS_TYPE_LABELS;
  readonly levelLabels = LEVEL_LABELS;

  readonly classes = signal<GymClass[]>([]);
  readonly slots = signal<ClassSlot[]>([]);
  /** Las próximas sesiones (de hoy y mañana) que aún no han empezado. */
  readonly upcoming = signal<ClassSession[]>([]);
  /** Tarifas: prueba gratuita, bonos e ilimitado. */
  readonly plans = signal<MembershipPlan[]>([]);

  /** Monitores distintos que dan alguna sesión del horario. */
  readonly lateCancelHours = LATE_CANCEL_HOURS;

  readonly coachCount = computed(() => new Set(this.slots().map((slot) => slot.coach).filter(Boolean)).size);
  /** La primera recomendación del socio para la tarjeta de la portada (null: ejemplo). */
  /** Sugerencia principal del recomendador de rutinas para el socio con sesión. */
  readonly topPick = signal<{ label: string; title: string; meta: string; reasons: string[]; score: number | null } | null>(null);
  readonly loading = signal(true);
  /** Tipo elegido en el filtro (por nombre: el admin puede escribir tipos nuevos). */
  readonly category = signal<string>('ALL');

  /** Tipos que tienen alguna clase activa: primero los de la lista, luego los escritos por el admin. */
  readonly categories = computed(() => {
    const order = Object.values(CATEGORY_LABELS) as string[];
    const present = [...new Set(this.classes().map((item) => item.categoryLabel))];
    return present
      .sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b, 'es'))
      .map((label) => ({ key: label, label }));
  });

  /** Hay alguna clase de entrenamiento personal: se enseña el acceso directo. */

  readonly visibleClasses = computed(() => {
    const category = this.category();
    return this.classes().filter((item) => category === 'ALL' || item.categoryLabel === category);
  });

  /** En «Todas» se enseñan solo las primeras clases; el resto, al pulsar «Ver todas». */
  readonly classPreview = 8;
  readonly showAllClasses = signal(false);
  readonly shownClasses = computed(() => {
    const visible = this.visibleClasses();
    return this.showAllClasses() || this.category() !== 'ALL' ? visible : visible.slice(0, this.classPreview);
  });

  /** Día elegido en el horario (0 = lunes); empieza en hoy. */
  readonly day = signal((new Date().getDay() + 6) % 7);

  /** Horario semanal agrupado por día (1 = lunes). */
  readonly timetable = computed(() =>
    WEEKDAYS.map((name, index) => ({
      name,
      slots: this.slots()
        .filter((slot) => slot.dayOfWeek === index + 1)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    })),
  );

  get isLoggedIn(): boolean {
    return this.auth.isAuthenticated();
  }

  get isAdmin(): boolean {
    return this.auth.getUser()?.role?.toUpperCase() === 'ADMIN';
  }

  ngOnInit(): void {
    this.api.getClasses().subscribe({
      next: (classes) => {
        this.classes.set(classes.filter((item) => item.active !== false));
        this.loading.set(false);
        this.cdr.markForCheck();
      },
      error: () => {
        this.loading.set(false);
        this.cdr.markForCheck();
      },
    });
    // Socio con sesión: su sugerencia de entrenamiento real en la tarjeta
    if (this.auth.getUser() && !this.isAdmin) {
      this.api.getTrainingRecommendations(1).subscribe({
        next: (recs) => {
          const a = recs.adjustments[0];
          const r = recs.routines[0];
          this.topPick.set(
            a
              ? { label: a.kindLabel, title: a.title, meta: 'Rutina ' + a.routineName, reasons: a.reasons.slice(0, 3), score: null }
              : r
                ? { label: 'Rutina para ti', title: r.name, meta: r.goalLabel + ' · ' + r.daysPerWeek + ' días/semana', reasons: r.reasons.slice(0, 3), score: Math.round(r.score * 100) }
                : null,
          );
          this.cdr.markForCheck();
        },
        error: () => undefined,
      });
    }
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    this.api.getPlans().subscribe({
      next: (plans) => {
        this.plans.set(plans);
        this.cdr.markForCheck();
      },
      error: () => undefined,
    });
    this.api.getSessions(dateKey(new Date()), dateKey(tomorrow)).subscribe({
      next: (sessions) => {
        const now = Date.now();
        this.upcoming.set(
          sessions
            .filter((item) => !item.suspended && new Date(item.startTime).getTime() > now)
            .sort((a, b) => a.startTime.localeCompare(b.startTime))
            .slice(0, 6),
        );
        this.cdr.markForCheck();
      },
    });
    this.api.getWeeklyClasses().subscribe({
      next: (slots) => {
        this.slots.set(slots);
        this.cdr.markForCheck();
      },
    });
  }

  /** «Hoy 19:00», «Mañana 07:30». */
  whenLabel(startTime: string): string {
    const today = dateKey(new Date());
    return (startTime.startsWith(today) ? 'Hoy' : 'Mañana') + ' · ' + startTime.slice(11, 16);
  }

  /** Para la barra: parte del aforo ya ocupada. */
  fillPercent(session: ClassSession): number {
    return session.capacity ? Math.round((session.booked / session.capacity) * 100) : 0;
  }

  /** Precio por clase si se usan todas las del bono. */
  perClass(plan: MembershipPlan): string {
    if (!plan.classesPerMonth || !plan.monthlyPrice) return '';
    return (plan.monthlyPrice / plan.classesPerMonth).toFixed(2).replace('.', ',') + ' € por clase';
  }

  sessionsPerWeek(classId: number): number {
    return this.slots().filter((slot) => slot.classId === classId).length;
  }

  intensityDots(value: number): boolean[] {
    return [1, 2, 3, 4, 5].map((step) => step <= value);
  }

  scrollToSection(id: string, event: Event): void {
    const section = document.getElementById(id);
    if (section) {
      event.preventDefault();
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
}
