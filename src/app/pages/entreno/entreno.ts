import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { TranslatePipe } from '../../core/i18n/i18n';
import { BodyMap } from '../../shared/components/body-map/body-map';
import { DialogHost, Dialogs } from '../../shared/panel/dialogs';
import { Exercise, GymApi, LastSets, MuscleGroup, MuscleLoad, Routine, Workout } from '../../core/services/gym-api';

interface LogSet {
  weight: number | null;
  reps: number | null;
  done: boolean;
}

interface LogExercise {
  exerciseId: number;
  repsMin: number;
  repsMax: number;
  restSeconds: number;
  sets: LogSet[];
}

/** Entreno en curso: se guarda en localStorage para no perderlo si se recarga la página. */
interface Draft {
  routineId: number | null;
  name: string;
  startedAt: string;
  notes: string;
  items: LogExercise[];
}

const DRAFT_KEY = 'pulso_entreno';
/** Barra olímpica y discos que suele haber en la sala (kg). */
const BAR_KG = 20;
const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];

function localIso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/**
 * Registro de un entreno, al estilo de las apps de gimnasio: series con peso y repeticiones
 * (rellenadas con lo de la última vez), marcar hechas, temporizador de descanso y resumen.
 */
@Component({
  selector: 'app-entreno',
  imports: [FormsModule, RouterLink, TranslatePipe, BodyMap, DialogHost],
  templateUrl: './entreno.html',
  styleUrl: './entreno.css',
})
export class Entreno implements OnInit, OnDestroy {
  private readonly api = inject(GymApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly loading = signal(true);
  readonly error = signal('');
  readonly saving = signal(false);
  readonly summary = signal<Workout | null>(null);
  private readonly dialogs = inject(Dialogs);
  /** Aviso de récord que aparece unos segundos al marcar una serie. */
  readonly prToast = signal<string | null>(null);
  private prTimer: ReturnType<typeof setTimeout> | null = null;

  readonly draft = signal<Draft | null>(null);
  readonly exercises = signal<Map<number, Exercise>>(new Map());
  readonly last = signal<Map<number, LastSets>>(new Map());

  readonly now = signal(Date.now());
  readonly restEnd = signal<number | null>(null);
  readonly restTotal = signal(0);
  readonly picking = signal(false);
  pickQuery = '';
  readonly pickText = signal('');

  private timer: ReturnType<typeof setInterval> | null = null;

  readonly elapsed = computed(() => {
    const d = this.draft();
    if (!d) return '0:00';
    const secs = Math.max(0, Math.floor((this.now() - new Date(d.startedAt).getTime()) / 1000));
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  });

  readonly restLeft = computed(() => {
    const end = this.restEnd();
    return end === null ? 0 : Math.max(0, Math.ceil((end - this.now()) / 1000));
  });

  readonly showMuscles = signal(false);

  /** Músculos de las series ya marcadas (1 por serie como principal, 0,5 como secundario). */
  readonly liveMuscles = computed<MuscleLoad[]>(() => {
    const d = this.draft();
    this.progress(); // se recalcula al marcar series
    if (!d) return [];
    const load = new Map<MuscleGroup, MuscleLoad>();
    const add = (muscle: MuscleGroup, label: string, v: number) => {
      const m = load.get(muscle) ?? { muscle, label, sets: 0 };
      m.sets += v;
      load.set(muscle, m);
    };
    for (const item of d.items) {
      const e = this.ex(item.exerciseId);
      if (!e) continue;
      const done = item.sets.filter((s) => s.done).length;
      if (!done) continue;
      add(e.muscleGroup, e.muscleLabel, done);
      for (const m of e.secondaryMuscles ?? []) if (m !== e.muscleGroup) add(m, m, done * 0.5);
    }
    return [...load.values()];
  });

  readonly progress = computed(() => {
    const d = this.draft();
    if (!d) return { done: 0, total: 0, volume: 0 };
    let done = 0;
    let total = 0;
    let volume = 0;
    for (const item of d.items) {
      for (const s of item.sets) {
        total++;
        if (s.done) {
          done++;
          volume += (s.weight ?? 0) * (s.reps ?? 0);
        }
      }
    }
    return { done, total, volume };
  });

  readonly pickList = computed(() => {
    const text = this.pickText().trim().toLowerCase();
    const inDraft = new Set(this.draft()?.items.map((i) => i.exerciseId) ?? []);
    return [...this.exercises().values()].filter((e) => !inDraft.has(e.id) && (!text || e.name.toLowerCase().includes(text)));
  });

  ngOnInit(): void {
    void this.start();
  }

  private async start(): Promise<void> {
    const param = this.route.snapshot.paramMap.get('id') ?? 'libre';
    const routineId = param === 'libre' ? null : Number(param);
    const saved = this.readDraft();

    if (saved && saved.routineId !== routineId) {
      const resume = await this.dialogs.confirm({
        title: 'Tienes un entreno sin terminar',
        message: `«${saved.name}» sigue abierto. Si empiezas otro, se descartará.`,
        confirmLabel: 'Continuarlo',
        cancelLabel: 'Descartar y empezar',
      });
      if (resume) {
        void this.router.navigate(['/entrenar/entreno', saved.routineId ?? 'libre'], { replaceUrl: true }).then(() => this.start());
        return;
      }
      localStorage.removeItem(DRAFT_KEY);
    }

    forkJoin({
      exercises: this.api.getExercises(),
      last: this.api.getLastSets(),
      routine: routineId ? this.api.getRoutine(routineId) : of(null),
    }).subscribe({
      next: ({ exercises, last, routine }) => {
        this.exercises.set(new Map(exercises.map((e) => [e.id, e])));
        this.last.set(new Map(last.map((l) => [l.exerciseId, l])));
        const resumed = this.readDraft();
        if (resumed && resumed.routineId === routineId) {
          this.draft.set(resumed);
        } else {
          this.draft.set(this.fromRoutine(routine));
          this.persist();
        }
        this.loading.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.error.set(err.status === 404 || err.status === 403 ? 'No se ha encontrado la rutina.' : 'No se ha podido preparar el entreno.');
        this.loading.set(false);
      },
    });

    this.timer = setInterval(() => {
      this.now.set(Date.now());
      const end = this.restEnd();
      if (end !== null && Date.now() >= end) {
        this.restEnd.set(null);
        this.restOver();
      }
    }, 1000);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.prTimer) clearTimeout(this.prTimer);
  }

