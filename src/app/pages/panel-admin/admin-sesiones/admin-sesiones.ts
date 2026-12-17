import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { catchError, forkJoin, of } from 'rxjs';
import { Icon } from '../../../shared/panel/icon';
import { Dialogs } from '../../../shared/panel/dialogs';
import {
  ClassSlot,
  SlotOccupancy,
  ClassSlotRequest,
  GymClass,
  GymApi,
  TrainingGroup,
  ClassFormat, FORMAT_DEFAULT_CAPACITY, FORMAT_LABELS, FORMAT_MAX_CAPACITY } from '../../../core/services/gym-api';

const DAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

interface SlotForm {
  classId: number | null;
  dayOfWeek: number;
  startTime: string;
  coach: string;
  room: string;
  capacity: number;
}

/**
 * Horario semanal de clases: cada fila es una sesión fija (clase, día, hora,
 * monitor, sala y aforo). De aquí salen las sesiones que reservan los socios.
 */
@Component({
  selector: 'app-admin-sesiones',
  imports: [Icon, FormsModule],
  templateUrl: './admin-sesiones.html',
  styleUrl: './admin-sesiones.css',
})
export class AdminSesiones implements OnInit {
  private readonly api = inject(GymApi);
  private readonly dialogs = inject(Dialogs);

  readonly dayNames = DAY_NAMES;
  readonly slots = signal<ClassSlot[]>([]);
  /** Ocupación de las últimas 4 semanas por id de hueco. */
  readonly occupancy = signal<Map<number, SlotOccupancy>>(new Map());

  /** Media de todas las sesiones con datos (ponderada por plazas). */
  readonly averageOccupancy = computed(() => {
    const list = [...this.occupancy().values()].filter((o) => o.sessions > 0);
    const booked = list.reduce((sum, o) => sum + o.averageBooked, 0);
    const capacity = list.reduce((sum, o) => sum + o.capacity, 0);
    return capacity ? Math.round((booked / capacity) * 100) : null;
  });

  /** Las sesiones que casi siempre se llenan (≥ 90 %): candidatas a abrir otra igual. */
  readonly fullSlots = computed(() =>
    this.slots().filter((slot) => (this.occupancy().get(slot.id)?.occupancy ?? 0) >= 0.9),
  );

  occupancyPercent(slotId: number): number | null {
    const o = this.occupancy().get(slotId);
    return o && o.sessions > 0 ? Math.round(o.occupancy * 100) : null;
  }

  dayShort(dayOfWeek: number): string {
    return DAY_NAMES[dayOfWeek - 1].slice(0, 3).toLowerCase();
  }

  occupancyTone(percent: number): 'low' | 'mid' | 'high' {
    return percent >= 85 ? 'high' : percent >= 50 ? 'mid' : 'low';
  }
  readonly classes = signal<GymClass[]>([]);
  /** Grupos fijos activos: cada sesión enseña los que entrenan en ella. */
  readonly groups = signal<TrainingGroup[]>([]);
  readonly groupsBySlot = computed(() => {
    const map = new Map<number, string[]>();
    for (const group of this.groups()) {
      if (!group.active) continue;
      for (const slot of group.slots) map.set(slot.id, [...(map.get(slot.id) ?? []), group.name]);
    }
    return map;
  });
  readonly loading = signal(true);
  readonly error = signal('');
  readonly message = signal('');
  readonly saving = signal(false);

  readonly showForm = signal(false);
  editingId: number | null = null;
  form: SlotForm = this.emptyForm();

  readonly byDay = computed(() =>
    DAY_NAMES.map((name, index) => ({
      name,
      dayOfWeek: index + 1,
      slots: this.slots()
        .filter((slot) => slot.dayOfWeek === index + 1)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    })),
  );

  readonly coaches = computed(() => [...new Set(this.slots().map((s) => s.coach))].sort());
  readonly rooms = computed(() => [...new Set(this.slots().map((s) => s.room))].sort());

  readonly totalCapacity = computed(() => this.slots().reduce((sum, s) => sum + s.capacity, 0));

