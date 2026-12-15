import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '../../core/i18n/i18n';
import { Auth } from '../../core/services/auth';
import {
  BodyZone,
  DAY_LABELS,
  DAY_NAMES,
  DayName,
  EXPERIENCE_LABELS,
  EXPERIENCE_LEVEL,
  Experience,
  GOAL_LABELS,
  Goal,
  GymApi,
  SEX_LABELS,
  Sex,
  SportProfile,
  TrainingRecommendations,
  ZONE_LABELS,
} from '../../core/services/gym-api';

type Step = 'objetivo' | 'experiencia' | 'sobre-ti' | 'cuerpo' | 'tiempo' | 'lesiones' | 'resultado';

const STEPS: Step[] = ['objetivo', 'experiencia', 'sobre-ti', 'cuerpo', 'tiempo', 'lesiones', 'resultado'];

const GOAL_HINTS: Record<Goal, { icon: string; hint: string }> = {
  PERDER_PESO: { icon: '🔥', hint: 'Quemar grasa y sentirte más ligero' },
  GANAR_MUSCULO: { icon: '💪', hint: 'Ganar fuerza y volumen' },
  RESISTENCIA: { icon: '🏃', hint: 'Aguantar más sin cansarte' },
  FLEXIBILIDAD: { icon: '🧘', hint: 'Moverte mejor y con menos rigidez' },
  BIENESTAR: { icon: '🌿', hint: 'Mantenerte en forma y con salud' },
};

const EXPERIENCE_HINTS: Record<Experience, string> = {
  NUNCA: 'Empiezo de cero',
  MENOS_6_MESES: 'Conozco algunos ejercicios',
  HASTA_2_ANOS: 'Entreno con cierta regularidad',
  MAS_2_ANOS: 'Domino la técnica de los básicos',
};

/** Intensidad (1–5) que se deduce de la experiencia, para no preguntar una cosa más. */
const EXPERIENCE_INTENSITY: Record<Experience, number> = { NUNCA: 2, MENOS_6_MESES: 3, HASTA_2_ANOS: 3, MAS_2_ANOS: 4 };

/**
 * Encuesta inicial (tras registrarse, o desde «Mi perfil»): una pregunta por pantalla, con botones
 * grandes y casi todo opcional. Al acabar guarda el perfil deportivo y enseña el tipo de cliente
 * y las rutinas del gimnasio ya adaptadas a él.
 */
