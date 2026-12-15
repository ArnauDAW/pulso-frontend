import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MuscleGroup, MuscleLoad } from '../../../core/services/gym-api';

/** Una zona del dibujo: a qué músculo pertenece, en qué vista está y su forma SVG. */
interface Zone {
  muscle: MuscleGroup | null;
  view: 'front' | 'back';
  kind: 'ellipse' | 'path' | 'rect';
  // ellipse: cx, cy, rx, ry, rot · rect: x, y, w, h, r · path: d
  a?: number[];
  d?: string;
}

/** Eje horizontal de cada figura: delante en x = 100 y detrás en x = 320. */
const F = 100;
const B = 320;

/** Simétrico de una elipse respecto al eje de su figura. */
function pair(muscle: MuscleGroup | null, view: 'front' | 'back', dx: number, cy: number, rx: number, ry: number, rot = 0): Zone[] {
  const axis = view === 'front' ? F : B;
  return [
    { muscle, view, kind: 'ellipse', a: [axis - dx, cy, rx, ry, rot] },
    { muscle, view, kind: 'ellipse', a: [axis + dx, cy, rx, ry, -rot] },
  ];
}

/** Simétrico de un trazado dibujado para el lado izquierdo (coordenadas relativas al eje). */
function mirror(muscle: MuscleGroup | null, view: 'front' | 'back', points: [number, number][]): Zone[] {
  const axis = view === 'front' ? F : B;
  const toPath = (sign: number) =>
    'M' + points.map(([x, y]) => `${axis + sign * x} ${y}`).join(' L') + ' Z';
  return [
    { muscle, view, kind: 'path', d: toPath(-1) },
    { muscle, view, kind: 'path', d: toPath(1) },
  ];
}

/** Silueta continua (cabeza, cuello, tronco, brazos y piernas) sobre la que se pintan los músculos. */
const TORSO: [number, number][] = [[9, 58], [24, 63], [35, 71], [33, 100], [27, 130], [25, 160], [29, 188], [16, 198], [0, 200]];
const BASE: Zone[] = (['front', 'back'] as const).flatMap((view) => {
  const x = view === 'front' ? F : B;
  const right = TORSO.map(([dx, y]) => `${x + dx} ${y}`);
  const left = [...TORSO].reverse().map(([dx, y]) => `${x - dx} ${y}`);
  return [
    { muscle: null, view, kind: 'ellipse', a: [x, 30, 17, 21, 0] } as Zone,
    { muscle: null, view, kind: 'rect', a: [x - 9, 46, 18, 16, 5] } as Zone,
    { muscle: null, view, kind: 'path', d: 'M' + [...right, ...left].join(' L') + ' Z' } as Zone,
    ...mirror(null, view, [[34, 67], [46, 70], [53, 88], [55, 128], [59, 168], [61, 190], [53, 198], [47, 194], [45, 170], [41, 132], [37, 100]]),
    ...mirror(null, view, [[28, 184], [2, 196], [4, 250], [6, 292], [8, 340], [8, 368], [22, 382], [24, 366], [25, 340], [27, 292], [29, 250]]),
  ];
});

/** Músculos: delante pecho, hombros, bíceps, core y cuádriceps; detrás espalda, tríceps, glúteos, isquios y gemelos. */
const MUSCLES: Zone[] = [
  // ---- Delante ----
  ...pair('HOMBROS', 'front', 33, 77, 13, 12),
  ...mirror('PECHO', 'front', [[1, 68], [24, 70], [30, 86], [24, 102], [1, 104]]),
  { muscle: 'CORE', view: 'front', kind: 'rect', a: [F - 13, 108, 26, 60, 8] },
  ...mirror('CORE', 'front', [[16, 108], [24, 108], [22, 140], [19, 166], [16, 166]]),
  ...pair('BICEPS', 'front', 41, 112, 9, 20, 6),
  ...pair('CUADRICEPS', 'front', 14, 228, 14, 40),
  ...pair('GEMELOS', 'front', 14, 322, 8, 30),
  // ---- Detrás ----
  ...pair('HOMBROS', 'back', 33, 77, 13, 12),
  { muscle: 'ESPALDA', view: 'back', kind: 'path', d: `M${B} 56 L${B - 24} 72 L${B} 98 L${B + 24} 72 Z` },
  ...mirror('ESPALDA', 'back', [[2, 100], [20, 82], [28, 100], [22, 134], [2, 140]]),
  { muscle: 'ESPALDA', view: 'back', kind: 'rect', a: [B - 11, 142, 22, 26, 6] },
  ...pair('TRICEPS', 'back', 41, 112, 9, 20, 6),
  ...pair('GLUTEOS', 'back', 12, 196, 13, 13),
  ...pair('ISQUIOS', 'back', 14, 240, 13, 32),
  ...pair('GEMELOS', 'back', 14, 316, 10, 28),
];

/**
 * Mapa del cuerpo (delante y detrás) con los grupos musculares coloreados según el trabajo:
 * cuantas más series, más intenso el color. Pasa el ratón por un músculo para ver sus series.
 */
