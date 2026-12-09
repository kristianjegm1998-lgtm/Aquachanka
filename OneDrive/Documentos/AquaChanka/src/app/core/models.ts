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
  activo: boolean;
  apoderadoIds: string[];
  creadoEn: string;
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
  alumnoId: string;
  claseId: string;
  tarifaId: string;
  descuentoId?: string;
  fechaInicio: string;
  fechaVencimiento: string;
  cantidadClases: number;
  clasesUsadas: number;
  montoTotal: number;
  estado: EnrollmentStatus;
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
  porcentaje: number;
  autorizadoPor: string;
}

export interface PagoDoc {
  matriculaId?: string;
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
  sedeId: string;
  piscinaId: string;
  nivelId: string;
  entrenadorId: string;
  diasSemana: number[];
  horaInicio: string;
  horaFin: string;
  activa: boolean;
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
  fechaHora: string;
  entidad: string;
  entidadId: string;
  campo: string;
  valorAnterior?: unknown;
  valorNuevo?: unknown;
}
