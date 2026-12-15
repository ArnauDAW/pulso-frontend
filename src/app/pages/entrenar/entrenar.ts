import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { TranslatePipe } from '../../core/i18n/i18n';
import { Auth } from '../../core/services/auth';
import {
  BAND_LABELS,
  BodyZone,
  DAY_LABELS,
  DAY_NAMES,
  EXPERIENCE_LABELS,
  Exercise,
  ExerciseHistory,
  GOAL_LABELS,
  Goal,
  GymApi,
  LEVEL_LABELS,
  Level,
  MuscleGroup,
  ProgressPoint,
  Routine,
  RoutineAdjustment,
  RoutineRequest,
  SEX_LABELS,
  SportProfile,
  TimeBand,
  TrainingRecommendations,
  TrainingStats,
  MuscleLoad,
  WeekSummary,
  WeekTotals,
  Workout,
  ZONE_LABELS,
} from '../../core/services/gym-api';
import { RoutineEditor } from './routine-editor';
import { BodyMap } from '../../shared/components/body-map/body-map';
import { DialogHost, Dialogs } from '../../shared/panel/dialogs';

export type Tab = 'rutinas' | 'recomendado' | 'historial' | 'ejercicios' | 'perfil';

const MUSCLE_ORDER: MuscleGroup[] = [
  'PECHO', 'ESPALDA', 'HOMBROS', 'BICEPS', 'TRICEPS', 'CUADRICEPS',
  'ISQUIOS', 'GLUTEOS', 'GEMELOS', 'CORE', 'CARDIO',
];

function emptyProfile(): SportProfile {
  return {
    goal: 'GANAR_MUSCULO',
    level: 'PRINCIPIANTE',
    preferredIntensity: 3,
    availableDays: [],
    timeBands: [],
    injuries: [],
    heightCm: null,
    weightKg: null,
    age: null,
    sex: null,
    experience: null,
    sessionMinutes: null,
  };
}

