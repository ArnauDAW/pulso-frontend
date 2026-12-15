import { Component, computed, input, output, signal } from '@angular/core';
import { AdminClient, BookingResponse } from '../../../core/services/gym-api';
import { Icon } from '../../../shared/panel/icon';
import { isActive } from '../admin-stats';
import { formatPhone, initials } from '../client-format';

type Filter = 'all' | 'upcoming' | 'new' | 'trial' | 'risk' | 'away' | 'noshow' | 'pending' | 'blocked';
type Sort = 'name' | 'last' | 'visits' | 'plan' | 'newest';

export interface ClientRow {
  client: AdminClient;
  initials: string;
  phone: string;
  visits: number;
  noShows: number;
  /** Fecha (AAAA-MM-DDTHH:mm) de la última visita y de la próxima reserva */
  last: string;
  next: string;
  lastText: string;
  nextText: string;
  searchText: string;
}

const PAGE_SIZE = 40;
/** Orden de los planes en la lista: de más a menos cuota. */
const PLAN_ORDER = ['ILIMITADO', 'BONO_8', 'BONO_4', 'PRUEBA', ''];
/** Sin venir desde hace más de estos días (y sin reserva): «Hace tiempo que no vienen». */
const AWAY_DAYS = 60;
const NEW_DAYS = 30;
/** Socio habitual (al menos estas clases) que lleva más de RISK_DAYS sin venir: riesgo de baja. */
const REGULAR_VISITS = 6;
const RISK_DAYS = 14;
const DAY_MS = 86_400_000;

const FMT_DAY = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
const FMT_DATE = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const COLLATOR = new Intl.Collator('es');

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Días de calendario entre esa fecha y hoy (positivo si ya pasó). */
function daysAgo(value: string): number {
  return Math.round((startOfDay(new Date()) - startOfDay(new Date(value))) / DAY_MS);
}

function pastText(value: string): string {
  const days = daysAgo(value);
  if (days <= 0) return 'Hoy';
  if (days === 1) return 'Ayer';
  if (days < 31) return `Hace ${days} días`;
  return FMT_DATE.format(new Date(value));
}

function nextText(value: string): string {
  const days = -daysAgo(value);
  const day = days === 0 ? 'Hoy' : days === 1 ? 'Mañana' : FMT_DAY.format(new Date(value)).replace(',', '');
  return `${day}, ${value.substring(11, 16)}`;
}

/** Admin → Socios: la lista, con lo que hace falta saber de cada uno sin abrir su ficha. */
@Component({
  selector: 'app-admin-socios',
  imports: [Icon],
  templateUrl: './admin-socios.html',
  styleUrl: './admin-socios.css',
})
export class AdminSocios {
  readonly clients = input<AdminClient[]>([]);
  /** Reservas del panel (últimos 13 meses) */
  readonly bookings = input<BookingResponse[]>([]);
  readonly loading = input(false);
  readonly error = input('');
  readonly refresh = output<void>();
  readonly create = output<void>();
  readonly openClient = output<AdminClient>();

  readonly search = signal('');
  readonly filter = signal<Filter>('all');
  readonly sort = signal<Sort>('name');
  readonly shown = signal(PAGE_SIZE);

  readonly filters: { id: Filter; label: string }[] = [
    { id: 'all', label: 'Todos' },
    { id: 'upcoming', label: 'Con reserva' },
    { id: 'new', label: 'Nuevos' },
    { id: 'trial', label: 'En prueba' },
    { id: 'risk', label: 'En riesgo de baja' },
    { id: 'away', label: 'Hace tiempo que no vienen' },
    { id: 'noshow', label: 'Con faltas' },
    { id: 'pending', label: 'Sin activar' },
    { id: 'blocked', label: 'Bloqueados' },
  ];

  readonly hints: Partial<Record<Filter, string>> = {
    new: `Dados de alta en los últimos ${NEW_DAYS} días.`,
    trial: 'Con la prueba gratuita: buen momento para ofrecerles un plan.',
    risk: `Habituales (${REGULAR_VISITS}+ clases) que llevan entre ${RISK_DAYS} y ${AWAY_DAYS} días sin venir y sin reserva: buen momento para escribirles o recomendarles una clase.`,
    away: `Más de ${AWAY_DAYS} días sin venir y sin clase reservada.`,
    noshow: 'No se presentaron a alguna clase.',
    pending: 'Aún no han activado su cuenta en la web: solo puedes reservarles tú.',
    blocked: 'No pueden iniciar sesión ni reservar.',
  };

