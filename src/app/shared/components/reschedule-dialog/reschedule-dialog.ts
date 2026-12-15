import { I18n, TranslatePipe } from '../../../core/i18n/i18n';
import { Modal } from '../../panel/modal';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import {
  BookingResponse,
  ClassSession,
  GymApi,
  dateKey,
} from '../../../core/services/gym-api';

/** Días hacia delante en los que se buscan otras sesiones de la clase. */
const SEARCH_DAYS = 21;

/**
 * Ventana para pasar una reserva a otra sesión de la misma clase (otro día u
 * otra hora con plazas libres). La usan el panel del socio y el del administrador.
 */
@Component({
  selector: 'app-reschedule-dialog',
  imports: [TranslatePipe, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog appModal class="rs" aria-labelledby="rs-title" (dismissed)="closed.emit()">
      <header class="rs-header">
        <div>
          <span class="rs-eyebrow">{{ 'Cambiar de sesión' | t }}</span>
          <h2 id="rs-title">{{ booking().className }}</h2>
          <p>{{ 'Ahora:' | t }} {{ currentLabel() }}</p>
        </div>
        <button type="button" class="rs-close" (click)="closed.emit()" [attr.aria-label]="'Cerrar' | t">✕</button>
      </header>

      <div class="rs-list" aria-live="polite">
        @if (loading()) {
          <p class="rs-hint">{{ 'Buscando otras sesiones…' | t }}</p>
        } @else if (loadError()) {
          <p class="rs-error">{{ loadError() | t }}</p>
        } @else if (options().length === 0) {
          <p class="rs-hint">{{ 'No hay otras sesiones con plazas libres en las próximas semanas.' | t }}</p>
        } @else {
          @for (session of options(); track session.startTime) {
            <button
              type="button"
              class="rs-session"
              [class.selected]="selected()?.startTime === session.startTime"
              (click)="selected.set(session)"
            >
              <strong>{{ label(session.startTime) }}</strong>
              <span>
                {{ session.coach }} · {{ session.room }} · {{ session.free }}
                {{ (session.free === 1 ? 'plaza libre' : 'plazas libres') | t }}
              </span>
            </button>
          }
        }
      </div>

      @if (error()) {
        <p class="rs-error" role="alert">{{ error() | t }}</p>
      }

      <div class="rs-actions">
        <button type="button" class="rs-secondary" (click)="closed.emit()">{{ 'Cancelar' | t }}</button>
        <button type="button" class="rs-primary" [disabled]="!selected() || saving()" (click)="save()">
          {{ saving() ? ('Guardando…' | t) : selected() ? ('Cambiar a esta sesión' | t) : ('Elige una sesión' | t) }}
        </button>
      </div>
    </dialog>
  `,
  styles: `
    .rs::backdrop {
      background: rgba(22, 24, 29, 0.45);
    }

    .rs {
      max-width: none;
      margin: auto;
      border: 0;
      width: min(520px, calc(100vw - 24px));
      max-height: calc(100dvh - 32px);
      overflow-y: auto;
      padding: 22px;
      border-radius: 20px;
      background: #fff;
      color: var(--ink);
      box-shadow: 0 24px 60px rgba(22, 24, 29, 0.35);
      font-family: var(--font-body);
    }

    .rs-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;
    }

    .rs-eyebrow {
      color: var(--muted);
      font-size: 13px;
      font-weight: 650;
    }

    h2 {
      margin: 2px 0;
      font-size: 19px;
      font-weight: 750;
    }

    .rs-header p {
      margin: 0;
      color: var(--muted);
      font-size: 14px;
    }

    .rs-close {
      border: 0;
      background: none;
      font-size: 18px;
      cursor: pointer;
      color: var(--muted);
    }

    .rs-list {
      display: grid;
      gap: 8px;
      max-height: 340px;
      overflow-y: auto;
      margin-bottom: 14px;
    }

    .rs-session {
      display: grid;
      gap: 2px;
      padding: 12px 14px;
      border: 1px solid var(--sand);
      border-radius: 12px;
      background: #fff;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }

    .rs-session strong {
      font-size: 15px;
    }

    .rs-session span {
      color: var(--muted);
      font-size: 13px;
    }

    .rs-session.selected {
      border-color: var(--ink);
      box-shadow: inset 0 0 0 1px var(--ink);
    }

    .rs-hint,
    .rs-error {
      margin: 0;
      font-size: 14px;
    }

    .rs-hint {
      color: var(--muted);
    }

    .rs-error {
      color: var(--danger);
      margin-bottom: 10px;
    }

    .rs-actions {
      display: flex;
      justify-content: flex-end;
      gap: 10px;
    }

    .rs-actions button {
      min-height: 42px;
      padding: 0 18px;
      border-radius: 12px;
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }

    .rs-secondary {
      border: 1px solid var(--sand);
      background: #fff;
      color: var(--ink);
    }

    .rs-primary {
      border: 0;
      background: var(--ink);
      color: var(--paper);
    }

    .rs-primary:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    @media (max-width: 480px) {
      .rs {
        margin: auto 0 0;
        width: 100vw;
        padding-bottom: calc(22px + env(safe-area-inset-bottom));
        border-radius: 20px 20px 0 0;
      }
    }
  `,
})
export class RescheduleDialog implements OnInit {
  private readonly api = inject(GymApi);
  private readonly i18n = inject(I18n);

  readonly booking = input.required<BookingResponse>();
  readonly rescheduled = output<BookingResponse>();
  readonly closed = output<void>();

  readonly sessions = signal<ClassSession[]>([]);
  readonly loading = signal(false);
  readonly loadError = signal('');
  readonly selected = signal<ClassSession | null>(null);
  readonly saving = signal(false);
  readonly error = signal('');

  readonly currentLabel = computed(() => this.label(this.booking().startTime));

  /** Otras sesiones de la misma clase, con plazas y sin suspender. */
  readonly options = computed(() => {
    const booking = this.booking();
    const current = booking.startTime.slice(0, 16);
    return this.sessions().filter(
      (session) =>
        session.classId === booking.classId &&
        !session.suspended &&
        session.free > 0 &&
        session.startTime.slice(0, 16) !== current,
    );
  });

  ngOnInit(): void {
    this.load();
  }

  label(value: string): string {
    const day = new Date(value).toLocaleDateString(this.i18n.intlLocale(), {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
    const text = this.i18n.t('{day} a las {time}', { day, time: value.slice(11, 16) });
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  save(): void {
    const session = this.selected();
    if (!session || this.saving()) return;

    this.saving.set(true);
    this.error.set('');

    this.api.rescheduleBooking(this.booking().id, session.startTime).subscribe({
      next: (updated) => {
        this.saving.set(false);
        this.rescheduled.emit(updated);
      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        this.error.set(
          error.error?.message ??
            (error.status === 409
              ? 'Esa sesión acaba de llenarse. Elige otra.'
              : 'No se ha podido cambiar la sesión. Inténtalo de nuevo.'),
        );
        if (error.status === 409) this.load();
      },
    });
  }

  private load(): void {
    const to = new Date();
    to.setDate(to.getDate() + SEARCH_DAYS);
    this.loading.set(true);
    this.loadError.set('');
    this.api.getSessions(dateKey(new Date()), dateKey(to)).subscribe({
      next: (sessions) => {
        this.sessions.set(sessions);
        this.loading.set(false);
      },
      error: () => {
        this.loadError.set('No se han podido consultar las sesiones.');
        this.loading.set(false);
      },
    });
  }
}
