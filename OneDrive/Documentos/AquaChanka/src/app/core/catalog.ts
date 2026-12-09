import type { DiscountType, PaymentMethod } from './models';

/** Sedes de la academia (documento ADS 3.1 y prototipo Figma). */
export const SEDES = ['Andahuaylas', 'Salinas', 'Abancay'] as const;

/**
 * Niveles y cupo máximo por profesor según la entrevista al administrador:
 * Aquakids 4 · Básico 8 · Intermedio 12 · Avanzado y Competitivo sin límite fijo.
 */
export const NIVELES: ReadonlyArray<{ nombre: string; cupo: number | null }> = [
  { nombre: 'Aquakids', cupo: 4 },
  { nombre: 'Básico', cupo: 8 },
  { nombre: 'Intermedio', cupo: 12 },
  { nombre: 'Avanzado', cupo: null },
  { nombre: 'Competitivo', cupo: null },
];

/** Paquetes mensuales: la cantidad de días de la clase define el paquete. */
export const PAQUETES: ReadonlyArray<{ frecuenciaSemanal: number; cantidadClases: number }> = [
  { frecuenciaSemanal: 2, cantidadClases: 8 },
  { frecuenciaSemanal: 3, cantidadClases: 12 },
];

export const DIAS_SEMANA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'] as const;

export const MEDIOS_PAGO: ReadonlyArray<{ id: PaymentMethod; nombre: string }> = [
  { id: 'YAPE', nombre: 'Yape' },
  { id: 'TRANSFERENCIA', nombre: 'Transferencia' },
  { id: 'DEPOSITO', nombre: 'Depósito' },
  { id: 'EFECTIVO', nombre: 'Efectivo' },
];

export const TIPOS_DESCUENTO: ReadonlyArray<{ id: DiscountType; nombre: string }> = [
  { id: 'HERMANOS', nombre: 'Descuento por hermanos' },
  { id: 'GRUPO', nombre: 'Inscripción conjunta (dos conocidos)' },
  { id: 'TEMPORADA', nombre: 'Campaña de temporada' },
];

/** Motivos para dar de baja o congelar una matrícula (RF12). */
export const MOTIVOS_BAJA: ReadonlyArray<{ id: string; nombre: string; estado: 'RETIRADA' | 'CONGELADA' }> = [
  { id: 'SIN_ASISTIR', nombre: 'Retiro – más de un mes sin asistir', estado: 'RETIRADA' },
  { id: 'VOLUNTARIO', nombre: 'Retiro voluntario del alumno o apoderado', estado: 'RETIRADA' },
  { id: 'REGISTRO_ERRONEO', nombre: 'Registro duplicado o erróneo', estado: 'RETIRADA' },
  { id: 'CONGELAMIENTO', nombre: 'Congelamiento de la matrícula', estado: 'CONGELADA' },
];

/** El adelanto excepcional es del 50 % y el saldo se completa dentro de la semana. */
export const ADELANTO_PORCENTAJE = 50;
export const DIAS_PARA_COMPLETAR_SALDO = 7;

export function cupoPorNivel(nivel: string): number | null {
  return NIVELES.find((item) => item.nombre === nivel)?.cupo ?? null;
}

export function paquetePorFrecuencia(frecuencia: number) {
  return PAQUETES.find((item) => item.frecuenciaSemanal === frecuencia);
}

export function medioPagoNombre(id: string): string {
  return MEDIOS_PAGO.find((item) => item.id === id)?.nombre ?? id;
}
