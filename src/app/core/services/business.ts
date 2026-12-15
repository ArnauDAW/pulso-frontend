import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { API_BASE_URL } from './gym-api';

export type BusinessType = 'GIMNASIO' | 'CROSSFIT' | 'YOGA_PILATES' | 'ARTES_MARCIALES' | 'ESTUDIO' | 'OTRO';

/** Configuración del negocio que edita el admin en «Mi negocio» (marca blanca). */
export interface BusinessSettings {
  name: string;
  businessType: BusinessType;
  businessTypeLabel?: string;
  tagline: string;
  primaryColor: string;
  logoUrl: string | null;
  classTerm: string;
  classTermPlural: string;
  memberTerm: string;
  memberTermPlural: string;
  street: string | null;
  city: string | null;
  postalCode: string | null;
  phone: string | null;
  email: string | null;
  instagramUrl: string | null;
  moduleClasses: boolean;
  moduleTraining: boolean;
  moduleFees: boolean;
  updatedAt?: string;
}

export const BUSINESS_TYPE_LABELS: Record<BusinessType, string> = {
  GIMNASIO: 'Gimnasio',
  CROSSFIT: 'Box de CrossFit',
  YOGA_PILATES: 'Estudio de yoga y pilates',
  ARTES_MARCIALES: 'Artes marciales',
  ESTUDIO: 'Estudio boutique / entrenamiento personal',
  OTRO: 'Otro',
};

/** Valores que se proponen al elegir el tipo de centro (el admin puede cambiarlos). */
export const BUSINESS_PRESETS: Record<BusinessType, Partial<BusinessSettings>> = {
  GIMNASIO: {
    tagline: 'Reserva tus clases y apunta tus rutinas en la misma app.',
    primaryColor: '#ff5a36', classTerm: 'Clase', classTermPlural: 'Clases', memberTerm: 'Socio', memberTermPlural: 'Socios',
    moduleClasses: true, moduleTraining: true, moduleFees: true,
  },
  CROSSFIT: {
    tagline: 'Reserva tu plaza en el WOD y registra tus marcas.',
    primaryColor: '#e11d2e', classTerm: 'WOD', classTermPlural: 'WODs', memberTerm: 'Atleta', memberTermPlural: 'Atletas',
    moduleClasses: true, moduleTraining: true, moduleFees: true,
  },
  YOGA_PILATES: {
    tagline: 'Reserva tu sesión y practica a tu ritmo.',
    primaryColor: '#3f8f6b', classTerm: 'Sesión', classTermPlural: 'Sesiones', memberTerm: 'Alumno', memberTermPlural: 'Alumnos',
    moduleClasses: true, moduleTraining: false, moduleFees: true,
  },
  ARTES_MARCIALES: {
    tagline: 'Reserva tu entrenamiento y sigue tu progreso en el tatami.',
    primaryColor: '#1f4fa3', classTerm: 'Entrenamiento', classTermPlural: 'Entrenamientos', memberTerm: 'Alumno', memberTermPlural: 'Alumnos',
    moduleClasses: true, moduleTraining: false, moduleFees: true,
  },
  ESTUDIO: {
    tagline: 'Entrenamiento en grupos reducidos, con tu plan personalizado.',
    primaryColor: '#8a4fff', classTerm: 'Sesión', classTermPlural: 'Sesiones', memberTerm: 'Cliente', memberTermPlural: 'Clientes',
    moduleClasses: true, moduleTraining: true, moduleFees: true,
  },
  OTRO: {},
};

/** Lo que había antes de que existiera la configuración (y lo que se usa si el servidor no responde). */
export const DEFAULT_BUSINESS: BusinessSettings = {
  name: 'PULSO',
  businessType: 'GIMNASIO',
  tagline: 'Reserva tus clases y apunta tus rutinas en la misma app.',
  primaryColor: '#ff5a36',
  logoUrl: null,
  classTerm: 'Clase',
  classTermPlural: 'Clases',
  memberTerm: 'Socio',
  memberTermPlural: 'Socios',
  street: 'Calle del Ritmo, 12',
  city: 'València',
  postalCode: '46000',
  phone: '+34 600 000 000',
  email: 'hola@pulso.test',
  instagramUrl: null,
  moduleClasses: true,
  moduleTraining: true,
  moduleFees: true,
};

const CACHE_KEY = 'pulso_business';

/**
 * Configuración del negocio para toda la web: nombre, colores, términos y módulos.
 * Se carga al arrancar (con la copia guardada se pinta al instante) y aplica el color de marca
 * a las variables CSS (--gold, --gold-soft, --gold-text).
 */
@Injectable({ providedIn: 'root' })
export class Business {
  private readonly http = inject(HttpClient);
  private readonly document = inject(DOCUMENT);

  readonly settings = signal<BusinessSettings>(this.cached() ?? DEFAULT_BUSINESS);
  readonly name = computed(() => this.settings().name);
  /** Sin logo propio y con el nombre de la demo: se usa el logo de PULSO. */
  readonly defaultBrand = computed(() => !this.settings().logoUrl && this.settings().name.trim().toUpperCase() === 'PULSO');
  readonly fullAddress = computed(() => {
    const s = this.settings();
    return [s.street, [s.postalCode, s.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  });

  constructor() {
    this.apply(this.settings());
  }

  /** «Clase» → «clase», pero las siglas se quedan como están («WOD»). */
  lower(term: string): string {
    return lowerTerm(term);
  }

  /** Se llama al arrancar la app; no la bloquea más de 1,5 s. */
  async load(): Promise<void> {
    try {
      const s = await firstValueFrom(this.http.get<BusinessSettings>(`${API_BASE_URL}/api/business`).pipe(timeout(1500)));
      this.set(s);
    } catch {
      // Sin servidor: se queda la copia guardada o la de la demo
    }
  }

  /** Tras guardar en el panel. */
  set(s: BusinessSettings): void {
    this.settings.set(s);
    this.apply(s);
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(s));
    } catch {
      /* modo privado */
    }
  }

  /** Pinta el color de marca sin guardarlo (vista previa del panel). */
  apply(s: BusinessSettings): void {
    const root = this.document.documentElement;
    const color = /^#[0-9a-f]{6}$/i.test(s.primaryColor) ? s.primaryColor : DEFAULT_BUSINESS.primaryColor;
    root.style.setProperty('--gold', color);
    root.style.setProperty('--gold-soft', mix(color, '#ffffff', 0.55));
    root.style.setProperty('--gold-text', mix(color, '#000000', 0.25));
  }

  private cached(): BusinessSettings | null {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      return raw ? { ...DEFAULT_BUSINESS, ...JSON.parse(raw) } : null;
    } catch {
      return null;
    }
  }
}

/** «Clase» → «clase»; las siglas («WOD», «HIIT») no se tocan. */
export function lowerTerm(term: string): string {
  return term.length > 1 && term === term.toUpperCase() ? term : term.toLowerCase();
}

/** Mezcla dos colores #rrggbb (amount = cuánto del segundo). */
export function mix(a: string, b: string, amount: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * amount).toString(16).padStart(2, '0')).join('');
}