  private fromRoutine(routine: Routine | null): Draft {
    const items: LogExercise[] = (routine?.exercises ?? []).map((x) => {
      const last = this.last().get(x.exerciseId);
      return {
        exerciseId: x.exerciseId,
        repsMin: x.repsMin,
        repsMax: x.repsMax,
        restSeconds: x.restSeconds,
        sets: Array.from({ length: x.sets }, (_, i) => {
          const prev = last?.sets[i] ?? last?.sets[last.sets.length - 1];
          return {
            weight: x.targetWeightKg ?? (x.usesWeight ? (prev?.weightKg ?? null) : prev?.weightKg || null),
            reps: null,
            done: false,
          };
        }),
      };
    });
    return {
      routineId: routine?.id ?? null,
      name: routine?.name ?? 'Entreno libre',
      startedAt: localIso(new Date()),
      notes: '',
      items,
    };
  }

  private readDraft(): Draft | null {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      return raw ? (JSON.parse(raw) as Draft) : null;
    } catch {
      return null;
    }
  }

  persist(): void {
    const d = this.draft();
    if (d) localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
  }

  ex(id: number): Exercise | undefined {
    return this.exercises().get(id);
  }

  isCardio(item: LogExercise): boolean {
    return this.ex(item.exerciseId)?.equipment === 'CARDIO';
  }

  usesWeight(item: LogExercise): boolean {
    return this.ex(item.exerciseId)?.usesWeight ?? true;
  }

  /** Lo que hizo la última vez en esa serie, p. ej. «40 × 10». */
  /**
   * Discos que hay que poner en cada lado de la barra (olímpica de 20 kg) para el peso de la
   * próxima serie sin hacer. Solo en ejercicios con barra.
   */
  plates(item: LogExercise): { weight: number; plates: number[]; rest: number } | null {
    if (this.ex(item.exerciseId)?.equipment !== 'BARRA') return null;
    const set = item.sets.find((s) => !s.done && s.weight) ?? [...item.sets].reverse().find((s) => s.weight);
    const weight = set?.weight ?? 0;
    if (weight <= BAR_KG) return null;
    let side = (weight - BAR_KG) / 2;
    const plates: number[] = [];
    for (const p of PLATES) {
      while (side >= p - 1e-9) {
        plates.push(p);
        side -= p;
      }
    }
    return { weight, plates, rest: Math.round(side * 2 * 100) / 100 };
  }

  previous(item: LogExercise, index: number): string {
    const last = this.last().get(item.exerciseId);
    const s = last?.sets[index];
    if (!s) return '—';
    return this.usesWeight(item) || Number(s.weightKg) > 0 ? `${this.num(s.weightKg)} × ${s.reps}` : `${s.reps}`;
  }

  repsHint(item: LogExercise, index: number): number {
    const last = this.last().get(item.exerciseId)?.sets[index];
    return last ? Math.min(Math.max(last.reps, item.repsMin), item.repsMax) : item.repsMax;
  }

  toggleDone(item: LogExercise, index: number): void {
    const set = item.sets[index];
    if (!set.done) {
      if (set.reps === null || (set.reps as unknown) === '') set.reps = this.repsHint(item, index);
      if (set.weight === null || (set.weight as unknown) === '') {
        if (this.usesWeight(item)) {
          this.error.set('Pon el peso de la serie antes de marcarla.');
          return;
        }
        set.weight = 0; // sin lastre
      }
      this.error.set('');
      set.done = true;
      if (this.isPr(item, index)) {
        this.showPr(`${this.ex(item.exerciseId)?.name}: ${this.num(set.weight)} kg × ${set.reps}`);
      }
      // Copia el peso a las siguientes series vacías
      for (let j = index + 1; j < item.sets.length; j++) {
        if (!item.sets[j].done && item.sets[j].weight === null) item.sets[j].weight = set.weight;
      }
      if (item.restSeconds > 0 && !this.isCardio(item)) this.startRest(item.restSeconds);
    } else {
      set.done = false;
    }
    this.touch();
  }

  /** 1RM estimado (Epley), la misma fórmula que el servidor. */
  private oneRepMax(weight: number | null, reps: number | null): number {
    const w = Number(weight) || 0;
    const r = Number(reps) || 0;
    return r <= 0 ? 0 : r === 1 ? w : w * (1 + r / 30);
  }

  /**
   * Una serie hecha es récord si supera el mejor 1RM de siempre del ejercicio y
   * también a las series anteriores de hoy (así solo se marca la mejor subida).
   */
  isPr(item: LogExercise, index: number): boolean {
    const set = item.sets[index];
    if (!set.done || !this.usesWeight(item) || this.isCardio(item)) return false;
    const best = this.last().get(item.exerciseId)?.bestOneRepMax ?? 0;
    if (best <= 0) return false; // la primera vez que se hace no cuenta como récord
    const rm = this.oneRepMax(set.weight, set.reps);
    if (rm <= best + 0.05) return false;
    return item.sets.slice(0, index).every((s) => !s.done || this.oneRepMax(s.weight, s.reps) < rm);
  }

  private showPr(text: string): void {
    this.prToast.set(text);
    navigator.vibrate?.([80, 60, 80]);
    if (this.prTimer) clearTimeout(this.prTimer);
    this.prTimer = setTimeout(() => this.prToast.set(null), 4000);
  }

  /** Fin del descanso: vibración y un pitido corto (si el navegador lo permite). */
  private restOver(): void {
    navigator.vibrate?.(300);
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.4);
      osc.onended = () => void ctx.close();
    } catch {
      // Sin audio: basta con la vibración
    }
  }

  addSet(item: LogExercise): void {
    const lastSet = item.sets[item.sets.length - 1];
    if (item.sets.length >= 20) return;
    item.sets.push({ weight: lastSet?.weight ?? null, reps: null, done: false });
    this.touch();
  }

  removeSet(item: LogExercise, index: number): void {
    item.sets.splice(index, 1);
    if (item.sets.length === 0) this.removeExercise(item);
    this.touch();
  }

  removeExercise(item: LogExercise): void {
    const d = this.draft();
    if (!d) return;
    d.items = d.items.filter((i) => i !== item);
    this.touch();
  }

  addExercise(e: Exercise): void {
    const d = this.draft();
    if (!d) return;
    const last = this.last().get(e.id);
    const cardio = e.equipment === 'CARDIO';
    d.items.push({
      exerciseId: e.id,
      repsMin: cardio ? 15 : 8,
      repsMax: cardio ? 20 : 12,
      restSeconds: cardio ? 0 : 90,
      sets: Array.from({ length: cardio ? 1 : 3 }, (_, i) => ({
        weight: e.usesWeight ? (last?.sets[i]?.weightKg ?? last?.sets[0]?.weightKg ?? null) : last?.sets[i]?.weightKg || null,
        reps: null,
        done: false,
      })),
    });
    this.picking.set(false);
    this.pickQuery = '';
    this.pickText.set('');
    this.touch();
  }

  startRest(seconds: number): void {
    this.restTotal.set(seconds);
    this.restEnd.set(Date.now() + seconds * 1000);
  }

  addRest(seconds: number): void {
    const end = this.restEnd();
    if (end !== null) {
      this.restEnd.set(end + seconds * 1000);
      this.restTotal.update((t) => t + seconds);
    }
  }

  /** Avisa a las señales de que el borrador ha cambiado y lo guarda. */
  touch(): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, items: [...d.items] });
    this.persist();
  }

  async discard(): Promise<void> {
    const ok = await this.dialogs.confirm({
      title: '¿Descartar este entreno?',
      message: 'Se perderán las series que hayas apuntado.',
      confirmLabel: 'Descartar',
      cancelLabel: 'Seguir entrenando',
      danger: true,
    });
    if (!ok) return;
    localStorage.removeItem(DRAFT_KEY);
    void this.router.navigate(['/entrenar']);
  }

  async finish(): Promise<void> {
    const d = this.draft();
    if (!d) return;
    const sets = d.items.flatMap((item) => {
      let n = 0;
      return item.sets
        .filter((s) => s.done && s.reps !== null && Number(s.reps) >= 0)
        .map((s) => ({
          exerciseId: item.exerciseId,
          setNumber: ++n,
          weightKg: Number(s.weight) || 0,
          reps: Number(s.reps),
        }));
    });
    if (sets.length === 0) {
      this.error.set('Marca como hecha al menos una serie (✓) antes de terminar.');
      return;
    }
    const pending = this.progress().total - this.progress().done;
    if (pending > 0) {
      const ok = await this.dialogs.confirm({
        title: `Te quedan ${pending} ${pending === 1 ? 'serie' : 'series'} sin marcar`,
        message: 'Solo se guardan las series marcadas con ✓.',
        confirmLabel: 'Terminar igualmente',
        cancelLabel: 'Seguir entrenando',
      });
      if (!ok) return;
    }

    this.error.set('');
    this.saving.set(true);
    this.api
      .logWorkout({
        routineId: d.routineId,
        name: d.name,
        startedAt: d.startedAt,
        finishedAt: localIso(new Date()),
        notes: d.notes || undefined,
        sets,
      })
      .subscribe({
        next: (w) => {
          this.saving.set(false);
          localStorage.removeItem(DRAFT_KEY);
          this.restEnd.set(null);
          this.summary.set(w);
          window.scrollTo({ top: 0 });
        },
        error: (err: HttpErrorResponse) => {
          this.saving.set(false);
          this.error.set(err.error?.message || 'No se ha podido guardar el entreno. Tus series siguen aquí: inténtalo de nuevo.');
        },
      });
  }

  num(v: number | null): string {
    return (v ?? 0).toLocaleString('es-ES', { maximumFractionDigits: 2 });
  }

  kg(v: number): string {
    return Math.round(v).toLocaleString('es-ES') + ' kg';
  }

  timeLabel(secs: number): string {
    return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  }
}
