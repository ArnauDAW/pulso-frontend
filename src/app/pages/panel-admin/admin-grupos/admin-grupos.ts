import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, forkJoin } from 'rxjs';
import { Icon } from '../../../shared/panel/icon';
import { Dialogs } from '../../../shared/panel/dialogs';
import { Modal } from '../../../shared/panel/modal';
import {
  AdminClient,
  ClassSlot,
  GroupAnswers,
  GroupScheduleResult,
  GroupSlot,
  GymApi,
  TrainingGroup,
} from '../../../core/services/gym-api';

const DAYS_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const FMT_DATE = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
const FMT_SESSION = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });

/** Duraciones típicas de un grupo: en días a sumar al inicio. */
const DURATIONS = [
  { label: '1 semana', days: 6 },
  { label: '2 semanas', days: 13 },
  { label: '1 mes', days: 27 },
  { label: '3 meses', days: 83 },
];

type Mode = 'create' | 'member' | 'guest' | null;

const dateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const addDays = (key: string, days: number) => {
  const [y, m, d] = key.split('-').map(Number);
  return dateKey(new Date(y, m - 1, d + days));
};

/**
 * Grupos de entreno fijos: los mismos socios en las mismas sesiones semanales durante
 * una semana, un mes… Sus plazas se reservan solas y cada socio confirma si va.
 * Se puede apuntar a alguien a una sola sesión (paga por clase o solo viene ese día).
 */
@Component({
  selector: 'app-admin-grupos',
  imports: [Icon, FormsModule, NgTemplateOutlet, Modal],
  templateUrl: './admin-grupos.html',
  styleUrl: './admin-grupos.css',
})
export class AdminGrupos implements OnInit {
  private readonly api = inject(GymApi);
  private readonly dialogs = inject(Dialogs);

  readonly durations = DURATIONS;
  readonly days = DAYS_SHORT;

