import { Component, OnInit, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { forkJoin } from 'rxjs';
import { Icon } from '../../../shared/panel/icon';
import { Dialogs } from '../../../shared/panel/dialogs';
import {
  AdminClient,
  DAY_LABELS,
  Exercise,
  GOAL_LABELS,
  GymApi,
  LEVEL_LABELS,
  RecommenderMetrics,
  RecommenderSettings,
  Routine,
  RoutineAdjustment,
  RoutineRequest,
  SportProfile,
  TrainingRecommendations,
  ZONE_LABELS,
} from '../../../core/services/gym-api';
import { RoutineEditor } from '../../entrenar/routine-editor';

/**
 * Rutinas: plantillas del gimnasio, las rutinas de cada socio (aplicarle cambios y ponerle
 * rutinas nuevas), métricas y, plegados, los parámetros del recomendador y el simulador de α.
 */
@Component({
  selector: 'app-admin-recomendador',
  imports: [Icon, FormsModule, RoutineEditor],
  templateUrl: './admin-recomendador.html',
  styleUrl: './admin-recomendador.css',
})
export class AdminRecomendador implements OnInit {
  private readonly api = inject(GymApi);
  private readonly dialogs = inject(Dialogs);

  /** Socio a explicar al abrir la pestaña (desde su ficha). */
  readonly clientId = input<number | null>(null);

  readonly days = signal(30);
  readonly metrics = signal<RecommenderMetrics | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');

  settings: RecommenderSettings = { alphaBase: 0.5, coldStartInteractions: 12, neighbors: 25, minCommon: 3, maxPerCategory: 2 };
  readonly savingSettings = signal(false);
  readonly settingsMessage = signal<{ ok: boolean; text: string } | null>(null);

  // Plantillas del gimnasio
  readonly templates = signal<Routine[]>([]);
  readonly exercises = signal<Exercise[]>([]);
  readonly editingTemplate = signal<Routine | 'new' | null>(null);
  readonly templateMessage = signal<{ ok: boolean; text: string } | null>(null);

  // Rutinas de un socio
  readonly clients = signal<AdminClient[]>([]);
  clientSearch = '';
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  readonly selectedClient = signal<AdminClient | null>(null);
  readonly clientRecs = signal<TrainingRecommendations | null>(null);
  readonly clientProfile = signal<SportProfile | null>(null);
  readonly clientRoutines = signal<Routine[]>([]);
  readonly loadingClient = signal(false);
  readonly activeRoutines = computed(() => this.clientRoutines().filter((r) => r.active));
  readonly archivedRoutines = computed(() => this.clientRoutines().filter((r) => !r.active));
  /** Lo que se está guardando (clave del cambio, 't' + plantilla o 'r' + rutina) para bloquear botones. */
  readonly busyKey = signal<string | null>(null);
  readonly memberMessage = signal<{ ok: boolean; text: string } | null>(null);
  otherTemplate: number | null = null;

  // Simulador: otro α base solo para este socio, sin guardar
  readonly simAlpha = signal<number | null>(null);
  readonly simRecs = signal<TrainingRecommendations | null>(null);
  readonly simulating = signal(false);
  private simTimer: ReturnType<typeof setTimeout> | null = null;

  readonly shownRecs = computed(() => this.simRecs() ?? this.clientRecs());
  readonly realRank = computed(() => new Map((this.clientRecs()?.routines ?? []).map((r, i) => [r.templateId, i + 1])));

  readonly maxMembers = computed(() => Math.max(1, ...(this.metrics()?.templates ?? []).map((t) => t.members)));

  constructor() {
    effect(() => {
      const id = this.clientId();
      if (id) this.explain(id);
    });
  }

  ngOnInit(): void {
    this.loadMetrics();
    this.loadTemplates();
    this.searchClients();
  }

  loadMetrics(): void {
    this.loading.set(true);
    this.error.set('');
    this.api.getRecommenderMetrics(this.days()).subscribe({
      next: (metrics) => {
        this.metrics.set(metrics);
        this.settings = { ...metrics.settings };
        this.loading.set(false);
      },
      error: () => {
        this.error.set('No se han podido cargar las métricas del recomendador.');
        this.loading.set(false);
      },
    });
  }

  loadTemplates(): void {
    forkJoin({ templates: this.api.getTemplates(), exercises: this.api.getExercises() }).subscribe({
      next: ({ templates, exercises }) => {
        this.templates.set(templates);
        this.exercises.set(exercises);
      },
    });
  }

  changeDays(days: number): void {
    this.days.set(days);
    this.loadMetrics();
  }

  saveSettings(): void {
    if (this.savingSettings()) return;
    this.savingSettings.set(true);
    this.settingsMessage.set(null);
    const request: RecommenderSettings = {
      alphaBase: Number(this.settings.alphaBase),
      coldStartInteractions: Number(this.settings.coldStartInteractions),
      neighbors: Number(this.settings.neighbors),
      minCommon: Number(this.settings.minCommon),
      maxPerCategory: Number(this.settings.maxPerCategory),
    };
    this.api.updateRecommenderSettings(request).subscribe({
      next: (saved) => {
        this.savingSettings.set(false);
        this.settings = { ...saved };
        this.settingsMessage.set({ ok: true, text: 'Parámetros guardados: se aplican en la siguiente recomendación.' });
        this.loadMetrics();
        const client = this.selectedClient();
        if (client) this.explain(client.id);
      },
      error: (error: HttpErrorResponse) => {
        this.savingSettings.set(false);
        this.settingsMessage.set({ ok: false, text: error.error?.message ?? 'No se han podido guardar los parámetros.' });
      },
    });
  }

  // ---------- Plantillas ----------

  saveTemplate(request: RoutineRequest): void {
    const current = this.editingTemplate();
    const call = current && current !== 'new' ? this.api.updateTemplate(current.id, request) : this.api.createTemplate(request);
    call.subscribe({
      next: (t) => {
        this.editingTemplate.set(null);
        this.templateMessage.set({ ok: true, text: `Rutina del gimnasio «${t.name}» guardada. Los socios ya pueden añadirla.` });
        this.loadTemplates();
      },
      error: (error: HttpErrorResponse) =>
        this.templateMessage.set({ ok: false, text: error.error?.message ?? 'No se ha podido guardar la rutina.' }),
    });
  }

  async deleteTemplate(t: Routine): Promise<void> {
    const ok = await this.dialogs.confirm({
      title: `¿Borrar la rutina del gimnasio «${t.name}»?`,
      message: t.members > 0 ? `La usan ${t.members} socios: conservarán su copia.` : undefined,
      confirmLabel: 'Borrar rutina',
      danger: true,
    });
    if (!ok) return;
    this.api.deleteTemplate(t.id).subscribe({
      next: () => {
        this.templateMessage.set({ ok: true, text: `«${t.name}» borrada.` });
        this.loadTemplates();
      },
      error: (error: HttpErrorResponse) =>
        this.templateMessage.set({ ok: false, text: error.error?.message ?? 'No se ha podido borrar.' }),
    });
  }

  // ---------- Rutinas de un socio ----------

  searchClients(): void {
    this.api.getAdminClients(this.clientSearch).subscribe({
      next: (clients) => this.clients.set(clients.slice(0, 40)),
    });
  }

  /** Busca mientras se escribe, sin lanzar una petición por tecla. */
  onClientSearch(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.searchClients(), 250);
  }

  clearClient(): void {
    this.resetSimulation();
    this.selectedClient.set(null);
    this.clientRecs.set(null);
    this.clientProfile.set(null);
    this.clientRoutines.set([]);
    this.memberMessage.set(null);
    this.otherTemplate = null;
  }

  /** refresh=true tras un cambio: recalcula sin vaciar lo que se ve ni el aviso. */
  explain(clientId: number, refresh = false): void {
    this.resetSimulation();
    this.loadingClient.set(true);
    if (!refresh) {
      this.clientRecs.set(null);
      this.memberMessage.set(null);
      this.otherTemplate = null;
    }
    const known = this.clients().find((c) => c.id === clientId);
    if (known) this.selectedClient.set(known);
    forkJoin({
      recs: this.api.getClientRecommendations(clientId, 5),
      profile: this.api.getClientSportProfile(clientId),
      routines: this.api.getClientRoutines(clientId),
      client: this.api.getAdminClient(clientId),
    }).subscribe({
      next: ({ recs, profile, routines, client }) => {
        this.selectedClient.set(client);
        this.clientRecs.set(recs);
        this.clientProfile.set(profile);
        this.clientRoutines.set(routines);
        this.loadingClient.set(false);
      },
      error: () => {
        this.loadingClient.set(false);
        this.error.set('No se han podido calcular las recomendaciones de ese socio.');
      },
    });
  }

  applyChange(change: RoutineAdjustment): void {
    const client = this.selectedClient();
    if (!client || this.busyKey()) return;
    this.busyKey.set(change.key);
    this.api.applyClientSuggestion(client.id, change.key).subscribe({
      next: () => this.afterChange(client.id, `Aplicado en «${change.routineName}»: ${change.title}.`),
      error: (error: HttpErrorResponse) => this.failChange(error, 'No se ha podido aplicar el cambio.'),
    });
  }

  dismissChange(change: RoutineAdjustment): void {
    const client = this.selectedClient();
    if (!client || this.busyKey()) return;
    this.busyKey.set(change.key);
    this.api.dismissClientSuggestion(client.id, change.key).subscribe({
      next: () => this.afterChange(client.id, 'Descartado. No se le volverá a proponer en 30 días.'),
      error: (error: HttpErrorResponse) => this.failChange(error, 'No se ha podido descartar.'),
    });
  }

  /** Aplica uno detrás de otro (cada cambio se recalcula en el servidor antes de aplicarse). */
  applyAll(): void {
    const client = this.selectedClient();
    const changes = this.clientRecs()?.adjustments ?? [];
    if (!client || this.busyKey() || changes.length === 0) return;
    this.busyKey.set('all');
    let done = 0;
    const next = (i: number): void => {
      if (i >= changes.length) {
        this.afterChange(client.id, done === changes.length
          ? `Aplicados los ${done} cambios en sus rutinas.`
          : `Aplicados ${done} de ${changes.length} cambios: el resto ya no hacía falta.`);
        return;
      }
      this.api.applyClientSuggestion(client.id, changes[i].key).subscribe({
        next: () => { done++; next(i + 1); },
        error: () => next(i + 1),
      });
    };
    next(0);
  }

  assign(templateId: number, name: string, recommended: boolean): void {
    const client = this.selectedClient();
    if (!client || this.busyKey()) return;
    this.busyKey.set('t' + templateId);
    this.api.assignTemplateToClient(client.id, templateId, recommended).subscribe({
      next: () => {
        this.otherTemplate = null;
        this.afterChange(client.id, `${client.name} ya tiene «${name}» en su app, adaptada a su nivel.`);
      },
      error: (error: HttpErrorResponse) => this.failChange(error, 'No se ha podido poner la rutina.'),
    });
  }

  assignOther(): void {
    const template = this.templates().find((t) => t.id === this.otherTemplate);
    if (template) this.assign(template.id, template.name, false);
  }

  setRoutineActive(routine: Routine, active: boolean): void {
    const client = this.selectedClient();
    if (!client || this.busyKey()) return;
    this.busyKey.set('r' + routine.id);
    this.api.setClientRoutineActive(client.id, routine.id, active).subscribe({
      next: () => this.afterChange(client.id, active
        ? `«${routine.name}» vuelve a estar en sus rutinas.`
        : `«${routine.name}» quitada. La puedes volver a poner cuando quieras.`),
      error: (error: HttpErrorResponse) => this.failChange(error, 'No se ha podido cambiar la rutina.'),
    });
  }

  private afterChange(clientId: number, text: string): void {
    this.busyKey.set(null);
    this.memberMessage.set({ ok: true, text });
    this.explain(clientId, true);
    this.loadMetrics();
  }

  private failChange(error: HttpErrorResponse, fallback: string): void {
    this.busyKey.set(null);
    this.memberMessage.set({ ok: false, text: error.error?.message ?? fallback });
  }

  hasTemplate(templateId: number): boolean {
    return this.activeRoutines().some((r) => r.templateId === templateId);
  }

  fitLabel(score: number): string {
    return score >= 0.75 ? 'Le encaja muy bien' : score >= 0.55 ? 'Le encaja bien' : 'Le puede servir';
  }

  lastWorkoutText(routine: Routine): string {
    if (!routine.lastWorkoutAt) return 'aún no la ha usado';
    const days = Math.floor((Date.now() - new Date(routine.lastWorkoutAt).getTime()) / 86400000);
    const when = days <= 0 ? 'hoy' : days === 1 ? 'ayer' : `hace ${days} días`;
    return `${routine.workouts} entrenos, el último ${when}`;
  }

  initials(name: string): string {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
  }

  onSimAlpha(value: number): void {
    this.simAlpha.set(value);
    if (this.simTimer) clearTimeout(this.simTimer);
    // Espera a que el deslizador se quede quieto para no lanzar una petición por píxel
    this.simTimer = setTimeout(() => this.runSimulation(), 250);
  }

  resetSimulation(): void {
    if (this.simTimer) clearTimeout(this.simTimer);
    this.simAlpha.set(null);
    this.simRecs.set(null);
  }

  private runSimulation(): void {
    const client = this.selectedClient();
    const alpha = this.simAlpha();
    if (!client || alpha === null) return;
    this.simulating.set(true);
    this.api.getClientRecommendations(client.id, 5, alpha).subscribe({
      next: (recs) => {
        if (this.simAlpha() !== null) this.simRecs.set(recs);
        this.simulating.set(false);
      },
      error: () => this.simulating.set(false),
    });
  }

  rankMove(templateId: number, position: number): { text: string; tone: 'up' | 'down' | 'new' | '' } {
    if (!this.simRecs()) return { text: '', tone: '' };
    const before = this.realRank().get(templateId);
    if (!before) return { text: 'nueva', tone: 'new' };
    const diff = before - position;
    if (diff > 0) return { text: '↑' + diff, tone: 'up' };
    if (diff < 0) return { text: '↓' + -diff, tone: 'down' };
    return { text: '', tone: '' };
  }

  percent(value: number | null | undefined): number {
    return Math.round((value ?? 0) * 100);
  }

  num(value: number): string {
    return value.toLocaleString('es-ES', { maximumFractionDigits: 1 });
  }

  profileText(profile: SportProfile): string {
    const parts = [GOAL_LABELS[profile.goal], LEVEL_LABELS[profile.level]];
    if (profile.heightCm && profile.weightKg) parts.push(`${profile.heightCm} cm · ${this.num(profile.weightKg)} kg`);
    if (profile.availableDays?.length) parts.push(profile.availableDays.map((d) => DAY_LABELS[d].slice(0, 3)).join(' '));
    if (profile.injuries?.length) parts.push('lesión: ' + profile.injuries.map((z) => ZONE_LABELS[z].toLowerCase()).join(', '));
    return parts.join(' · ');
  }

  /** Curva α(n) para un SVG de 300×110. */
  curvePath(): string {
    const { points, max } = this.alphaCurve();
    return points
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${((p.n / max) * 290 + 5).toFixed(1)},${(105 - p.alpha * 100).toFixed(1)}`)
      .join(' ');
  }

  curveX(n: number): number {
    return (n / this.alphaCurve().max) * 290 + 5;
  }

  /** Cómo baja α con los entrenos del socio (se recalcula con los valores del formulario). */
  private alphaCurve(): { points: { n: number; alpha: number }[]; max: number } {
    const base = Number(this.settings.alphaBase);
    const n0 = Math.max(1, Number(this.settings.coldStartInteractions));
    const max = Math.max(n0 + 4, 12);
    const points = Array.from({ length: max + 1 }, (_, n) => ({
      n,
      alpha: n === 0 ? 1 : 1 - (1 - base) * Math.min(1, n / n0),
    }));
    return { points, max };
  }
}