@Component({
  selector: 'app-bienvenida',
  imports: [FormsModule, RouterLink, TranslatePipe],
  templateUrl: './bienvenida.html',
  styleUrl: './bienvenida.css',
})
export class Bienvenida implements OnInit {
  private readonly api = inject(GymApi);
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);

  readonly name = (this.auth.getUser()?.name ?? '').split(' ')[0];
  readonly goals = Object.keys(GOAL_LABELS) as Goal[];
  readonly goalLabels = GOAL_LABELS;
  readonly goalHints = GOAL_HINTS;
  readonly experiences = Object.keys(EXPERIENCE_LABELS) as Experience[];
  readonly experienceLabels = EXPERIENCE_LABELS;
  readonly experienceHints = EXPERIENCE_HINTS;
  readonly sexes = Object.keys(SEX_LABELS) as Sex[];
  readonly sexLabels = SEX_LABELS;
  readonly days = DAY_NAMES;
  readonly dayLabels = DAY_LABELS;
  readonly zones = Object.keys(ZONE_LABELS) as BodyZone[];
  readonly zoneLabels = ZONE_LABELS;
  readonly minuteOptions = [30, 45, 60, 90];

  readonly step = signal<Step>('objetivo');
  readonly stepIndex = computed(() => STEPS.indexOf(this.step()));
  readonly totalQuestions = STEPS.length - 1;
  readonly editing = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly result = signal<TrainingRecommendations | null>(null);
  readonly adding = signal<number | null>(null);

  // Respuestas (signals para que la vista se actualice sin zone.js)
  readonly goal = signal<Goal | null>(null);
  readonly experience = signal<Experience | null>(null);
  readonly age = signal<number | null>(null);
  readonly sex = signal<Sex | null>(null);
  readonly heightCm = signal<number | null>(null);
  readonly weightKg = signal<number | null>(null);
  readonly availableDays = signal<DayName[]>([]);
  readonly sessionMinutes = signal<number | null>(60);
  readonly injuries = signal<BodyZone[]>([]);
  private previous: SportProfile | null = null;

  readonly bmi = computed(() => {
    const h = this.heightCm(), w = this.weightKg();
    if (!h || !w || h < 120 || w < 30) return null;
    return Math.round((w / (h / 100) ** 2) * 10) / 10;
  });

  ngOnInit(): void {
    // Si ya tenía perfil, la encuesta sale rellenada para revisarla
    this.api.getSportProfile().subscribe((p) => {
      if (!p) return;
      this.previous = p;
      this.editing.set(true);
      this.goal.set(p.goal);
      this.experience.set(p.experience);
      this.age.set(p.age);
      this.sex.set(p.sex);
      this.heightCm.set(p.heightCm);
      this.weightKg.set(p.weightKg);
      this.availableDays.set(p.availableDays);
      this.sessionMinutes.set(p.sessionMinutes ?? 60);
      this.injuries.set(p.injuries);
    });
  }

  // ---------- Navegación ----------

  /** Se puede pasar de pantalla (el objetivo es lo único obligatorio). */
  canContinue(): boolean {
    const s = this.step();
    if (s === 'objetivo') return this.goal() !== null;
    if (s === 'sobre-ti') return this.age() === null || (this.age()! >= 14 && this.age()! <= 99);
    if (s === 'cuerpo') {
      const h = this.heightCm(), w = this.weightKg();
      return (h === null || (h >= 120 && h <= 230)) && (w === null || (w >= 30 && w <= 250));
    }
    return true;
  }

  next(): void {
    if (!this.canContinue()) return;
    if (this.step() === 'lesiones') {
      this.save();
      return;
    }
    this.step.set(STEPS[this.stepIndex() + 1]);
    window.scrollTo({ top: 0 });
  }

  back(): void {
    if (this.stepIndex() > 0) this.step.set(STEPS[this.stepIndex() - 1]);
  }

  /** Elegir en una pregunta de respuesta única pasa sola a la siguiente. */
  choose<T>(target: { set(v: T): void }, value: T): void {
    target.set(value);
    setTimeout(() => this.next(), 180);
  }

  toggleDay(d: DayName): void {
    this.availableDays.update((list) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d]));
  }

  toggleZone(z: BodyZone): void {
    this.injuries.update((list) => (list.includes(z) ? list.filter((x) => x !== z) : [...list, z]));
  }

  /** Número desde un input (vacío = null). */
  toNumber(v: unknown): number | null {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  // ---------- Guardar y resultado ----------

  private save(): void {
    const exp = this.experience();
    const profile: SportProfile = {
      goal: this.goal()!,
      level: exp ? EXPERIENCE_LEVEL[exp] : (this.previous?.level ?? 'PRINCIPIANTE'),
      preferredIntensity: exp ? EXPERIENCE_INTENSITY[exp] : (this.previous?.preferredIntensity ?? 3),
      availableDays: this.availableDays(),
      timeBands: this.previous?.timeBands ?? [],
      injuries: this.injuries(),
      heightCm: this.heightCm(),
      weightKg: this.weightKg(),
      age: this.age(),
      sex: this.sex(),
      experience: exp,
      sessionMinutes: this.sessionMinutes(),
    };
    this.saving.set(true);
    this.error.set('');
    this.api.saveSportProfile(profile).subscribe({
      next: () => {
        this.api.getTrainingRecommendations(3).subscribe({
          next: (r) => {
            this.result.set(r);
            this.saving.set(false);
            this.step.set('resultado');
            window.scrollTo({ top: 0 });
          },
          error: () => {
            this.saving.set(false);
            void this.router.navigate(['/entrenar'], { queryParams: { tab: 'recomendado' } });
          },
        });
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(err.error?.message || 'No hemos podido guardar tus respuestas. Revisa los datos e inténtalo otra vez.');
      },
    });
  }

  /** Copia la rutina del gimnasio ya adaptada y lleva a «Mis rutinas». */
  start(templateId: number): void {
    this.adding.set(templateId);
    this.api.copyTemplate(templateId, true).subscribe({
      next: () => void this.router.navigate(['/entrenar'], { queryParams: { tab: 'rutinas' } }),
      error: (err) => {
        this.adding.set(null);
        if (err.status === 409) void this.router.navigate(['/entrenar'], { queryParams: { tab: 'rutinas' } });
        else this.error.set('No hemos podido añadir la rutina. Inténtalo otra vez.');
      },
    });
  }

  reps(min: number, max: number): string {
    return min === max ? String(min) : `${min}–${max}`;
  }
}
