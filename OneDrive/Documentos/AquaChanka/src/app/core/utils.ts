import { DIAS_SEMANA } from './catalog';

const SHORT_DAYS: Record<string, string> = {
  Lunes: 'Lun', Martes: 'Mar', 'Miércoles': 'Mié', Jueves: 'Jue', Viernes: 'Vie', 'Sábado': 'Sáb', Domingo: 'Dom',
};
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Fecha local en formato ISO (AAAA-MM-DD). */
export function isoDate(date = new Date()): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export function parseIso(value: string): Date {
  return new Date(`${value}T00:00:00`);
}

export function addDays(value: string, days: number): string {
  const date = parseIso(value);
  date.setDate(date.getDate() + days);
  return isoDate(date);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseIso(to).getTime() - parseIso(from).getTime()) / 86_400_000);
}

/** Nombre del día ("Lunes"…"Domingo") de una fecha ISO. */
export function weekdayName(value: string): string {
  return DIAS_SEMANA[(parseIso(value).getDay() + 6) % 7];
}

/** Ordena los días según la semana (Lunes → Domingo). */
export function sortDays(days: string[]): string[] {
  const order = (day: string) => {
    const index = (DIAS_SEMANA as readonly string[]).indexOf(day);
    return index < 0 ? 99 : index;
  };
  return [...days].sort((a, b) => order(a) - order(b));
}

export function shortDays(days: string[]): string {
  return sortDays(days).map((day) => SHORT_DAYS[day] ?? day).join(' · ');
}

export function shortDaysSlash(days: string[]): string {
  return sortDays(days).map((day) => SHORT_DAYS[day] ?? day).join('/');
}

/** "16:00" → "4:00 p. m." */
export function time12(value: string): string {
  const [h, m] = value.split(':').map(Number);
  if (Number.isNaN(h)) return value;
  const suffix = h >= 12 ? 'p.\u00a0m.' : 'a.\u00a0m.';
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')}\u00a0${suffix}`;
}

/** "16:00" → "4 p. m." (formato compacto de las tablas del prototipo). */
export function hourShort(value: string): string {
  const [h, m] = value.split(':').map(Number);
  if (Number.isNaN(h)) return value;
  const suffix = h >= 12 ? 'p.\u00a0m.' : 'a.\u00a0m.';
  return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, '0')}` : ''}\u00a0${suffix}`;
}

/** "2026-10-21" → "21/10/2026" */
export function dateDmy(value?: string): string {
  if (!value) return '—';
  const [y, m, d] = value.split('-');
  return `${d}/${m}/${y}`;
}

/** "2026-10-21" → "21/10" */
export function dateDm(value?: string): string {
  if (!value) return '—';
  const [, m, d] = value.split('-');
  return `${d}/${m}`;
}

/** "2026-10-21" → "Miércoles 21/10/2026" */
export function dateLong(value?: string): string {
  return value ? `${weekdayName(value)} ${dateDmy(value)}` : '—';
}

/** "2026-10" → "Octubre 2026" */
export function monthLabel(value: string): string {
  const [y, m] = value.split('-').map(Number);
  const name = MONTHS[(m || 1) - 1] ?? '';
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${y}`;
}

export function monthName(index: number): string {
  return MONTHS[((index % 12) + 12) % 12];
}

export function money(value: number): string {
  return `S/\u00a0${(Math.round(value * 100) / 100).toFixed(2)}`;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

/** Color estable de avatar según el nombre. */
export function avatarClass(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `av-${hash % 5}`;
}

export function normalize(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase().trim();
}

export function ageFrom(birthDate: string, today = new Date()): number | null {
  if (!birthDate) return null;
  const birth = parseIso(birthDate);
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) age--;
  return age >= 0 ? age : null;
}

/** Enlace de WhatsApp con el mensaje ya redactado (número peruano de 9 dígitos). */
export function whatsappLink(phone: string, message: string): string | null {
  const digits = phone.replace(/\D/g, '');
  const number = digits.length === 9 ? `51${digits}` : digits;
  if (number.length < 9) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

/** Descarga un CSV compatible con Excel (separador ";" y BOM UTF-8). */
export function downloadCsv(fileName: string, header: string[], rows: Array<Array<string | number>>): void {
  const escape = (value: string | number) => {
    const text = String(value ?? '');
    return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const content = [header, ...rows].map((row) => row.map(escape).join(';')).join('\r\n');
  const blob = new Blob(['﻿', content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message && !/^\w+\/[\w-]+/.test(error.message) && !error.message.includes('Firebase')) {
    return error.message;
  }
  const code = (error as { code?: string })?.code;
  if (code === 'permission-denied') return 'Tu usuario no tiene permiso para realizar esta acción.';
  if (code === 'unavailable') return 'No hay conexión con el servidor. Revisa tu internet e inténtalo otra vez.';
  return fallback;
}
