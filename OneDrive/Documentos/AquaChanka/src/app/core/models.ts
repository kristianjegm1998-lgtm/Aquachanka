export type UserRole = 'ADMINISTRADOR' | 'ENCARGADO_ASISTENCIAS' | 'ENTRENADOR';
export type EnrollmentStatus = 'ACTIVA' | 'CONGELADA' | 'RETIRADA' | 'VENCIDA';
export type PaymentStatus = 'PAGADO' | 'ADELANTO' | 'PENDIENTE';
export type PaymentMethod = 'YAPE' | 'EFECTIVO' | 'TRANSFERENCIA' | 'DEPOSITO';
export type AttendanceStatus = 'PRESENTE' | 'TARDANZA' | 'AUSENTE';
export type DiscountType = 'HERMANOS' | 'GRUPO' | 'TEMPORADA';
export type AlertType = 'TRES_FALTAS_CONSECUTIVAS' | 'BAJA_POR_UN_MES';

export interface PersonaDoc {
  dni: string;
  nombres: string;
  apellidos: string;
  telefono: string;
  correo?: string;
}

export interface AlumnoDoc extends PersonaDoc {
  fechaNacimiento: string;
  direccion: string;
  activo: boolean;
  apoderadoIds: string[];
  /** Autorización del tratamiento de datos personales (Ley N.º 29733). */
  consentimientoDatos?: boolean;
  consentimientoFecha?: string;
}

export interface ApoderadoDoc extends PersonaDoc {
  parentesco: string;
  alumnoIds: string[];
}

export interface UsuarioDoc extends PersonaDoc {
  rol: UserRole;
  activo: boolean;
}

export interface MatriculaDoc {
  codigo: string;
  alumnoId: string;
  apoderadoId: string;
  claseId: string;
  tarifaId: string;
  sedeNombre: string;
  nivelNombre: string;
  frecuenciaSemanal: number;
  descuentoId?: string;
  descuentoPorcentaje?: number;
  montoBase: number;
  montoDescuento: number;
  fechaInicio: string;
  fechaVencimiento: string;
  cantidadClases: number;
  /** Se calcula con las asistencias (presente o tardanza) dentro de la vigencia. */
  clasesUsadas: number;
  montoTotal: number;
  estado: EnrollmentStatus;
  motivoBaja?: string;
  fechaBaja?: string;
  registradoPor: string;
}

export interface TarifaDoc {
  sedeId: string;
  nivelId: string;
  sedeNombre?: string;
  nivelNombre?: string;
  frecuenciaSemanal?: number;
  cantidadClases: number;
  monto: number;
  vigenteDesde: string;
  duracionDias?: number;
  activa: boolean;
}

export interface DescuentoDoc {
  tipo: DiscountType;
  nombre: string;
  porcentaje: number;
  vigenteDesde: string;
  vigenteHasta?: string;
  autorizadoPor: string;
  autorizadoPorNombre: string;
  activo: boolean;
}

export interface PagoDoc {
  matriculaId: string;
  registradoPor?: string;
  fechaPago: string;
  monto: number;
  medioPago: PaymentMethod;
  saldoPendiente: number;
  fechaLimiteSaldo?: string;
  nroComprobante?: string;
  estado: PaymentStatus;
}

export interface SedeDoc {
  nombre: string;
  direccion: string;
  activa: boolean;
}

export interface PiscinaDoc {
  sedeId: string;
  nombre: string;
  capacidad: number;
  activa: boolean;
}

export interface NivelDoc {
  nombre: string;
  edadMinima: number;
  cupoMaximo: number;
}

export interface ClaseDoc {
  sedeNombre: string;
  nivelNombre: string;
  /** Piscina o espacio (por ejemplo "Piscina Municipal · Carril 2"). */
  piscina?: string;
  entrenadorId: string;
  entrenadorNombre?: string;
  /** Ficha en la colección entrenadores (el entrenador puede no tener cuenta en la app). */
  entrenadorFichaId?: string;
  diasSemana: string[];
  horaInicio: string;
  horaFin: string;
  /** null = sin límite fijo (Avanzado y Competitivo). */
  cupoMaximo: number | null;
  /** Contador de alumnos activos en `clases/{id}/lista`, usado para controlar el cupo. */
  inscritos?: number;
  activa: boolean;
}

/** Documento de `clases/{id}/lista/{alumnoId}` (lo que ve el entrenador). */
export interface ListaDoc {
  alumnoId: string;
  nombre: string;
  matriculaId?: string;
  nivelNombre?: string;
  fechaInicio?: string;
  fechaVencimiento?: string;
  cantidadClases?: number;
  esNuevo?: boolean;
  activo: boolean;
}

export interface AsistenciaDoc {
  alumnoId: string;
  claseId: string;
  fecha: string;
  estado: AttendanceStatus;
  esRecuperacion: boolean;
  observacion?: string;
  registradoPor: string;
  registradoEn: string;
}

export interface AlertaDoc {
  alumnoId: string;
  apoderadoIds: string[];
  tipo: AlertType;
  fechaGeneracion: string;
  atendida: boolean;
  asistenciasRelacionadas: string[];
  estadoAviso: 'PENDIENTE' | 'ENVIADO' | 'ERROR';
  atendidaPor?: string;
  atendidaEn?: string;
}

export interface AvisoDoc {
  alertaId: string;
  apoderadoId: string;
  destinatario: string;
  canal: 'WHATSAPP' | 'LLAMADA_MANUAL';
  estado: 'PENDIENTE' | 'ENVIADO' | 'ERROR';
  intentos: number;
  creadoEn: string;
  enviadoEn?: string;
}

export interface HistorialCambioDoc {
  usuarioId: string;
  usuarioNombre: string;
  fechaHora: string;
  entidad: 'alumno' | 'apoderado' | 'matricula' | 'pago' | 'asistencia' | 'clase' | 'entrenador';
  entidadId: string;
  alumnoId?: string;
  campo: string;
  valorAnterior?: unknown;
  valorNuevo?: unknown;
  descripcion: string;
}

/** Ficha de un entrenador. `usuarioId` solo si usa la app para tomar asistencia. */
export interface EntrenadorDoc {
  nombres: string;
  apellidos: string;
  dni: string;
  telefono: string;
  sedes: string[];
  usuarioId: string;
  activo: boolean;
}