  readonly groups = signal<TrainingGroup[]>([]);
  readonly slots = signal<ClassSlot[]>([]);
  readonly clients = signal<AdminClient[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly showEnded = signal(false);
  readonly expanded = signal<number | null>(null);

  readonly mode = signal<Mode>(null);
  /** Grupo sobre el que se añade un socio fijo o un invitado. */
  readonly target = signal<TrainingGroup | null>(null);
  readonly search = signal('');

  form = this.emptyForm();
  readonly selectedSlots = signal<ReadonlySet<number>>(new Set());
  readonly selectedMembers = signal<ReadonlySet<number>>(new Set());
  pickedClient: number | null = null;
  pickedSession = '';

  readonly activeGroups = computed(() => this.groups().filter((g) => g.active));
  readonly endedGroups = computed(() => this.groups().filter((g) => !g.active));

  /** Sesiones del horario agrupadas por día, para elegirlas con casillas. */
  readonly slotsByDay = computed(() =>
    DAYS_SHORT.map((label, i) => ({
      label,
      slots: this.slots()
        // El entrenamiento personal (1 o 2 plazas) no tiene sentido como grupo
        .filter((s) => s.dayOfWeek === i + 1 && s.format !== 'PERSONAL')
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    })).filter((day) => day.slots.length),
  );

  readonly bookableClients = computed(() =>
    this.clients()
      .filter((c) => !c.blocked)
      .sort((a, b) => a.name.localeCompare(b.name, 'es')),
  );

  /** Socios que encajan con el buscador; los ya elegidos van primero. */
  readonly matchingClients = computed(() => {
    const q = this.plain(this.search());
    const chosen = this.selectedMembers();
    // Los fijos del grupo no salen: ya tienen plaza en todas las sesiones
    const exclude = new Set(this.target()?.members.map((m) => m.id) ?? []);
    return this.bookableClients()
      .filter((c) => !exclude.has(c.id))
      .filter((c) => !q || this.plain(`${c.name} ${c.email}`).includes(q))
      .sort((a, b) => Number(chosen.has(b.id)) - Number(chosen.has(a.id)))
      .slice(0, 40);
  });

  /** El aforo más pequeño de las sesiones elegidas: el máximo de socios fijos. */
  readonly maxMembers = computed(() => {
    const chosen = this.slots().filter((s) => this.selectedSlots().has(s.id));
    return chosen.length ? Math.min(...chosen.map((s) => s.capacity)) : null;
  });

  /** Próximas sesiones del grupo elegido, para apuntar a un invitado. */
  readonly guestSessions = computed(() => {
    const group = this.target();
    if (!group) return [];
    const now = new Date();
    const out: { value: string; label: string }[] = [];
    const today = dateKey(now);
    let day = group.startDate > today ? group.startDate : today;
    while (day <= group.endDate && out.length < 30) {
      const [y, m, d] = day.split('-').map(Number);
      const weekday = ((new Date(y, m - 1, d).getDay() + 6) % 7) + 1;
      for (const slot of group.slots.filter((s) => s.dayOfWeek === weekday)) {
        const value = `${day}T${slot.startTime.slice(0, 5)}:00`;
        if (new Date(value) > now) {
          out.push({ value, label: `${FMT_SESSION.format(new Date(value))}, ${slot.startTime.slice(0, 5)} · ${slot.className}` });
        }
      }
      day = addDays(day, 1);
    }
    return out;
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    forkJoin({ groups: this.api.getGroups(), slots: this.api.getWeeklyClasses(), clients: this.api.getAdminClients() }).subscribe({
      next: ({ groups, slots, clients }) => {
        this.groups.set(groups);
        this.slots.set(slots);
        this.clients.set(clients);
        this.loading.set(false);
      },
      error: (e: HttpErrorResponse) => {
        this.loading.set(false);
        this.error.set(
          e.status === 404 ? 'El servidor no tiene aún los grupos: reinícialo para cargar la última versión.' : 'No se han podido cargar los grupos.',
        );
      },
    });
  }

  // ── Textos ──

  schedule(group: TrainingGroup): string {
    const byTime = new Map<string, GroupSlot[]>();
    for (const slot of group.slots) {
      const key = `${slot.className}|${slot.startTime.slice(0, 5)}`;
      byTime.set(key, [...(byTime.get(key) ?? []), slot]);
    }
    return [...byTime.entries()]
      .map(([key, list]) => {
        const [name, time] = key.split('|');
        return `${list.map((s) => DAYS_SHORT[s.dayOfWeek - 1]).join(' · ')} ${time} · ${name}`;
      })
      .join(' / ');
  }

  period(group: TrainingGroup): string {
    return `${FMT_DATE.format(new Date(group.startDate))} – ${FMT_DATE.format(new Date(group.endDate))}`;
  }

  sessionLabel(iso: string): string {
    return `${FMT_SESSION.format(new Date(iso))}, ${iso.slice(11, 16)}`;
  }

  percent(answers: GroupAnswers, key: keyof GroupAnswers): number {
    const total = answers.going + answers.notGoing + answers.pending;
    return total ? (answers[key] / total) * 100 : 0;
  }

  slotLabel(slot: ClassSlot): string {
    return `${slot.startTime.slice(0, 5)} ${slot.className}`;
  }

  // ── Crear ──

  newGroup(): void {
    this.form = this.emptyForm();
    this.selectedSlots.set(new Set());
    this.selectedMembers.set(new Set());
    this.search.set('');
    this.target.set(null);
    this.error.set('');
    this.mode.set('create');
  }

  toggleSlot(id: number): void {
    const next = new Set(this.selectedSlots());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selectedSlots.set(next);
  }

  toggleMember(id: number): void {
    const next = new Set(this.selectedMembers());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selectedMembers.set(next);
  }

  setDuration(days: number): void {
    this.form.durationDays = days;
    this.form.endDate = addDays(this.form.startDate, days);
  }

  onStartChange(): void {
    if (this.form.durationDays !== null) this.form.endDate = addDays(this.form.startDate, this.form.durationDays);
  }

  save(): void {
    const slotIds = [...this.selectedSlots()];
    const memberIds = [...this.selectedMembers()];
    if (!this.form.name.trim() || !slotIds.length || !memberIds.length || !this.form.endDate) {
      this.error.set('Pon un nombre, elige al menos una sesión y un socio, y hasta cuándo dura.');
      return;
    }
    const max = this.maxMembers();
    if (max !== null && memberIds.length > max) {
      this.error.set(`Has elegido ${memberIds.length} socios y la sesión más pequeña tiene ${max} plazas.`);
      return;
    }
    this.run(
      this.api.createGroup({ name: this.form.name.trim(), slotIds, memberIds, startDate: this.form.startDate, endDate: this.form.endDate }),
      (r) => `Grupo «${r.group.name}» creado: ${r.created} plazas reservadas${this.skippedText(r)}. Cada socio confirmará si va.`,
    );
  }

  // ── Acciones sobre un grupo ──

  openAdd(group: TrainingGroup, mode: 'member' | 'guest'): void {
    this.target.set(group);
    this.pickedClient = null;
    this.pickedSession = '';
    this.search.set('');
    this.error.set('');
    this.mode.set(mode);
  }

  pickClient(id: number): void {
    this.pickedClient = id;
  }

  saveAdd(): void {
    const group = this.target();
    if (!group || !this.pickedClient) {
      this.error.set('Elige un socio.');
      return;
    }
    if (this.mode() === 'guest') {
      if (!this.pickedSession) {
        this.error.set('Elige la sesión a la que viene.');
        return;
      }
      this.run(this.api.addGroupGuest(group.id, this.pickedClient, this.pickedSession), (r) => {
        const guest = r.group.guests.find((g) => g.userId === this.pickedClient);
        return `${guest?.name ?? 'El socio'} viene a «${r.group.name}» el ${this.sessionLabel(this.pickedSession)}.`;
      });
    } else {
      this.run(this.api.addGroupMember(group.id, this.pickedClient), (r) => {
        const member = r.group.members.find((m) => m.id === this.pickedClient);
        return `${member?.name ?? 'El socio'} entra en «${r.group.name}»: ${r.created} plazas reservadas${this.skippedText(r)}.`;
      });
    }
  }

  async extend(group: TrainingGroup, days: number, label: string): Promise<void> {
    const endDate = addDays(group.endDate, days + 1);
    const ok = await this.dialogs.confirm({
      title: `¿Ampliar «${group.name}» ${label} más?`,
      message: `Se reservan las sesiones hasta el ${FMT_DATE.format(new Date(endDate))} para los ${group.members.length} socios fijos.`,
      confirmLabel: 'Ampliar',
    });
    if (!ok) return;
    this.run(this.api.extendGroup(group.id, endDate), (r) => `«${r.group.name}» ampliado: ${r.created} plazas nuevas${this.skippedText(r)}.`);
  }

  async removeMember(group: TrainingGroup, member: { id: number; name: string }): Promise<void> {
    const ok = await this.dialogs.confirm({
      title: `¿Sacar a ${member.name} de «${group.name}»?`,
      message: 'Se liberan sus plazas en las próximas sesiones del grupo, sin gastar clase de su plan.',
      confirmLabel: 'Sacar del grupo',
      danger: true,
    });
    if (!ok) return;
    this.api.removeGroupMember(group.id, member.id).subscribe({
      next: (updated) => {
        this.replace(updated);
        this.message.set(`${member.name} ya no está en «${updated.name}».`);
      },
      error: (e: HttpErrorResponse) => this.error.set(e.error?.message ?? 'No se ha podido sacar al socio.'),
    });
  }

  async end(group: TrainingGroup): Promise<void> {
    const ok = await this.dialogs.confirm({
      title: `¿Terminar «${group.name}»?`,
      message: 'Se liberan todas sus plazas futuras (sin gastar clase). Lo que ya ha pasado se queda como está.',
      confirmLabel: 'Terminar grupo',
      danger: true,
    });
    if (!ok) return;
    this.api.endGroup(group.id).subscribe({
      next: (updated) => {
        this.replace(updated);
        this.message.set(`«${updated.name}» terminado.`);
      },
      error: (e: HttpErrorResponse) => this.error.set(e.error?.message ?? 'No se ha podido terminar el grupo.'),
    });
  }

  close(): void {
    this.mode.set(null);
    this.target.set(null);
    this.error.set('');
  }

  // ── Internos ──

  private run(request: Observable<GroupScheduleResult>, text: (r: GroupScheduleResult) => string): void {
    this.saving.set(true);
    this.error.set('');
    request.subscribe({
      next: (result) => {
        this.saving.set(false);
        this.replace(result.group);
        this.expanded.set(result.group.id);
        this.message.set(text(result));
        this.close();
      },
      error: (e: HttpErrorResponse) => {
        this.saving.set(false);
        this.error.set(e.error?.message ?? 'No se ha podido guardar.');
      },
    });
  }

  private replace(group: TrainingGroup): void {
    const list = this.groups();
    this.groups.set(list.some((g) => g.id === group.id) ? list.map((g) => (g.id === group.id ? group : g)) : [group, ...list]);
  }

  private skippedText(r: GroupScheduleResult): string {
    return r.skipped ? ` (${r.skipped} no se pudieron: sesión llena, gimnasio cerrado u otra clase a esa hora)` : '';
  }

  private emptyForm() {
    const start = dateKey(new Date());
    return { name: '', startDate: start, endDate: addDays(start, 27), durationDays: 27 as number | null };
  }

  private plain(text: string): string {
    return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
  }
}