  /** Carga y rendimiento de cada monitor: sesiones y horas semanales, ocupación y faltas (4 semanas). */
  readonly coachStats = computed(() => {
    const occupancy = this.occupancy();
    const byCoach = new Map<string, ClassSlot[]>();
    for (const slot of this.slots()) byCoach.set(slot.coach, [...(byCoach.get(slot.coach) ?? []), slot]);
    return [...byCoach.entries()]
      .map(([coach, slots]) => {
        const data = slots.map((s) => occupancy.get(s.id)).filter((o): o is SlotOccupancy => !!o && o.sessions > 0);
        const booked = data.reduce((sum, o) => sum + o.averageBooked, 0);
        const capacity = data.reduce((sum, o) => sum + o.capacity, 0);
        const attended = data.reduce((sum, o) => sum + o.attended, 0);
        const noShows = data.reduce((sum, o) => sum + o.noShows, 0);
        return {
          coach,
          sessions: slots.length,
          hours: (slots.reduce((sum, s) => sum + s.durationMinutes, 0) / 60).toLocaleString('es-ES', { maximumFractionDigits: 1 }),
          classes: [...new Set(slots.map((s) => s.className))].sort(),
          occupancy: capacity ? Math.round((booked / capacity) * 100) : null,
          noShowRate: attended + noShows ? Math.round((noShows / (attended + noShows)) * 100) : null,
        };
      })
      .sort((a, b) => b.sessions - a.sessions || a.coach.localeCompare(b.coach));
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    forkJoin({
      slots: this.api.getWeeklyClasses(),
      classes: this.api.getAdminClasses(),
      occupancy: this.api.getSlotOccupancy(4).pipe(catchError(() => of([] as SlotOccupancy[]))),
      groups: this.api.getGroups().pipe(catchError(() => of([] as TrainingGroup[]))),
    }).subscribe({
      next: ({ slots, classes, occupancy, groups }) => {
        this.slots.set(slots);
        this.groups.set(groups);
        this.occupancy.set(new Map(occupancy.map((o) => [o.slotId, o])));
        this.classes.set(classes.filter((c) => c.active !== false));
        this.loading.set(false);
      },
      error: () => {
        this.error.set('No se ha podido cargar el horario de clases.');
        this.loading.set(false);
      },
    });
  }

  readonly formatLabels = FORMAT_LABELS;

  /** Formato de la clase elegida en el formulario. */
  selectedFormat(): ClassFormat {
    return this.classes().find((c) => c.id === Number(this.form.classId))?.format ?? 'GRUPAL';
  }

  maxCapacity(): number {
    return FORMAT_MAX_CAPACITY[this.selectedFormat()];
  }

  /** Al cambiar de clase, el aforo se ajusta a su formato (1 persona en entreno personal…). */
  onClassChange(): void {
    const format = this.selectedFormat();
    if (this.form.capacity > FORMAT_MAX_CAPACITY[format] || this.editingId === null) {
      this.form.capacity = FORMAT_DEFAULT_CAPACITY[format];
    }
  }

  private emptyForm(): SlotForm {
    return { classId: null, dayOfWeek: 1, startTime: '18:00', coach: '', room: '', capacity: 20 };
  }

  newSlot(dayOfWeek = 1): void {
    this.editingId = null;
    this.form = { ...this.emptyForm(), dayOfWeek };
    this.error.set('');
    this.showForm.set(true);
  }

  edit(slot: ClassSlot): void {
    this.editingId = slot.id;
    this.form = {
      classId: slot.classId,
      dayOfWeek: slot.dayOfWeek,
      startTime: slot.startTime.slice(0, 5),
      coach: slot.coach,
      room: slot.room,
      capacity: slot.capacity,
    };
    this.error.set('');
    this.showForm.set(true);
  }

  save(): void {
    if (this.saving()) return;
    const form = this.form;
    if (!form.classId || !form.startTime || !form.coach.trim() || !form.room.trim() || form.capacity < 1) {
      this.error.set('Completa la clase, la hora, el monitor, la sala y el aforo.');
      return;
    }
    const request: ClassSlotRequest = {
      classId: Number(form.classId),
      dayOfWeek: Number(form.dayOfWeek),
      startTime: form.startTime.length === 5 ? `${form.startTime}:00` : form.startTime,
      coach: form.coach.trim(),
      room: form.room.trim(),
      capacity: Number(form.capacity),
    };
    this.saving.set(true);
    const call =
      this.editingId === null
        ? this.api.createSlot(request)
        : this.api.updateSlot(this.editingId, request);
    call.subscribe({
      next: () => {
        this.saving.set(false);
        this.showForm.set(false);
        this.message.set(this.editingId === null ? 'Sesión añadida al horario.' : 'Sesión actualizada.');
        this.load();
      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        this.error.set(error.error?.message ?? 'No se ha podido guardar la sesión.');
      },
    });
  }

  async remove(slot: ClassSlot): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      title: `¿Quitar ${slot.className} del ${DAY_NAMES[slot.dayOfWeek - 1].toLowerCase()} a las ${slot.startTime.slice(0, 5)}?`,
      message: 'Deja de ofrecerse en el horario. Las reservas que ya existan no se tocan.',
      confirmLabel: 'Quitar del horario',
      danger: true,
    });
    if (!confirmed) return;
    this.api.deleteSlot(slot.id).subscribe({
      next: () => {
        this.message.set('Sesión quitada del horario.');
        this.load();
      },
      error: () => this.error.set('No se ha podido quitar la sesión.'),
    });
  }
}
