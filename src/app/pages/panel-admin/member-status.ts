/*
 * Criterios para clasificar a los socios, comunes a Inicio y a la lista de Socios.
 */

/** Sin venir desde hace más de estos días (y sin reserva): «Hace tiempo que no vienen». */
export const AWAY_DAYS = 60;
/** Dados de alta en los últimos días: «Nuevos». */
export const NEW_DAYS = 30;
/** Socio habitual (al menos estas clases) que lleva más de RISK_DAYS sin venir: riesgo de baja. */
export const REGULAR_VISITS = 6;
export const RISK_DAYS = 14;

const DAY_MS = 86_400_000;

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Días de calendario entre esa fecha y hoy (positivo si ya pasó). */
export function daysAgo(value: string): number {
  return Math.round((startOfDay(new Date()) - startOfDay(new Date(value))) / DAY_MS);
}

/** Habitual, sin reserva y entre RISK_DAYS y AWAY_DAYS sin venir. */
export function isAtRisk(visits: number, last: string, next: string, blocked = false): boolean {
  if (next || !last || blocked || visits < REGULAR_VISITS) return false;
  const days = daysAgo(last);
  return days > RISK_DAYS && days <= AWAY_DAYS;
}