@Component({
  selector: 'app-body-map',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <figure class="body-map" [class.compact]="compact()">
      <svg viewBox="0 0 420 392" role="img" [attr.aria-label]="ariaLabel()">
        @for (z of zones(); track $index) {
          @switch (z.kind) {
            @case ('ellipse') {
              <ellipse [attr.cx]="z.a![0]" [attr.cy]="z.a![1]" [attr.rx]="z.a![2]" [attr.ry]="z.a![3]"
                [attr.transform]="'rotate(' + z.a![4] + ' ' + z.a![0] + ' ' + z.a![1] + ')'"
                [attr.fill]="z.fill" [class.muscle]="!!z.muscle"><title>{{ z.title }}</title></ellipse>
            }
            @case ('rect') {
              <rect [attr.x]="z.a![0]" [attr.y]="z.a![1]" [attr.width]="z.a![2]" [attr.height]="z.a![3]" [attr.rx]="z.a![4]"
                [attr.fill]="z.fill" [class.muscle]="!!z.muscle"><title>{{ z.title }}</title></rect>
            }
            @default {
              <path [attr.d]="z.d" [attr.fill]="z.fill" stroke-linejoin="round" [class.muscle]="!!z.muscle"><title>{{ z.title }}</title></path>
            }
          }
        }
        <text x="100" y="390" text-anchor="middle">Delante</text>
        <text x="320" y="390" text-anchor="middle">Detrás</text>
      </svg>
      @if (showLegend()) {
        <figcaption>
          <span class="scale"><i></i>Menos<b></b>Más series</span>
          @if (cardio() > 0) {
            <span class="cardio">+ {{ cardio() }} {{ cardio() === 1 ? 'serie' : 'series' }} de cardio</span>
          }
        </figcaption>
      }
    </figure>
  `,
  styles: `
    .body-map { margin: 0; display: grid; gap: 8px; justify-items: center; }
    svg { width: 100%; max-width: 360px; height: auto; display: block; }
    .compact svg { max-width: 220px; }
    ellipse, rect, path { stroke: var(--paper, #fff); stroke-width: 1.5; transition: fill 0.25s ease; }
    .muscle:hover { stroke: var(--ink, #111); }
    text { font-size: 12px; fill: var(--muted, #777); font-weight: 600; }
    figcaption { display: flex; flex-wrap: wrap; gap: 12px; justify-content: center; font-size: 12px; color: var(--muted, #777); }
    .scale { display: inline-flex; align-items: center; gap: 6px; }
    .scale i, .scale b { width: 28px; height: 8px; border-radius: 4px; display: inline-block; }
    .scale i { background: #f1d9d2; }
    .scale b { background: var(--gold, #ff5a36); }
    .cardio { font-weight: 600; }
  `,
})
export class BodyMap {
  /** Series por músculo (las de cardio se cuentan aparte). */
  readonly muscles = input<MuscleLoad[]>([]);
  readonly compact = input(false);
  readonly showLegend = input(true);

  private readonly load = computed(() => {
    const map = new Map<MuscleGroup, MuscleLoad>();
    for (const m of this.muscles()) map.set(m.muscle, m);
    return map;
  });

  readonly cardio = computed(() => Math.round(this.load().get('CARDIO')?.sets ?? 0));

  readonly zones = computed(() => {
    const load = this.load();
    const max = Math.max(1, ...[...load.values()].filter((m) => m.muscle !== 'CARDIO').map((m) => m.sets));
    return [...BASE, ...MUSCLES].map((z) => {
      if (!z.muscle) return { ...z, fill: '#eeeae3', title: '' };
      const m = load.get(z.muscle);
      const sets = m?.sets ?? 0;
      return {
        ...z,
        fill: sets > 0 ? shade(sets / max) : '#d9d3c8',
        title: `${m?.label ?? LABELS[z.muscle]}: ${sets > 0 ? fmt(sets) + ' series' : 'sin trabajar'}`,
      };
    });
  });

  readonly ariaLabel = computed(() => {
    const worked = this.muscles().filter((m) => m.muscle !== 'CARDIO' && m.sets > 0);
    return worked.length
      ? 'Músculos trabajados: ' + worked.map((m) => `${m.label} ${fmt(m.sets)} series`).join(', ')
      : 'Mapa del cuerpo sin músculos trabajados';
  });
}

const LABELS: Record<MuscleGroup, string> = {
  PECHO: 'Pecho', ESPALDA: 'Espalda', HOMBROS: 'Hombros', BICEPS: 'Bíceps', TRICEPS: 'Tríceps',
  CUADRICEPS: 'Cuádriceps', ISQUIOS: 'Isquiotibiales', GLUTEOS: 'Glúteos', GEMELOS: 'Gemelos', CORE: 'Core', CARDIO: 'Cardio',
};

/** Del coral claro (poco trabajo) al coral de marca (el músculo más trabajado). */
function shade(t: number): string {
  const k = 0.25 + 0.75 * Math.min(1, t);
  const from = [241, 217, 210];
  const to = [255, 90, 54];
  return `rgb(${from.map((c, i) => Math.round(c + (to[i] - c) * k)).join(',')})`;
}

function fmt(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1).replace('.', ',');
}