  private readonly rows = computed<ClientRow[]>(() => {
    const now = Date.now();
    const stats = new Map<number, { visits: number; noShows: number; last: string; next: string }>();
    for (const item of this.bookings()) {
      let entry = stats.get(item.clientId);
      if (!entry) stats.set(item.clientId, (entry = { visits: 0, noShows: 0, last: '', next: '' }));
      if (item.status === 'COMPLETED') {
        entry.visits++;
        if (item.startTime > entry.last) entry.last = item.startTime;
      } else if (item.status === 'NO_SHOW') {
        entry.noShows++;
      } else if (isActive(item) && new Date(item.endTime).getTime() > now && (!entry.next || item.startTime < entry.next)) {
        entry.next = item.startTime;
      }
    }

    return this.clients().map((client) => {
      const entry = stats.get(client.id);
      const last = entry?.last ?? '';
      const next = entry?.next ?? '';
      return {
        client,
        initials: initials(client.name),
        phone: client.email,
        visits: entry?.visits ?? 0,
        noShows: Math.max(client.noShowCount ?? 0, entry?.noShows ?? 0),
        last,
        next,
        lastText: last ? pastText(last) : '',
        nextText: next ? nextText(next) : '',
        searchText: plain(`${client.name} ${client.email} ${client.phone ?? ''}`),
      };
    });
  });

  private matches(row: ClientRow, filter: Filter): boolean {
    switch (filter) {
      case 'upcoming':
        return !!row.next;
      case 'new':
        return daysAgo(row.client.createdAt) <= NEW_DAYS;
      case 'trial':
        return row.client.plan === 'PRUEBA' && !row.client.blocked;
      case 'risk': {
        if (row.next || !row.last || row.client.blocked || row.visits < REGULAR_VISITS) return false;
        const days = daysAgo(row.last);
        return days > RISK_DAYS && days <= AWAY_DAYS;
      }
      case 'away':
        return !row.next && !!row.last && !row.client.blocked && daysAgo(row.last) > AWAY_DAYS;
      case 'noshow':
        return row.noShows > 0;
      case 'pending':
        return !row.client.active && !row.client.blocked;
      case 'blocked':
        return !!row.client.blocked;
      default:
        return true;
    }
  }

  private readonly found = computed(() => {
    const text = plain(this.search()).trim();
    if (!text) return this.rows();
    // Un teléfono se puede escribir con espacios o sin ellos
    const digits = /^[+\d\s().-]+$/.test(text) ? text.replace(/[\s().-]/g, '') : '';
    const words = text.split(/\s+/);
    return this.rows().filter((row) =>
      digits ? row.searchText.includes(digits) : words.every((word) => row.searchText.includes(word)),
    );
  });

  readonly counts = computed(() => {
    const counts = {} as Record<Filter, number>;
    for (const { id } of this.filters) counts[id] = this.found().filter((row) => this.matches(row, id)).length;
    return counts;
  });

  readonly visible = computed(() => {
    const filter = this.filter();
    const byName = (a: ClientRow, b: ClientRow) => COLLATOR.compare(a.client.name, b.client.name);
    const list = this.found().filter((row) => this.matches(row, filter));
    switch (this.sort()) {
      case 'last':
        return list.sort((a, b) => b.last.localeCompare(a.last) || byName(a, b));
      case 'visits':
        return list.sort((a, b) => b.visits - a.visits || byName(a, b));
      case 'plan':
        return list.sort((a, b) => PLAN_ORDER.indexOf(a.client.plan ?? '') - PLAN_ORDER.indexOf(b.client.plan ?? '') || byName(a, b));
      case 'newest':
        return list.sort((a, b) => b.client.createdAt.localeCompare(a.client.createdAt));
      default:
        return list.sort(byName);
    }
  });

  setFilter(filter: Filter): void {
    this.filter.set(filter);
    this.shown.set(PAGE_SIZE);
  }

  setSearch(text: string): void {
    this.search.set(text);
    this.shown.set(PAGE_SIZE);
  }

  showMore(): void {
    this.shown.update((count) => count + PAGE_SIZE);
  }

  clear(): void {
    this.setSearch('');
    this.setFilter('all');
  }
}
