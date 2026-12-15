import { Component, OnInit, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '../../core/i18n/i18n';
import {
  Exercise,
  GOAL_LABELS,
  Goal,
  LEVEL_LABELS,
  Level,
  MuscleGroup,
  Routine,
  RoutineRequest,
} from '../../core/services/gym-api';

interface Row {
  exercise: Exercise;
  sets: number;
  repsMin: number;
  repsMax: number;
  restSeconds: number;
  targetWeightKg: number | null;
}

/**
 * Editor de rutinas: datos generales y lista de ejercicios (series, repeticiones,
 * descanso y peso objetivo) con buscador de la biblioteca. Lo usan el socio y el admin.
 */
@Component({
  selector: 'app-routine-editor',
  imports: [FormsModule, TranslatePipe],
  template: `
    <form class="editor" (ngSubmit)="submit()">
      <div class="editor-head">
        <h2>{{ (routine() ? 'Editar rutina' : 'Nueva rutina') | t }}</h2>
        <button type="button" class="link" (click)="cancel.emit()">{{ 'Cerrar' | t }}</button>
      </div>

      <div class="grid">
        <label class="wide">
          <span>{{ 'Nombre' | t }}</span>
          <input name="name" [(ngModel)]="name" maxlength="80" required placeholder="Ej.: Torso lunes" />
        </label>
        <label>
          <span>{{ 'Objetivo' | t }}</span>
          <select name="goal" [(ngModel)]="goal">
            @for (g of goals; track g) {
              <option [value]="g">{{ goalLabels[g] }}</option>
            }
          </select>
        </label>
        <label>
          <span>{{ 'Nivel' | t }}</span>
          <select name="level" [(ngModel)]="level">
            @for (l of levels; track l) {
              <option [value]="l">{{ levelLabels[l] }}</option>
            }
          </select>
        </label>
        <label>
          <span>{{ 'Días por semana' | t }}</span>
          <input type="number" name="days" min="1" max="7" [(ngModel)]="days" />
        </label>
        <label class="wide">
          <span>{{ 'Descripción' | t }} <em>({{ 'opcional' | t }})</em></span>
          <input name="description" [(ngModel)]="description" maxlength="300" />
        </label>
      </div>

      <h3>{{ 'Ejercicios' | t }} <small>{{ rows().length }} · {{ totalSets() }} {{ 'series' | t }}</small></h3>
      @if (rows().length === 0) {
        <p class="muted">{{ 'Añade ejercicios desde la biblioteca de abajo.' | t }}</p>
      }
      <ol class="rows">
        @for (row of rows(); track row.exercise.id; let i = $index; let first = $first; let last = $last) {
          <li class="row">
            <div class="row-name">
              <strong>{{ row.exercise.name }}</strong>
              <span>{{ row.exercise.muscleLabel }} · {{ row.exercise.equipmentLabel }}</span>
            </div>
            <label><span>{{ 'Series' | t }}</span><input type="number" min="1" max="10" [name]="'s' + i" [(ngModel)]="row.sets" /></label>
            <label>
              <span>{{ (row.exercise.equipment === 'CARDIO' ? 'Minutos' : 'Reps') | t }}</span>
              <span class="pair">
                <input type="number" min="1" max="100" [name]="'a' + i" [(ngModel)]="row.repsMin" />–<input type="number" min="1" max="100" [name]="'b' + i" [(ngModel)]="row.repsMax" />
              </span>
            </label>
            <label><span>{{ 'Descanso (s)' | t }}</span><input type="number" min="0" max="600" step="15" [name]="'r' + i" [(ngModel)]="row.restSeconds" /></label>
            @if (row.exercise.usesWeight) {
              <label><span>{{ 'Peso (kg)' | t }}</span><input type="number" min="0" max="999" step="0.5" [name]="'w' + i" [(ngModel)]="row.targetWeightKg" placeholder="—" /></label>
            } @else {
              <span class="noweight">{{ 'Sin peso' | t }}</span>
            }
            <div class="row-actions">
              <button type="button" [disabled]="first" (click)="move(i, -1)" aria-label="Subir">↑</button>
              <button type="button" [disabled]="last" (click)="move(i, 1)" aria-label="Bajar">↓</button>
              <button type="button" class="del" (click)="removeRow(i)" aria-label="Quitar">✕</button>
            </div>
          </li>
        }
      </ol>

      <div class="library">
        <div class="library-head">
          <strong>{{ 'Biblioteca de ejercicios' | t }}</strong>
          <input name="q" [(ngModel)]="query" placeholder="Buscar…" (ngModelChange)="q.set($event)" />
        </div>
        <div class="muscles">
          <button type="button" class="chip" [class.active]="muscle() === null" (click)="muscle.set(null)">{{ 'Todos' | t }}</button>
          @for (m of muscleGroups(); track m.group) {
            <button type="button" class="chip" [class.active]="muscle() === m.group" (click)="muscle.set(m.group)">{{ m.label }}</button>
          }
        </div>
        <ul class="picker">
          @for (ex of filtered(); track ex.id) {
            <li>
              <button type="button" (click)="add(ex)" [disabled]="inRoutine(ex.id)">
                <span>
                  <strong>{{ ex.name }}</strong>
                  <small>{{ ex.muscleLabel }} · {{ ex.equipmentLabel }} · {{ ex.levelLabel }}@if (ex.impact === 'ALTO') { · {{ 'alto impacto' | t }}}</small>
                </span>
                <b>{{ inRoutine(ex.id) ? '✓' : '+' }}</b>
              </button>
            </li>
          } @empty {
            <li class="muted">{{ 'No hay ejercicios con ese filtro.' | t }}</li>
          }
        </ul>
      </div>

      @if (error()) {
        <p class="error" role="alert">{{ error() | t }}</p>
      }
      <div class="actions">
        <button type="button" class="button button-outline" (click)="cancel.emit()">{{ 'Cancelar' | t }}</button>
        <button type="submit" class="button button-gold">{{ 'Guardar rutina' | t }}</button>
      </div>
    </form>
  `,
  styles: `
    .editor { display: grid; gap: 16px; padding: 24px; border-radius: var(--radius-lg); background: var(--paper); box-shadow: var(--shadow-soft); }
    .editor-head { display: flex; justify-content: space-between; align-items: center; }
    h2 { margin: 0; font-size: 22px; }
    h3 { margin: 6px 0 0; font-size: 17px; }
    h3 small { color: var(--muted); font-weight: 600; font-size: 13px; margin-left: 6px; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
    .grid .wide { grid-column: 1 / -1; }
    label { display: grid; gap: 4px; font-size: 13px; font-weight: 700; }
    label em { color: var(--muted); font-weight: 500; }
    input, select { padding: 9px 11px; border: 1px solid var(--sand); border-radius: var(--radius-sm); background: var(--paper); font: inherit; font-size: 14px; min-width: 0; }
    .rows { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; counter-reset: n; }
    .row { display: grid; grid-template-columns: minmax(150px, 1.6fr) 70px 130px 95px 95px auto; gap: 10px; align-items: end; padding: 12px; border: 1px solid var(--cream-deep); border-radius: var(--radius); }
    .row-name { display: grid; gap: 2px; align-self: center; }
    .row-name span { color: var(--muted); font-size: 12px; }
    .pair { display: flex; align-items: center; gap: 4px; }
    .pair input { width: 54px; }
    .noweight { align-self: center; color: var(--muted); font-size: 12px; }
    .row-actions { display: flex; gap: 4px; }
    .row-actions button { width: 30px; height: 34px; border: 1px solid var(--sand); border-radius: 8px; background: var(--paper); cursor: pointer; font-weight: 800; }
    .row-actions button:disabled { opacity: 0.35; cursor: default; }
    .row-actions .del { color: var(--danger); }
    .library { display: grid; gap: 10px; padding: 14px; border-radius: var(--radius); background: var(--cream); }
    .library-head { display: flex; justify-content: space-between; gap: 12px; align-items: center; }
    .library-head input { max-width: 240px; }
    .muscles { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip { padding: 5px 11px; border: 1px solid var(--sand); border-radius: var(--radius-pill); background: var(--paper); font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }
    .chip.active { background: var(--ink); border-color: var(--ink); color: var(--paper); }
    .picker { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 6px; max-height: 260px; overflow: auto; margin: 0; padding: 0; list-style: none; }
    .picker button { display: flex; width: 100%; justify-content: space-between; align-items: center; gap: 8px; padding: 9px 11px; border: 1px solid var(--sand); border-radius: var(--radius-sm); background: var(--paper); text-align: left; font: inherit; cursor: pointer; }
    .picker button:hover:not(:disabled) { border-color: var(--gold); }
    .picker button:disabled { opacity: 0.55; cursor: default; }
    .picker span { display: grid; gap: 1px; }
    .picker small { color: var(--muted); font-size: 12px; }
    .picker b { color: var(--gold-text); font-size: 18px; }
    .actions { display: flex; justify-content: flex-end; gap: 10px; }
    .link { border: 0; background: none; color: var(--gold-text); font: inherit; font-weight: 800; cursor: pointer; }
    .muted { color: var(--muted); margin: 0; }
    .error { color: var(--danger); margin: 0; }
    @media (max-width: 760px) {
      .grid { grid-template-columns: 1fr 1fr; }
      .row { grid-template-columns: 1fr 1fr; }
      .row-name { grid-column: 1 / -1; }
    }
  `,
})
export class RoutineEditor implements OnInit {
  readonly routine = input<Routine | null>(null);
  readonly exercises = input.required<Exercise[]>();
  readonly save = output<RoutineRequest>();
  readonly cancel = output<void>();

  readonly goals = Object.keys(GOAL_LABELS) as Goal[];
  readonly levels = Object.keys(LEVEL_LABELS) as Level[];
  readonly goalLabels = GOAL_LABELS;
  readonly levelLabels = LEVEL_LABELS;

  name = '';
  description = '';
  goal: Goal = 'GANAR_MUSCULO';
  level: Level = 'PRINCIPIANTE';
  days = 3;
  query = '';

  readonly rows = signal<Row[]>([]);
  readonly q = signal('');
  readonly muscle = signal<MuscleGroup | null>(null);
  readonly error = signal('');

  readonly totalSets = computed(() => this.rows().reduce((s, r) => s + (Number(r.sets) || 0), 0));

  readonly muscleGroups = computed(() => {
    const seen = new Map<MuscleGroup, string>();
    for (const e of this.exercises()) if (!seen.has(e.muscleGroup)) seen.set(e.muscleGroup, e.muscleLabel);
    return [...seen.entries()].map(([group, label]) => ({ group, label }));
  });

  readonly filtered = computed(() => {
    const text = this.q().trim().toLowerCase();
    const normalize = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    return this.exercises().filter(
      (e) => (this.muscle() === null || e.muscleGroup === this.muscle()) && (!text || normalize(e.name).includes(normalize(text))),
    );
  });

  ngOnInit(): void {
    const r = this.routine();
    if (!r) return;
    this.name = r.name;
    this.description = r.description ?? '';
    this.goal = r.goal;
    this.level = r.level;
    this.days = r.daysPerWeek;
    const byId = new Map(this.exercises().map((e) => [e.id, e]));
    this.rows.set(
      r.exercises
        .filter((x) => byId.has(x.exerciseId))
        .map((x) => ({
          exercise: byId.get(x.exerciseId)!,
          sets: x.sets,
          repsMin: x.repsMin,
          repsMax: x.repsMax,
          restSeconds: x.restSeconds,
          targetWeightKg: x.targetWeightKg,
        })),
    );
  }

  inRoutine(id: number): boolean {
    return this.rows().some((r) => r.exercise.id === id);
  }

  add(ex: Exercise): void {
    const cardio = ex.equipment === 'CARDIO';
    const range: [number, number] = cardio
      ? [15, 20]
      : this.goal === 'GANAR_MUSCULO'
        ? [8, 12]
        : this.goal === 'RESISTENCIA'
          ? [12, 20]
          : [10, 15];
    this.rows.update((rows) => [
      ...rows,
      { exercise: ex, sets: cardio ? 1 : 3, repsMin: range[0], repsMax: range[1], restSeconds: cardio ? 0 : ex.mechanics === 'COMPUESTO' ? 120 : 75, targetWeightKg: null },
    ]);
  }

  move(i: number, delta: number): void {
    this.rows.update((rows) => {
      const copy = [...rows];
      [copy[i], copy[i + delta]] = [copy[i + delta], copy[i]];
      return copy;
    });
  }

  removeRow(i: number): void {
    this.rows.update((rows) => rows.filter((_, j) => j !== i));
  }

  submit(): void {
    this.error.set('');
    if (!this.name.trim()) {
      this.error.set('Ponle un nombre a la rutina.');
      return;
    }
    if (this.rows().length === 0) {
      this.error.set('Añade al menos un ejercicio.');
      return;
    }
    const bad = this.rows().find((r) => Number(r.repsMin) > Number(r.repsMax) || !r.sets || !r.repsMin);
    if (bad) {
      this.error.set(`Revisa las series y repeticiones de ${bad.exercise.name}.`);
      return;
    }
    this.save.emit({
      name: this.name.trim(),
      description: this.description.trim() || null,
      goal: this.goal,
      level: this.level,
      daysPerWeek: Number(this.days) || 3,
      exercises: this.rows().map((r) => ({
        exerciseId: r.exercise.id,
        sets: Number(r.sets),
        repsMin: Number(r.repsMin),
        repsMax: Number(r.repsMax),
        restSeconds: Number(r.restSeconds) || 0,
        targetWeightKg: r.targetWeightKg === null || (r.targetWeightKg as unknown) === '' ? null : Number(r.targetWeightKg),
      })),
    });
  }
}
