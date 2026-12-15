import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Business } from '../../../core/services/business';
import { LATE_CANCEL_HOURS } from '../../../core/services/gym-api';
import { TranslatePipe } from '../../../core/i18n/i18n';
import { Brand } from '../brand/brand';

/**
 * Panel oscuro de la izquierda en entrar, crear cuenta y activar cuenta (solo en escritorio):
 * lo que te da tener cuenta, con la línea de pulso y el logo abajo.
 */
@Component({
  selector: 'app-auth-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe, Brand],
  template: `
    @let b = business.settings();
    <div class="panel">
      <p class="kicker">{{ 'Con tu cuenta' | t }}</p>
      <h2>{{ 'Todo tu entreno, en un solo sitio.' | t }}</h2>

      <ol class="perks">
        @if (b.moduleClasses) {
          <li>
            <strong>{{ 'Reserva en tres toques' | t }}</strong>
            <span>{{ 'Elige día y hora; si no puedes ir, cancela gratis hasta {h} horas antes.' | t: { h: lateHours } }}</span>
          </li>
        }
        @if (b.moduleTraining) {
          <li>
            <strong>{{ 'Apunta cada serie' | t }}</strong>
            <span>{{ 'Peso y repeticiones desde el móvil, con tus récords y tu progreso.' | t }}</span>
          </li>
          <li>
            <strong>{{ 'Rutinas que se adaptan a ti' | t }}</strong>
            <span>{{ 'Según tu objetivo, tu cuerpo y lo que les funciona a socios como tú.' | t }}</span>
          </li>
        }
      </ol>

      <div class="foot">
        <svg viewBox="0 0 400 60" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 30 H150 L168 30 L182 6 L200 54 L216 16 L228 30 H400" />
        </svg>
        <app-brand class="logo" />
      </div>
    </div>
  `,
  styles: `
    :host {
      display: none;
    }

    @media (min-width: 1000px) {
      :host {
        display: block;
        grid-column: 1;
        grid-row: 1;
        align-self: start;
        position: sticky;
        top: calc(var(--header-height) + 24px);
        height: calc(100vh - var(--header-height) - 56px);
      }
    }

    .panel {
      position: relative;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      height: 100%;
      padding: 112px 44px 40px;
      overflow: hidden;
      border-radius: var(--radius-lg);
      background:
        radial-gradient(circle at 90% 8%, rgba(255, 90, 54, 0.55) 0%, rgba(255, 90, 54, 0) 40%),
        linear-gradient(160deg, #23262e 0%, #16181d 100%);
      box-shadow: var(--shadow-lift);
      color: #fff;
    }

    .kicker {
      margin: 0 0 12px;
      color: var(--gold);
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.14em;
      text-transform: uppercase;
    }

    h2 {
      max-width: 14ch;
      margin: 0 0 32px;
      font-family: var(--font-display);
      font-size: clamp(30px, 3vw, 44px);
      font-weight: 800;
      line-height: 1.05;
      letter-spacing: -0.02em;
    }

    .perks {
      display: grid;
      gap: 20px;
      margin: 0;
      padding: 0;
      list-style: none;
      counter-reset: perk;
    }

    .perks li {
      display: grid;
      grid-template-columns: 40px 1fr;
      column-gap: 14px;
      counter-increment: perk;
    }

    .perks li::before {
      content: counter(perk, decimal-leading-zero);
      grid-row: span 2;
      color: var(--gold);
      font-family: var(--font-display);
      font-size: 22px;
      font-weight: 800;
      line-height: 1.2;
    }

    .perks strong {
      font-size: 16px;
    }

    .perks span {
      color: rgba(255, 255, 255, 0.66);
      font-size: 14px;
      line-height: 1.5;
    }

    .foot {
      display: grid;
      gap: 18px;
      margin-top: auto;
      padding-top: 28px;
    }

    .foot svg {
      width: 100%;
      height: 40px;
      fill: none;
      stroke: var(--gold);
      stroke-width: 2.5;
      stroke-linejoin: round;
    }

    .logo {
      --logo-h: 54px;
      color: #fff;
    }

    @media (max-height: 760px) {
      .panel {
        padding-top: 96px;
      }

      .perks span {
        display: none;
      }
    }
  `,
})
export class AuthPanel {
  readonly business = inject(Business);
  readonly lateHours = LATE_CANCEL_HOURS;
}