/** Minúsculas y sin tildes, para buscar «press banca» y encontrar «Press de banca». */
function normalize(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Texto de error de la API (o uno genérico). */
export function apiError(err: HttpErrorResponse, fallback: string): string {
  return err.error?.message || err.error?.error || fallback;
}

/**
 * «Entrenar»: rutinas del socio (propias y copiadas de las del gimnasio), recomendaciones
 * (cambios en sus rutinas activas y rutinas nuevas), historial con récords y perfil deportivo.
 */
@Component({
  selector: 'app-entrenar',
  imports: [TranslatePipe, FormsModule, RouterLink, NgTemplateOutlet, RoutineEditor, BodyMap, DialogHost],
  templateUrl: './entrenar.html',
  styleUrl: './entrenar.css',
})
export class Entrenar implements OnInit {
  private readonly api = inject(GymApi);
  private readonly auth = inject(Auth);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly dialogs = inject(Dialogs);

  readonly goalLabels = GOAL_LABELS;
  readonly levelLabels = LEVEL_LABELS;
  readonly zoneLabels = ZONE_LABELS;
  readonly bandLabels = BAND_LABELS;
  readonly dayLabels = DAY_LABELS;
  readonly goals = Object.keys(GOAL_LABELS) as Goal[];
  readonly levels = Object.keys(LEVEL_LABELS) as Level[];
  readonly zones = Object.keys(ZONE_LABELS) as BodyZone[];
  readonly bands = Object.keys(BAND_LABELS) as TimeBand[];
  readonly dayNames = DAY_NAMES;
  readonly sexLabels = SEX_LABELS;
  readonly sexes = Object.keys(SEX_LABELS) as (keyof typeof SEX_LABELS)[];
  readonly experienceLabels = EXPERIENCE_LABELS;
  readonly experiences = Object.keys(EXPERIENCE_LABELS) as (keyof typeof EXPERIENCE_LABELS)[];
  readonly Math = Math;

  readonly userName = (this.auth.getUser()?.name ?? '').split(' ')[0];
  readonly tab = signal<Tab>('rutinas');

  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly routines = signal<Routine[]>([]);
  readonly templates = signal<Routine[]>([]);
  readonly exercises = signal<Exercise[]>([]);
  readonly stats = signal<TrainingStats | null>(null);
  readonly workouts = signal<Workout[]>([]);
  // Registro semanal (Historial): la semana que se está viendo
  readonly week = signal<WeekSummary | null>(null);
  readonly weekLoading = signal(false);
  /** Músculos que trabaja cada rutina (series planificadas), para el mini mapa de su tarjeta. */
  readonly routineMuscles = computed(() => {
    const byId = new Map(this.exercises().map((e) => [e.id, e]));
    const out = new Map<number, MuscleLoad[]>();
    for (const r of this.routines()) {
      const load = new Map<MuscleGroup, MuscleLoad>();
      const add = (muscle: MuscleGroup, label: string, v: number) => {
        const m = load.get(muscle) ?? { muscle, label, sets: 0 };
        m.sets += v;
        load.set(muscle, m);
      };
      for (const x of r.exercises) {
        add(x.muscleGroup, x.muscleLabel, x.sets);
        for (const m of byId.get(x.exerciseId)?.secondaryMuscles ?? []) if (m !== x.muscleGroup) add(m, m, x.sets * 0.5);
      }
      out.set(r.id, [...load.values()]);
    }
    return out;
  });
  readonly weekDaysTrained = computed(() => (this.week()?.days ?? []).filter((d) => d.workouts > 0).length);
  readonly profile = signal<SportProfile | null>(null);
  readonly recs = signal<TrainingRecommendations | null>(null);
  readonly recsLoading = signal(false);

  readonly message = signal<{ ok: boolean; text: string } | null>(null);
  readonly busyKey = signal<string | null>(null);
  readonly openWorkout = signal<number | null>(null);
  // Gráfica de progreso del ejercicio elegido en «Tus récords»
  readonly progressFor = signal<{ id: number; name: string } | null>(null);
  readonly progress = signal<ProgressPoint[]>([]);
  readonly progressChart = computed(() => this.buildChart(this.progress()));
  // Biblioteca de ejercicios (se carga al abrir la pestaña)
  readonly exerciseHistory = signal<Map<number, ExerciseHistory> | null>(null);
  readonly exQuery = signal('');
  readonly exMuscle = signal<MuscleGroup | null>(null);
  readonly exOnlyDone = signal(false);
  readonly openExercise = signal<number | null>(null);
  /** Grupos musculares que tienen ejercicios, en orden de la cabeza a los pies, con su nombre. */
  readonly exMuscles = computed(() => {
    const labels = new Map(this.exercises().map((e) => [e.muscleGroup, e.muscleLabel]));
    return MUSCLE_ORDER.filter((m) => labels.has(m)).map((m) => ({ id: m, label: labels.get(m)! }));
  });
  readonly filteredExercises = computed(() => {
    const words = normalize(this.exQuery()).split(/\s+/).filter((w) => w && w !== 'de');
    const muscle = this.exMuscle();
    const hist = this.exerciseHistory();
    const list = this.exercises().filter(
      (e) =>
        words.every((w) => normalize(e.name + ' ' + e.muscleLabel + ' ' + e.equipmentLabel).includes(w)) &&
        (!muscle || e.muscleGroup === muscle || e.secondaryMuscles.includes(muscle)) &&
        (!this.exOnlyDone() || hist?.has(e.id)),
    );
    // Primero los que más ha hecho el socio; luego por nombre
    return list.sort((a, b) => (hist?.get(b.id)?.sessions ?? 0) - (hist?.get(a.id)?.sessions ?? 0) || a.name.localeCompare(b.name, 'es'));
  });
  readonly openTemplate = signal<number | null>(null);
  readonly showArchived = signal(false);
  readonly showHow = signal(false);

  // Editor de rutinas: null = cerrado; 'new' = nueva; o la rutina que se edita
  readonly editing = signal<Routine | 'new' | null>(null);

  // Perfil
  form: SportProfile = emptyProfile();
  readonly savingProfile = signal(false);
  readonly profileError = signal('');

  readonly activeRoutines = computed(() => this.routines().filter((r) => r.active));
  readonly archivedRoutines = computed(() => this.routines().filter((r) => !r.active));
  readonly adoptedTemplates = computed(
    () => new Set(this.activeRoutines().map((r) => r.templateId).filter((id): id is number => id !== null)),
  );

  /** Ajustes agrupados por rutina para enseñarlos juntos. */
  readonly adjustmentsByRoutine = computed(() => {
    const groups = new Map<number, { name: string; items: RoutineAdjustment[] }>();
    for (const a of this.recs()?.adjustments ?? []) {
      const g = groups.get(a.routineId) ?? { name: a.routineName, items: [] };
      g.items.push(a);
      groups.set(a.routineId, g);
    }
    return [...groups.entries()].map(([id, g]) => ({ id, ...g }));
  });

  readonly mix = computed(() => {
    const alpha = this.recs()?.alpha ?? 1;
    return { content: Math.round(alpha * 100), collaborative: Math.round((1 - alpha) * 100) };
  });

  /** IMC del formulario, en vivo. */
  get formBmi(): number | null {
    const h = Number(this.form.heightCm);
    const w = Number(this.form.weightKg);
    if (!h || !w || h < 120 || w < 30) return null;
    return Math.round((w / (h / 100) ** 2) * 10) / 10;
  }

  readonly maxWeekVolume = computed(() => Math.max(1, ...(this.stats()?.weeks ?? []).map((w) => w.volumeKg)));
  readonly maxMuscleSets = computed(() => Math.max(1, ...(this.stats()?.muscles30d ?? []).map((m) => m.sets)));

  ngOnInit(): void {
    const tab = this.route.snapshot.queryParamMap.get('tab') as Tab | null;
    if (tab && ['rutinas', 'recomendado', 'historial', 'ejercicios', 'perfil'].includes(tab)) this.tab.set(tab);
    if (this.tab() === 'ejercicios') this.loadExerciseHistory();
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set('');
    forkJoin({
      routines: this.api.getMyRoutines(),
      templates: this.api.getTemplates(),
      exercises: this.api.getExercises(),
      stats: this.api.getTrainingStats(),
      workouts: this.api.getWorkouts(15),
      week: this.api.getWeekSummary(),
      profile: this.api.getSportProfile(),
    }).subscribe({
      next: (d) => {
        this.routines.set(d.routines);
        this.templates.set(d.templates);
        this.exercises.set(d.exercises);
        this.stats.set(d.stats);
        this.workouts.set(d.workouts);
        this.week.set(d.week);
        this.profile.set(d.profile);
        this.form = d.profile ? structuredClone(d.profile) : emptyProfile();
        this.loading.set(false);
        if (!d.profile && this.tab() === 'recomendado') this.tab.set('perfil');
        this.loadRecommendations();
      },
      error: () => {
        this.loadError.set('No hemos podido cargar tus entrenos. Inténtalo de nuevo.');
        this.loading.set(false);
      },
    });
  }

  loadRecommendations(): void {
    if (!this.profile()) {
      this.recs.set(null);
      return;
    }
    this.recsLoading.set(true);
    this.api.getTrainingRecommendations(4).subscribe({
      next: (r) => {
        this.recs.set(r);
        this.recsLoading.set(false);
      },
      error: () => this.recsLoading.set(false),
    });
  }

  setTab(tab: Tab): void {
    this.tab.set(tab);
    if (tab === 'ejercicios') this.loadExerciseHistory();
    this.message.set(null);
    void this.router.navigate([], { queryParams: { tab }, replaceUrl: true });
  }

  // ---------- Rutinas ----------

  private reloadRoutines(): void {
    this.api.getMyRoutines().subscribe((r) => this.routines.set(r));
    this.loadRecommendations();
  }

  /** Copia una plantilla del gimnasio; `recommended` si viene de las recomendaciones. */
  addTemplate(id: number, recommended = false): void {
    this.busyKey.set('tpl' + id);
    this.api.copyTemplate(id, recommended).subscribe({
      next: (r) => {
        this.busyKey.set(null);
        this.message.set({ ok: true, text: `«${r.name}» está en tus rutinas. ¡A entrenar!` });
        this.reloadRoutines();
        if (recommended) this.tab.set('rutinas');
      },
      error: (err: HttpErrorResponse) => {
        this.busyKey.set(null);
        this.message.set({ ok: false, text: apiError(err, 'No se ha podido añadir la rutina.') });
      },
    });
  }

  toggleActive(r: Routine): void {
    this.api.setRoutineActive(r.id, !r.active).subscribe({
      next: () => {
        this.message.set({ ok: true, text: r.active ? `«${r.name}» archivada.` : `«${r.name}» vuelve a estar activa.` });
        this.reloadRoutines();
      },
      error: (err: HttpErrorResponse) => this.message.set({ ok: false, text: apiError(err, 'No se ha podido cambiar.') }),
    });
  }

  async remove(r: Routine): Promise<void> {
    const ok = await this.dialogs.confirm({
      title: `¿Borrar la rutina «${r.name}»?`,
      message: 'Tus entrenos registrados se conservan.',
      confirmLabel: 'Borrar rutina',
      danger: true,
    });
    if (!ok) return;
    this.api.deleteRoutine(r.id).subscribe({
      next: () => {
        this.message.set({ ok: true, text: `Rutina «${r.name}» borrada.` });
        this.reloadRoutines();
      },
      error: (err: HttpErrorResponse) => this.message.set({ ok: false, text: apiError(err, 'No se ha podido borrar.') }),
    });
  }

  saveRoutine(request: RoutineRequest): void {
    const current = this.editing();
    const call = current && current !== 'new' ? this.api.updateRoutine(current.id, request) : this.api.createRoutine(request);
    call.subscribe({
      next: (r) => {
        this.editing.set(null);
        this.message.set({ ok: true, text: `Rutina «${r.name}» guardada.` });
        this.reloadRoutines();
      },
      error: (err: HttpErrorResponse) =>
        this.message.set({ ok: false, text: apiError(err, 'No se ha podido guardar la rutina. Revisa los datos.') }),
    });
  }

  lastDone(r: Routine): string {
    if (!r.lastWorkoutAt) return 'Sin estrenar';
    const days = Math.floor((Date.now() - new Date(r.lastWorkoutAt).getTime()) / 86400000);
    return days === 0 ? 'Último entreno: hoy' : days === 1 ? 'Último entreno: ayer' : `Último entreno: hace ${days} días`;
  }

  // ---------- Recomendaciones ----------

  apply(a: RoutineAdjustment): void {
    this.busyKey.set(a.key);
    this.api.applySuggestion(a.key).subscribe({
      next: () => {
        this.busyKey.set(null);
        this.message.set({ ok: true, text: `Hecho: ${a.title.charAt(0).toLowerCase()}${a.title.slice(1)} en «${a.routineName}».` });
        this.reloadRoutines();
      },
      error: (err: HttpErrorResponse) => {
        this.busyKey.set(null);
        this.message.set({ ok: false, text: apiError(err, 'No se ha podido aplicar.') });
        this.loadRecommendations();
      },
    });
  }

  dismiss(key: string): void {
    this.busyKey.set(key);
    this.api.dismissSuggestion(key).subscribe({
      next: () => {
        this.busyKey.set(null);
        const r = this.recs();
        if (r) {
          this.recs.set({
            ...r,
            adjustments: r.adjustments.filter((a) => a.key !== key),
            routines: r.routines.filter((s) => s.key !== key),
          });
        }
      },
      error: () => this.busyKey.set(null),
    });
  }

  kindIcon(kind: string): string {
    return { SUBIR_PESO: '↑', BAJAR_PESO: '↓', CAMBIAR_EJERCICIO: '⇄', ANADIR_EJERCICIO: '+', AJUSTAR_REPETICIONES: '#' }[kind] ?? '•';
  }

  percent(v: number | null): number {
    return Math.round((v ?? 0) * 100);
  }

  // ---------- Ejercicios ----------

  loadExerciseHistory(force = false): void {
    if (this.exerciseHistory() && !force) return;
    this.api.getExerciseHistory().subscribe({
      next: (list) => this.exerciseHistory.set(new Map(list.map((h) => [h.exerciseId, h]))),
      error: () => this.exerciseHistory.set(new Map()),
    });
  }

  toggleExercise(e: Exercise): void {
    const open = this.openExercise() === e.id ? null : e.id;
    this.openExercise.set(open);
    const h = this.exerciseHistory()?.get(e.id);
    // La gráfica solo tiene sentido con peso y al menos un entreno
    if (open && e.usesWeight && h?.bestOneRepMax) {
      if (this.progressFor()?.id !== e.id) this.toggleProgress(e.id, e.name);
    } else {
      this.progressFor.set(null);
    }
  }

  /** Músculos de un ejercicio para el mapa: principal 1, secundarios 0,5. */
  exerciseMuscles(e: Exercise): MuscleLoad[] {
    return [
      { muscle: e.muscleGroup, label: e.muscleLabel, sets: 1 },
      ...e.secondaryMuscles.filter((m) => m !== e.muscleGroup).map((m) => ({
        muscle: m,
        label: this.exMuscles().find((x) => x.id === m)?.label ?? m,
        sets: 0.5,
      })),
    ];
  }

  // ---------- Historial ----------

  /** Abre (o cierra) la gráfica de progreso de un ejercicio. */
  toggleProgress(id: number, name: string): void {
    if (this.progressFor()?.id === id) {
      this.progressFor.set(null);
      return;
    }
    this.progressFor.set({ id, name });
    this.progress.set([]);
    this.api.getExerciseProgress(id).subscribe((points) => this.progress.set(points));
  }

  /** Línea del 1RM estimado en un SVG de 600×180 (con margen para las etiquetas). */
  private buildChart(points: ProgressPoint[]) {
    if (points.length === 0) return null;
    const W = 600, H = 180, PAD = 28;
    const values = points.map((p) => p.oneRepMax);
    const min = Math.min(...values), max = Math.max(...values);
    const span = max - min || 1;
    const x = (i: number) => (points.length === 1 ? W / 2 : PAD + (i * (W - 2 * PAD)) / (points.length - 1));
    const y = (v: number) => H - PAD - ((v - min) / span) * (H - 2 * PAD);
    const dots = points.map((p, i) => ({ x: x(i), y: y(p.oneRepMax), p }));
    const first = values[0], last = values[values.length - 1];
    return {
      path: dots.map((d, i) => (i ? 'L' : 'M') + d.x.toFixed(1) + ' ' + d.y.toFixed(1)).join(' '),
      dots,
      min,
      max,
      gain: first > 0 ? Math.round(((last - first) / first) * 100) : 0,
      first: points[0],
      last: points[points.length - 1],
    };
  }

  // ---------- Registro semanal ----------

  /** Cambia de semana: -1 la anterior, 1 la siguiente, 0 la actual. */
  shiftWeek(step: number): void {
    const w = this.week();
    if (!w) return;
    let start: string | undefined;
    if (step !== 0) {
      const d = new Date(w.weekStart + 'T12:00:00');
      d.setDate(d.getDate() + 7 * step);
      start = d.toISOString().slice(0, 10);
    }
    this.weekLoading.set(true);
    this.api.getWeekSummary(start).subscribe({
      next: (s) => {
        this.week.set(s);
        this.weekLoading.set(false);
      },
      error: () => this.weekLoading.set(false),
    });
  }

  weekRange(w: WeekSummary): string {
    const a = new Date(w.weekStart + 'T12:00:00');
    const b = new Date(a);
    b.setDate(a.getDate() + 6);
    const f = (d: Date) => d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
    return `${f(a)} – ${f(b)}`;
  }

  dayInitial(iso: string): string {
    return ['D', 'L', 'M', 'X', 'J', 'V', 'S'][new Date(iso + 'T12:00:00').getDay()];
  }

  dayNum(iso: string): number {
    return new Date(iso + 'T12:00:00').getDate();
  }

  isToday(iso: string): boolean {
    const t = new Date();
    return iso === `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  }

  /** Diferencia con la semana anterior, con signo (vacío si no hay cambio). */
  delta(key: keyof WeekTotals, w: WeekSummary): { text: string; up: boolean } | null {
    const diff = w.totals[key] - w.previous[key];
    // En la semana en curso solo se celebra lo que ya supera a la anterior
    if (w.current && diff <= 0) return null;
    if (Math.abs(diff) < 0.5) return null;
    const text = key === 'volumeKg' ? this.kg(Math.abs(diff)) : key === 'minutes' ? this.duration(Math.abs(diff)) : String(Math.round(Math.abs(diff)));
    return { text: (diff > 0 ? '+' : '−') + text, up: diff > 0 };
  }

  duration(min: number): string {
    return min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min} min`;
  }

  /** Vuelve a hacer la rutina de un entreno pasado. */
  repeat(w: Workout): void {
    void this.router.navigate(['/entrenar/entreno', w.routineId ?? 'libre']);
  }

  async deleteWorkout(w: Workout): Promise<void> {
    const ok = await this.dialogs.confirm({
      title: '¿Borrar este entreno?',
      message: `«${w.name}» del ${this.dateLabel(w.startedAt)}. Sus series dejarán de contar en tus récords y estadísticas.`,
      confirmLabel: 'Borrar entreno',
      danger: true,
    });
    if (!ok) return;
    this.api.deleteWorkout(w.id).subscribe(() => {
      this.workouts.update((list) => list.filter((x) => x.id !== w.id));
      this.api.getTrainingStats().subscribe((s) => this.stats.set(s));
      this.api.getWeekSummary(this.week()?.weekStart).subscribe((s) => this.week.set(s));
      this.loadRecommendations();
      this.exerciseHistory.set(null);
    });
  }

  dateLabel(iso: string): string {
    return new Date(iso).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
  }

  weekLabel(iso: string): string {
    return new Date(iso + 'T00:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  }

  kg(v: number): string {
    return v >= 1000 ? (v / 1000).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' t' : Math.round(v).toLocaleString('es-ES') + ' kg';
  }

  num(v: number): string {
    return v.toLocaleString('es-ES', { maximumFractionDigits: 1 });
  }

  // ---------- Perfil ----------

  toggle<T>(list: T[], value: T): void {
    const i = list.indexOf(value);
    if (i >= 0) list.splice(i, 1);
    else list.push(value);
  }

  saveProfile(): void {
    this.profileError.set('');
    if (this.form.availableDays.length === 0) {
      this.profileError.set('Marca al menos un día en el que puedas entrenar.');
      return;
    }
    const payload: SportProfile = {
      ...this.form,
      heightCm: this.form.heightCm ? Number(this.form.heightCm) : null,
      weightKg: this.form.weightKg ? Number(this.form.weightKg) : null,
    };
    this.savingProfile.set(true);
    this.api.saveSportProfile(payload).subscribe({
      next: (p) => {
        this.savingProfile.set(false);
        this.profile.set(p);
        this.form = structuredClone(p);
        this.message.set({ ok: true, text: 'Perfil guardado. Hemos actualizado tus recomendaciones.' });
        this.tab.set('recomendado');
        this.loadRecommendations();
      },
      error: (err: HttpErrorResponse) => {
        this.savingProfile.set(false);
        this.profileError.set(apiError(err, 'No se ha podido guardar el perfil.'));
      },
    });
  }

  muscleOf(group: MuscleGroup): string {
    return this.exercises().find((e) => e.muscleGroup === group)?.muscleLabel ?? group;
  }
}
