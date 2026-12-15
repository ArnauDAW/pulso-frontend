/*
 * Datos públicos del gimnasio. Es el único sitio donde hay que cambiarlos:
 * los usan la portada, el pie de página y los textos legales.
 *
 * PULSO es un proyecto de clase: el gimnasio, la dirección y los datos de
 * contacto son inventados.
 */
export const GYM_INFO = {
  name: 'PULSO Gimnasio',

  // Dirección del local (ficticia)
  address: {
    street: 'Calle del Ritmo, 12',
    city: 'València',
    postalCode: '46000',
  },

  mapsAddress: 'València',

  phone: '+34 600 000 000' as string | null,
  email: 'hola@pulso.test' as string | null,

  // Datos del titular para los textos legales (proyecto académico, sin titular real)
  legal: {
    owner: 'PULSO Gimnasio (proyecto académico)',
    taxId: '—',
    fiscalAddress: 'Calle del Ritmo, 12, 46000 València',
    registry: null as string | null,
    lastUpdated: '2026-12-13', // AAAA-MM-DD
  },

  // Redes sociales: sin URL el icono se muestra pero no es enlazable.
  social: [
    { id: 'instagram', label: 'Instagram', url: null as string | null },
    { id: 'tiktok', label: 'TikTok', url: null as string | null },
    { id: 'youtube', label: 'YouTube', url: null as string | null },
    { id: 'facebook', label: 'Facebook', url: null as string | null },
  ],

  hours: [
    { days: 'Lunes a viernes', time: '07:00 – 22:30' },
    { days: 'Sábado y domingo', time: '09:00 – 14:00' },
  ],
};

/** Franjas de apertura por día de la semana (0 = domingo … 6 = sábado). */
export type OpeningRanges = Record<number, [string, string][]>;

/**
 * Horario de respaldo mientras llega el real del servidor (que el administrador
 * cambia en el panel, sección «Horario»): ver PublicHours.
 */
export const OPENING_RANGES: OpeningRanges = {
  0: [['09:00', '14:00']],
  1: [['07:00', '22:30']],
  2: [['07:00', '22:30']],
  3: [['07:00', '22:30']],
  4: [['07:00', '22:30']],
  5: [['07:00', '22:30']],
  6: [['09:00', '14:00']],
};

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export interface OpenStatus {
  open: boolean;
  label: string;
}

export type Translate = (text: string, params?: Record<string, string>) => string;

/** Sustituye `{clave}` sin traducir (el valor por defecto de `gymOpenStatus`). */
const fillParams: Translate = (text, params = {}) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => params[key] ?? match);

/**
 * Indica si el gimnasio está abierto ahora y cuándo cierra o vuelve a abrir.
 * `t` traduce los textos (lo pasa `PublicHours` con el idioma elegido).
 */
export function gymOpenStatus(
  now = new Date(),
  ranges: OpeningRanges = OPENING_RANGES,
  t: Translate = fillParams,
): OpenStatus {
  const minutes = (time: string) => {
    const [h, m] = time.split(':').map(Number);
    return h * 60 + m;
  };
  const current = now.getHours() * 60 + now.getMinutes();
  const today = ranges[now.getDay()] ?? [];

  const openRange = today.find(([from, to]) => current >= minutes(from) && current < minutes(to));

  if (openRange) {
    return { open: true, label: t('Abierto ahora · hasta las {time}', { time: openRange[1] }) };
  }

  const laterToday = today.find(([from]) => minutes(from) > current);

  if (laterToday) {
    return { open: false, label: t('Cerrado · abrimos hoy a las {time}', { time: laterToday[0] }) };
  }

  for (let offset = 1; offset <= 7; offset++) {
    const day = (now.getDay() + offset) % 7;
    const first = (ranges[day] ?? [])[0];

    if (first) {
      return offset === 1
        ? { open: false, label: t('Cerrado · abrimos mañana a las {time}', { time: first[0] }) }
        : {
            open: false,
            label: t('Cerrado · abrimos el {day} a las {time}', { day: t(WEEKDAYS[day]), time: first[0] }),
          };
    }
  }

  return { open: false, label: t('Cerrado') };
}

export function gymFullAddress(): string {
  const { street, postalCode, city } = GYM_INFO.address;
  return [street, [postalCode, city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

/** Abre Google Maps (la app en el móvil) con la dirección del gimnasio. */
export function gymMapsUrl(): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(GYM_INFO.mapsAddress)}`;
}

/** Ruta hasta el gimnasio en Google Maps. */
export function gymDirectionsUrl(): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(GYM_INFO.mapsAddress)}`;
}

/** Mapa incrustable sin clave de API. */
export function gymMapsEmbedUrl(): string {
  return `https://maps.google.com/maps?q=${encodeURIComponent(GYM_INFO.mapsAddress)}&z=17&output=embed`;
}
