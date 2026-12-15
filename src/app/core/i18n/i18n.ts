import { Injectable, Pipe, PipeTransform, inject } from '@angular/core';
import { formatDate } from '@angular/common';

type Params = Record<string, string | number | null | undefined>;

/**
 * Textos de la web. PULSO solo está en castellano: `t()` sustituye los
 * marcadores `{nombre}` por `params.nombre` y devuelve el propio texto.
 */
@Injectable({ providedIn: 'root' })
export class I18n {
  t(text: string, params?: Params): string {
    if (!params) return text;
    return text.replace(/\{(\w+)\}/g, (match, key: string) => (key in params ? String(params[key] ?? '') : match));
  }

  /** Igual que el DatePipe, en castellano. */
  date(value: string | number | Date | null | undefined, format: string): string {
    if (value === null || value === undefined || value === '') return '';
    return formatDate(value, format, 'es');
  }

  /** Para `toLocaleString` e `Intl`. */
  intlLocale(): string {
    return 'es-ES';
  }
}

/** `{{ 'Hola, {name}' | t: { name: userName } }}`. Puro: el texto no cambia. */
@Pipe({ name: 't' })
export class TranslatePipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(text: string | null | undefined, params?: Params): string {
    return text ? this.i18n.t(text, params) : '';
  }
}

/** `{{ fecha | ldate: 'EEEE d MMMM' }}`: como `date`, en castellano. */
@Pipe({ name: 'ldate' })
export class LocalizedDatePipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(value: string | number | Date | null | undefined, format = 'mediumDate'): string {
    return this.i18n.date(value, format);
  }
}
