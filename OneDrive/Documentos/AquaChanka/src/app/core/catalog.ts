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

/**
 * Mensualidad oficial por sede y veces por semana (indicada por la academia).
 * Cada mes son 4 semanas: 2×/sem = 8 clases, 3×/sem = 12, 4×/sem = 16, 5×/sem = 20.
 * Desde Clases y cupos → Tarifas el administrador puede registrar un precio distinto.
 */
export const TARIFAS_OFICIALES: Readonly<Record<string, ReadonlyArray<{ frecuenciaSemanal: number; monto: number }>>> = {
  Salinas: [{ frecuenciaSemanal: 2, monto: 170 }, { frecuenciaSemanal: 3, monto: 220 }, { frecuenciaSemanal: 4, monto: 290 }],
  Andahuaylas: [{ frecuenciaSemanal: 2, monto: 130 }, { frecuenciaSemanal: 3, monto: 170 }, { frecuenciaSemanal: 4, monto: 220 }],
  Abancay: [{ frecuenciaSemanal: 2, monto: 110 }, { frecuenciaSemanal: 3, monto: 140 }, { frecuenciaSemanal: 5, monto: 180 }],
};

export const SEMANAS_POR_MES = 4;

/** Paquetes mensuales: la cantidad de días de la clase define el paquete. */
export const PAQUETES: ReadonlyArray<{ frecuenciaSemanal: number; cantidadClases: number }> = [2, 3, 4, 5]
  .map((frecuenciaSemanal) => ({ frecuenciaSemanal, cantidadClases: frecuenciaSemanal * SEMANAS_POR_MES }));

/** Edad desde la que el alumno se matricula sin apoderado. */
export const MAYORIA_DE_EDAD = 18;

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

/** Paquetes que ofrece una sede (según su tabla de precios), con el monto oficial. */
export function paquetesDeSede(sede: string): Array<{ frecuenciaSemanal: number; cantidadClases: number; monto: number }> {
  return (TARIFAS_OFICIALES[sede] ?? []).map((item) => ({ ...item, cantidadClases: item.frecuenciaSemanal * SEMANAS_POR_MES }));
}

/** "2 o 3" · "2, 3 o 4": veces por semana que admite la sede. */
export function frecuenciasTexto(sede: string): string {
  const values = paquetesDeSede(sede).map((item) => String(item.frecuenciaSemanal));
  return values.length > 1 ? `${values.slice(0, -1).join(', ')} o ${values[values.length - 1]}` : values[0] ?? '';
}

export function medioPagoNombre(id: string): string {
  return MEDIOS_PAGO.find((item) => item.id === id)?.nombre ?? id;
}
