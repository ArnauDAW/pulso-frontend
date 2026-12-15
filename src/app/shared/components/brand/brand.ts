import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Business } from '../../../core/services/business';

/**
 * Logo del negocio: el que haya subido el admin, el de PULSO en la demo, o el nombre del centro
 * en letra grande con una marca del color de la casa.
 */
@Component({
  selector: 'app-brand',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (business.settings().logoUrl; as url) {
      <img class="brand-img" [src]="url" [alt]="business.name()" />
    } @else if (business.defaultBrand()) {
      <span class="brand-logo" role="img" [attr.aria-label]="business.name()"></span>
    } @else {
      <span class="brand-text"><i aria-hidden="true"></i>{{ business.name() }}</span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
    }
    .brand-img {
      display: block;
      height: var(--logo-h, 46px);
      max-width: 220px;
      object-fit: contain;
    }
    .brand-text {
      display: inline-flex;
      align-items: center;
      gap: 0.35em;
      font-family: var(--font-display);
      font-size: var(--brand-text-size, calc(var(--logo-h, 46px) * 0.5));
      font-weight: 900;
      line-height: 1;
      letter-spacing: -0.01em;
      text-transform: uppercase;
      white-space: var(--brand-text-wrap, nowrap);
    }
    .brand-text i {
      width: 0.42em;
      height: 1.05em;
      border-radius: 3px;
      background: var(--gold);
      transform: skewX(-12deg);
    }
  `,
})
export class Brand {
  readonly business = inject(Business);
}
