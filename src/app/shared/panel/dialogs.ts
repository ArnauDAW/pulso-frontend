import { ChangeDetectionStrategy, Component, Injectable, inject, signal } from '@angular/core';
import { TranslatePipe } from '../../core/i18n/i18n';
import { Modal } from './modal';

interface DialogOptions {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface PromptOptions extends DialogOptions {
  label: string;
  value?: string;
  maxLength?: number;
}

interface OpenDialog extends DialogOptions {
  input: { label: string; maxLength: number } | null;
  value: string;
  resolve: (value: string | null) => void;
}

/**
 * Preguntas al usuario dentro de los paneles, en lugar de `confirm()` y
 * `prompt()` del navegador. Las pinta `<app-dialog-host />`.
 */
@Injectable({ providedIn: 'root' })
export class Dialogs {
  readonly current = signal<OpenDialog | null>(null);

  async confirm(options: DialogOptions): Promise<boolean> {
    return (await this.open({ ...options, input: null, value: '' })) !== null;
  }

  /** Devuelve el texto escrito, o null si se cancela. */
  prompt({ label, value = '', maxLength = 100, ...options }: PromptOptions): Promise<string | null> {
    return this.open({ ...options, input: { label, maxLength }, value });
  }

  close(result: string | null): void {
    const dialog = this.current();
    this.current.set(null);
    dialog?.resolve(result);
  }

  private open(options: Omit<OpenDialog, 'resolve'>): Promise<string | null> {
    this.close(null);
    return new Promise((resolve) => this.current.set({ ...options, resolve }));
  }
}

@Component({
  selector: 'app-dialog-host',
  imports: [Modal, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (dialogs.current(); as dialog) {
      <dialog appModal class="modal modal-small" aria-labelledby="dialog-title" (dismissed)="dialogs.close(null)">
        <form (submit)="submit($event)">
          <h2 id="dialog-title">{{ dialog.title }}</h2>
          @if (dialog.message) {
            <p class="modal-message">{{ dialog.message }}</p>
          }
          @if (dialog.input; as input) {
            <label class="field">
              <span>{{ input.label }}</span>
              <input [value]="dialog.value" [maxLength]="input.maxLength" autofocus required />
            </label>
          }
          <div class="modal-actions">
            <button type="button" class="btn" (click)="dialogs.close(null)">
              {{ dialog.cancelLabel ?? ('Cancelar' | t) }}
            </button>
            <button type="submit" class="btn" [class.btn-primary]="!dialog.danger" [class.btn-danger-solid]="dialog.danger">
              {{ dialog.confirmLabel }}
            </button>
          </div>
        </form>
      </dialog>
    }
  `,
  // Estilos propios para que funcione también fuera de los paneles (entreno, rutinas…)
  styles: `
    dialog.modal { width: min(420px, calc(100vw - 32px)); margin: auto; padding: 24px; border: 0; border-radius: 20px;
      background: var(--paper, #fff); color: var(--ink, #18191c); box-shadow: 0 24px 70px rgba(24, 25, 28, 0.28); }
    dialog.modal::backdrop { background: rgba(24, 25, 28, 0.45); }
    h2 { margin: 0; font-size: 19px; font-weight: 750; overflow-wrap: anywhere; }
    .modal-message { margin: 8px 0 0; color: var(--muted, #6b6e76); white-space: pre-line; }
    .field { display: flex; flex-direction: column; gap: 6px; margin-top: 14px; font-size: 13px; font-weight: 650; }
    .field input { min-height: 42px; padding: 0 12px; border: 1px solid #d8d5cd; border-radius: 10px; font: inherit; }
    .modal-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 22px; }
    .btn { min-height: 42px; padding: 0 16px; border: 1px solid #d8d5cd; border-radius: 10px; background: var(--paper, #fff);
      color: var(--ink, #18191c); font: inherit; font-weight: 650; cursor: pointer; }
    .btn-primary { border-color: var(--ink, #18191c); background: var(--ink, #18191c); color: #fff; }
    .btn-danger-solid { border-color: var(--danger, #b3402e); background: var(--danger, #b3402e); color: #fff; }
    @media (max-width: 480px) { .modal-actions .btn { flex: 1 1 auto; } }
  `,
})
export class DialogHost {
  protected readonly dialogs = inject(Dialogs);

  protected submit(event: Event): void {
    event.preventDefault();
    const input = (event.target as HTMLFormElement).querySelector('input');
    this.dialogs.close(input?.value ?? '');
  }
}
