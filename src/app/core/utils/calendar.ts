import { GYM_INFO, gymFullAddress } from '../config/gym-info';

/** Lo mínimo de una reserva para crear el evento. */
export interface CalendarClass {
  id: number;
  className: string;
  startTime: string; // AAAA-MM-DDTHH:mm:ss, hora local del gimnasio
  endTime: string;
  coach?: string | null;
  room?: string | null;
}

/** «2026-12-14T19:00:00» → «20261214T190000» (hora local, con la zona Europe/Madrid). */
const icsDate = (value: string) => value.slice(0, 19).replace(/[-:]/g, '');

/** Escapa comas, puntos y coma y saltos de línea según RFC 5545. */
const icsText = (value: string) => value.replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n');

/** Contenido .ics de una clase reservada, con aviso 1 hora antes. */
export function classToIcs(item: CalendarClass): string {
  const details = [item.coach && `Monitor: ${item.coach}`, item.room && `Sala: ${item.room}`].filter(Boolean).join('\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PULSO//Reservas//ES',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:reserva-${item.id}@pulso.test`,
    `DTSTAMP:${stamp}`,
    `DTSTART;TZID=Europe/Madrid:${icsDate(item.startTime)}`,
    `DTEND;TZID=Europe/Madrid:${icsDate(item.endTime)}`,
    `SUMMARY:${icsText(`${item.className} · ${GYM_INFO.name}`)}`,
    `LOCATION:${icsText(gymFullAddress())}`,
    `DESCRIPTION:${icsText(details || 'Clase reservada en PULSO')}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT1H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsText(`${item.className} en 1 hora`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

/** Descarga la clase como archivo .ics (lo abren Google Calendar, Outlook y el calendario del móvil). */
export function downloadClassIcs(item: CalendarClass): void {
  const blob = new Blob([classToIcs(item)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `pulso-${item.className.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')}-${item.startTime.slice(0, 10)}.ics`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
