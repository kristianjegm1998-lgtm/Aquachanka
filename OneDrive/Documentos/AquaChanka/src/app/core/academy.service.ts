import { inject, Injectable, signal } from '@angular/core';
import type { DocumentData, QueryDocumentSnapshot, Transaction, WriteBatch } from 'firebase/firestore';
import { hasMissedOneMonth, requiresGuardianFollowUp, countConsecutiveAbsences } from './attendance-rules';
import { AuthService } from './auth.service';
import { cupoPorNivel, DIAS_PARA_COMPLETAR_SALDO, MAYORIA_DE_EDAD, paquetesDeSede } from './catalog';
import { FirebaseService, FirestoreHandle } from './firebase.service';
import type { AlertType, AttendanceStatus, DiscountType, EnrollmentStatus, HistorialCambioDoc, PaymentMethod, UserRole } from './models';
import { addDays, ageFrom, daysBetween, hourShort, isoDate, round2, shortDaysSlash, sortDays } from './utils';

// ---------------------------------------------------------------------------
// Vistas que consumen las pantallas
// ---------------------------------------------------------------------------
export interface ClassView {
  id: string;
  sedeNombre: string;
  nivelNombre: string;
  diasSemana: string[];
  horaInicio: string;
  horaFin: string;
  piscina: string;
  /** UID de la cuenta del entrenador en la app ('' si no usa la app). */
  entrenadorId: string;
  /** Documento en `entrenadores` (ficha del entrenador). */
  entrenadorFichaId: string;
  entrenadorNombre: string;
  cupoMaximo: number | null;
  inscritos: number;
  /** "Básico · Mar/Jue 4 p. m." */
  label: string;
  /** "Mar/Jue 4 p. m." */
  horario: string;
}

export interface AttendanceRecord {
  id: string;
  claseId: string;
  alumnoId: string;
  fecha: string;
  estado: AttendanceStatus;
}

export interface PaymentView {
  id: string;
  matriculaId: string;
  fechaPago: string;
  monto: number;
  medioPago: string;
  nroComprobante: string;
}

/** Estado mostrado en la columna "Pago" del prototipo. */
export type PaymentChip = 'PAGADO' | 'ADELANTO' | 'PENDIENTE' | 'VENCE_PRONTO' | 'VENCIDO' | 'SIN_MATRICULA';

export interface StudentView {
  alumnoId: string;
  nombres: string;
  apellidos: string;
  nombre: string;
  dni: string;
  fechaNacimiento: string;
  direccion: string;
  telefono: string;
  apoderadoId: string;
  apoderadoNombre: string;
  apoderadoDni: string;
  apoderadoTelefono: string;
  apoderadoCorreo: string;
  /** Celular para avisos: del apoderado o, si el alumno es mayor de edad, el suyo. */
  contactoTelefono: string;
  mayorDeEdad: boolean;
  matriculaId: string;
  codigo: string;
  clase?: ClassView;
  sede: string;
  nivel: string;
  horario: string;
  fechaInicio: string;
  fechaVencimiento: string;
  cantidadClases: number;
  clasesUsadas: number;
  montoTotal: number;
  pagado: number;
  saldo: number;
  fechaLimiteSaldo: string;
  estadoMatricula: EnrollmentStatus | '';
  chip: PaymentChip;
  asistencias: AttendanceRecord[];
  ultimaAsistencia?: string;
  pagos: PaymentView[];
}

export interface AlertView {
  id: string;
  tipo: AlertType;
  student: StudentView;
  motivo: string;
  atendida: boolean;
  canal: 'WHATSAPP' | 'LLAMADA_MANUAL' | '';
  intentos: number;
  asistenciaIds: string[];
}

export interface TariffView {
  id: string;
  sedeNombre: string;
  nivelNombre: string;
  frecuenciaSemanal: number;
  cantidadClases: number;
  monto: number;
  duracionDias: number;
  vigenteDesde: string;
  /** true = precio oficial del catálogo (no hay tarifa registrada en Firestore). */
  oficial?: boolean;
}

export interface DiscountView {
  id: string;
  tipo: DiscountType;
  nombre: string;
  porcentaje: number;
  vigenteDesde: string;
  vigenteHasta: string;
  autorizadoPorNombre: string;
}

export interface UserView {
  id: string;
  nombre: string;
  correo: string;
  dni: string;
  telefono: string;
  rol: UserRole;
  activo: boolean;
}

/**
 * Entrenador de la academia. La ficha vive en `entrenadores`; la cuenta en la app es opcional
 * (solo para quienes toman asistencia desde el celular). Las cuentas con rol ENTRENADOR sin ficha
 * también aparecen, con `fichaId` vacío.
 */
export interface TrainerView {
  /** Clave para elegirlo: el id de la ficha o `uid:<UID>` si solo tiene cuenta. */
  key: string;
  fichaId: string;
  nombres: string;
  apellidos: string;
  nombre: string;
  dni: string;
  telefono: string;
  sedes: string[];
  usuarioId: string;
  activo: boolean;
  clases: number;
}

export interface TrainerInput {
  nombres: string;
  apellidos: string;
  dni: string;
  telefono: string;
  sedes: string[];
  usuarioId: string;
}

export interface HistoryEntry { fechaHora: string; usuarioNombre: string; descripcion: string }

export interface AcademySnapshot {
  loadedAt: string;
  classes: ClassView[];
  students: StudentView[];
  alerts: AlertView[];
  attendance: AttendanceRecord[];
  payments: PaymentView[];
  tariffs: TariffView[];
  discounts: DiscountView[];
  trainers: TrainerView[];
  users: UserView[];
  /** Avisos de deuda enviados por WhatsApp, por matrícula. */
  debtNotices: Record<string, number>;
}

export interface NewClassInput {
  sedeNombre: string;
  nivelNombre: string;
  diasSemana: string[];
  horaInicio: string;
  horaFin: string;
  piscina: string;
  /** `TrainerView.key` del entrenador elegido. */
  entrenadorClave: string;
}

export interface StudentChanges {
  nombres: string;
  apellidos: string;
  dni: string;
  telefono: string;
  apoderadoNombre: string;
  apoderadoTelefono: string;
  claseId: string;
}

const str = (value: unknown) => (value === undefined || value === null ? '' : String(value));
const num = (value: unknown, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);

/**
 * Datos de la academia para administración y encargada de asistencias.
 * Carga las colecciones una vez (el volumen de una academia es pequeño) y
 * relaciona alumnos, apoderados, matrículas, pagos, clases y asistencias.
 */
@Injectable({ providedIn: 'root' })
export class AcademyService {
  private readonly firebase = inject(FirebaseService);
  private readonly auth = inject(AuthService);
  readonly snapshot = signal<AcademySnapshot | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  private pending: Promise<AcademySnapshot | null> | null = null;

  /** Devuelve los datos en caché o los carga. `force` vuelve a leer Firestore. */
  load(force = false): Promise<AcademySnapshot | null> {
    if (!force && this.snapshot()) return Promise.resolve(this.snapshot());
    if (!force && this.pending) return this.pending;
    this.loading.set(true);
    this.error.set('');
    this.pending = this.read()
      .then((data) => { this.snapshot.set(data); return data; })
      .catch((error) => {
        console.error('No se pudieron leer los datos de la academia.', error);
        this.error.set('No se pudieron cargar los datos. Revisa tu conexión y los permisos de tu usuario.');
        return null;
      })
      .finally(() => { this.loading.set(false); this.pending = null; });
    return this.pending;
  }

  // -------------------------------------------------------------------------
  // Lectura
  // -------------------------------------------------------------------------
  private async read(): Promise<AcademySnapshot> {
    const handle = await this.firebase.firestore();
    const { db, fs } = handle;
    const isAdmin = this.auth.role() === 'ADMINISTRADOR';
    const all = (name: string) => fs.getDocs(fs.collection(db, name)).then((result) => result.docs);
    const optional = (promise: Promise<QueryDocumentSnapshot<DocumentData>[]>) => promise.catch(() => [] as QueryDocumentSnapshot<DocumentData>[]);
    const [classDocs, studentDocs, guardianDocs, enrollmentDocs, paymentDocs, alertDocs, noticeDocs, tariffDocs, discountDocs, userDocs, trainerDocs] = await Promise.all([
      fs.getDocs(fs.query(fs.collection(db, 'clases'), fs.where('activa', '==', true))).then((result) => result.docs),
      all('alumnos'),
      all('apoderados'),
      all('matriculas'),
      all('pagos'),
      optional(all('alertas')),
      optional(all('avisos')),
      isAdmin ? all('tarifas') : Promise.resolve([]),
      isAdmin ? all('descuentos') : Promise.resolve([]),
      isAdmin ? optional(all('usuarios')) : Promise.resolve([]),
      isAdmin ? optional(all('entrenadores')) : Promise.resolve([]),
    ]);

    const users: UserView[] = userDocs.map((item) => {
      const data = item.data();
      return {
        id: item.id,
        nombre: `${str(data['nombres'])} ${str(data['apellidos'])}`.trim() || str(data['correo']) || item.id,
        correo: str(data['correo']),
        dni: str(data['dni']),
        telefono: str(data['telefono']),
        rol: data['rol'] as UserRole,
        activo: data['activo'] === true,
      };
    });
    const userName = new Map(users.map((user) => [user.id, user.nombre]));

    const groups = await Promise.all(classDocs.map(async (classDoc) => {
      const [roster, attendance] = await Promise.all([
        fs.getDocs(fs.query(fs.collection(db, 'clases', classDoc.id, 'lista'), fs.where('activo', '==', true))),
        fs.getDocs(fs.collection(db, 'clases', classDoc.id, 'asistencias')),
      ]);
      return { classDoc, roster: roster.docs, attendance: attendance.docs };
    }));

    const classes: ClassView[] = groups.map(({ classDoc, roster }) => this.toClassView(classDoc.id, classDoc.data(), roster.length, userName));
    const classById = new Map(classes.map((item) => [item.id, item]));

    const attendance: AttendanceRecord[] = [];
    for (const group of groups) {
      for (const record of group.attendance) {
        const data = record.data();
        const estado = str(data['estado']);
        if (!['PRESENTE', 'TARDANZA', 'AUSENTE'].includes(estado) || !data['alumnoId'] || !data['fecha']) continue;
        attendance.push({ id: record.id, claseId: group.classDoc.id, alumnoId: str(data['alumnoId']), fecha: str(data['fecha']), estado: estado as AttendanceStatus });
      }
    }
    const attendanceByStudent = new Map<string, AttendanceRecord[]>();
    for (const record of attendance) {
      const list = attendanceByStudent.get(record.alumnoId) ?? [];
      list.push(record);
      attendanceByStudent.set(record.alumnoId, list);
    }

    const payments: PaymentView[] = paymentDocs.map((item) => {
      const data = item.data();
      return { id: item.id, matriculaId: str(data['matriculaId']), fechaPago: str(data['fechaPago']), monto: num(data['monto']), medioPago: str(data['medioPago']), nroComprobante: str(data['nroComprobante']) };
    });
    const paymentsByEnrollment = new Map<string, PaymentView[]>();
    for (const payment of payments) {
      const list = paymentsByEnrollment.get(payment.matriculaId) ?? [];
      list.push(payment);
      paymentsByEnrollment.set(payment.matriculaId, list);
    }

    const studentById = new Map(studentDocs.map((item) => [item.id, item.data()]));
    const guardianById = new Map(guardianDocs.map((item) => [item.id, item.data()]));
    const enrollmentById = new Map(enrollmentDocs.map((item) => [item.id, item.data()]));
    const activeEnrollmentByStudent = new Map<string, QueryDocumentSnapshot<DocumentData>>();
    for (const item of enrollmentDocs) {
      const data = item.data();
      if (data['estado'] !== 'ACTIVA') continue;
      const current = activeEnrollmentByStudent.get(str(data['alumnoId']));
      if (!current || str(current.data()['fechaInicio']) < str(data['fechaInicio'])) activeEnrollmentByStudent.set(str(data['alumnoId']), item);
    }

    const today = isoDate();
    const students: StudentView[] = [];
    const seen = new Set<string>();
    for (const group of groups) {
      const classView = classById.get(group.classDoc.id);
      for (const rosterEntry of group.roster) {
        const rosterData = rosterEntry.data();
        const alumnoId = str(rosterData['alumnoId'] || rosterEntry.id);
        const student = studentById.get(alumnoId);
        if (!student || seen.has(alumnoId)) continue;
        seen.add(alumnoId);
        const matriculaId = str(rosterData['matriculaId']) || activeEnrollmentByStudent.get(alumnoId)?.id || '';
        students.push(this.toStudentView(alumnoId, student, guardianById, matriculaId, enrollmentById.get(matriculaId),
          classView, attendanceByStudent.get(alumnoId) ?? [], paymentsByEnrollment.get(matriculaId) ?? [], today));
      }
    }
    students.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

    const alertDataById = new Map(alertDocs.map((item) => [item.id, item.data()]));
    const noticeById = new Map(noticeDocs.map((item) => [item.id, item.data()]));
    const alerts = students.map((student) => this.toAlert(student, alertDataById, noticeById)).filter((item): item is AlertView => !!item);
    const debtNotices: Record<string, number> = {};
    for (const data of noticeById.values()) {
      if (data['tipo'] === 'DEUDA' && data['matriculaId']) debtNotices[str(data['matriculaId'])] = num(data['intentos']);
    }

    const tariffs: TariffView[] = tariffDocs.filter((item) => item.data()['activa'] === true).map((item) => {
      const data = item.data();
      return {
        id: item.id, sedeNombre: str(data['sedeNombre']), nivelNombre: str(data['nivelNombre']), frecuenciaSemanal: num(data['frecuenciaSemanal']),
        cantidadClases: num(data['cantidadClases']), monto: num(data['monto']), duracionDias: num(data['duracionDias'], 30), vigenteDesde: str(data['vigenteDesde']),
      };
    }).sort((a, b) => a.sedeNombre.localeCompare(b.sedeNombre) || a.nivelNombre.localeCompare(b.nivelNombre) || b.vigenteDesde.localeCompare(a.vigenteDesde));

    const discounts: DiscountView[] = discountDocs.filter((item) => item.data()['activo'] === true).map((item) => {
      const data = item.data();
      return {
        id: item.id, tipo: data['tipo'] as DiscountType, nombre: str(data['nombre']), porcentaje: num(data['porcentaje']),
        vigenteDesde: str(data['vigenteDesde']), vigenteHasta: str(data['vigenteHasta']), autorizadoPorNombre: str(data['autorizadoPorNombre']),
      };
    });

    const trainers = this.toTrainers(trainerDocs, users, classes);
    return { loadedAt: new Date().toISOString(), classes, students, alerts, attendance, payments, tariffs, discounts, trainers, users, debtNotices };
  }

  toClassView(id: string, data: DocumentData, inscritos: number, userName = new Map<string, string>()): ClassView {
    const diasSemana = Array.isArray(data['diasSemana']) ? sortDays(data['diasSemana'].map(String)) : [];
    const nivel = str(data['nivelNombre'] || 'Nivel sin nombre');
    const horario = `${shortDaysSlash(diasSemana)} ${hourShort(str(data['horaInicio']))}`.trim();
    const cupo = data['cupoMaximo'] === null ? null : data['cupoMaximo'] === undefined ? cupoPorNivel(nivel) : num(data['cupoMaximo']);
    return {
      id,
      sedeNombre: str(data['sedeNombre'] || 'Sede sin nombre'),
      nivelNombre: nivel,
      diasSemana,
      horaInicio: str(data['horaInicio']),
      horaFin: str(data['horaFin']),
      piscina: str(data['piscina']),
      entrenadorId: str(data['entrenadorId']),
      entrenadorFichaId: str(data['entrenadorFichaId']),
      entrenadorNombre: str(data['entrenadorNombre']) || userName.get(str(data['entrenadorId'])) || 'Entrenador asignado',
      cupoMaximo: cupo,
      inscritos,
      label: `${nivel} · ${horario}`,
      horario,
    };
  }

  private toTrainers(docs: QueryDocumentSnapshot<DocumentData>[], users: UserView[], classes: ClassView[]): TrainerView[] {
    const count = (fichaId: string, usuarioId: string) => classes
      .filter((item) => (fichaId && item.entrenadorFichaId === fichaId) || (!item.entrenadorFichaId && usuarioId && item.entrenadorId === usuarioId)).length;
    const fichas: TrainerView[] = docs.map((item) => {
      const data = item.data();
      const nombres = str(data['nombres']);
      const apellidos = str(data['apellidos']);
      const usuarioId = str(data['usuarioId']);
      return {
        key: item.id, fichaId: item.id, nombres, apellidos, nombre: `${nombres} ${apellidos}`.trim() || 'Entrenador sin nombre',
        dni: str(data['dni']), telefono: str(data['telefono']), sedes: Array.isArray(data['sedes']) ? data['sedes'].map(String) : [],
        usuarioId, activo: data['activo'] !== false, clases: count(item.id, usuarioId),
      };
    });
    const linked = new Set(fichas.map((item) => item.usuarioId).filter(Boolean));
    const accountsOnly: TrainerView[] = users.filter((user) => user.rol === 'ENTRENADOR' && user.activo && !linked.has(user.id)).map((user) => ({
      key: `uid:${user.id}`, fichaId: '', nombres: user.nombre, apellidos: '', nombre: user.nombre, dni: user.dni, telefono: user.telefono,
      sedes: [], usuarioId: user.id, activo: true, clases: count('', user.id),
    }));
    return [...fichas, ...accountsOnly].sort((a, b) => Number(b.activo) - Number(a.activo) || a.nombre.localeCompare(b.nombre, 'es'));
  }

  private toStudentView(
    alumnoId: string, student: DocumentData, guardianById: Map<string, DocumentData>, matriculaId: string,
    enrollment: DocumentData | undefined, clase: ClassView | undefined, asistencias: AttendanceRecord[], pagos: PaymentView[], today: string,
  ): StudentView {
    const guardianIds = Array.isArray(student['apoderadoIds']) ? (student['apoderadoIds'] as string[]) : [];
    const apoderadoId = str(enrollment?.['apoderadoId']) || guardianIds[0] || '';
    const guardian = apoderadoId ? guardianById.get(apoderadoId) : undefined;
    const sorted = [...asistencias].sort((a, b) => b.fecha.localeCompare(a.fecha));
    const fechaInicio = str(enrollment?.['fechaInicio']);
    const fechaVencimiento = str(enrollment?.['fechaVencimiento']);
    const cantidadClases = num(enrollment?.['cantidadClases']);
    const clasesUsadas = fechaInicio
      ? sorted.filter((item) => item.estado !== 'AUSENTE' && item.fecha >= fechaInicio && (!fechaVencimiento || item.fecha <= fechaVencimiento)).length
      : 0;
    const montoTotal = num(enrollment?.['montoTotal']);
    const pagado = round2(pagos.reduce((sum, item) => sum + item.monto, 0));
    const saldo = Math.max(0, round2(montoTotal - pagado));
    const initialPayment = pagos.find((item) => item.id.endsWith('_inicial'));
    const fechaLimiteSaldo = fechaInicio ? addDays((initialPayment?.fechaPago ?? '').slice(0, 10) || fechaInicio, DIAS_PARA_COMPLETAR_SALDO) : '';
    const nombres = str(student['nombres']);
    const apellidos = str(student['apellidos']);
    const age = ageFrom(str(student['fechaNacimiento']));
    const mayorDeEdad = age !== null && age >= MAYORIA_DE_EDAD;
    return {
      alumnoId,
      nombres,
      apellidos,
      nombre: `${nombres} ${apellidos}`.trim() || 'Alumno sin nombre',
      dni: str(student['dni']),
      fechaNacimiento: str(student['fechaNacimiento']),
      direccion: str(student['direccion']),
      telefono: str(student['telefono']),
      apoderadoId,
      apoderadoNombre: guardian ? `${str(guardian['nombres'])} ${str(guardian['apellidos'])}`.trim() : mayorDeEdad ? 'Mayor de edad' : 'Sin apoderado registrado',
      apoderadoDni: str(guardian?.['dni']),
      apoderadoTelefono: str(guardian?.['telefono']),
      apoderadoCorreo: str(guardian?.['correo']),
      contactoTelefono: str(guardian?.['telefono']) || str(student['telefono']),
      mayorDeEdad,
      matriculaId,
      codigo: str(enrollment?.['codigo']),
      clase,
      sede: clase?.sedeNombre ?? str(enrollment?.['sedeNombre']),
      nivel: clase?.nivelNombre ?? str(enrollment?.['nivelNombre']),
      horario: clase?.horario ?? '',
      fechaInicio,
      fechaVencimiento,
      cantidadClases,
      clasesUsadas,
      montoTotal,
      pagado,
      saldo,
      fechaLimiteSaldo,
      estadoMatricula: (str(enrollment?.['estado']) as EnrollmentStatus) || '',
      chip: this.paymentChip(!!enrollment, saldo, fechaLimiteSaldo, fechaVencimiento, cantidadClases, clasesUsadas, today),
      asistencias: sorted,
      ultimaAsistencia: sorted.find((item) => item.estado !== 'AUSENTE')?.fecha,
      pagos,
    };
  }

  /** Combina el estado del pago con la vigencia de la mensualidad (RF05, RF11). */
  private paymentChip(hasEnrollment: boolean, saldo: number, limite: string, vence: string, total: number, usadas: number, today: string): PaymentChip {
    if (!hasEnrollment) return 'SIN_MATRICULA';
    if ((vence && vence < today) || (total > 0 && usadas >= total)) return 'VENCIDO';
    if (saldo > 0) return limite && limite < today ? 'PENDIENTE' : 'ADELANTO';
    if ((vence && daysBetween(today, vence) <= 5) || (total > 0 && total - usadas <= 1)) return 'VENCE_PRONTO';
    return 'PAGADO';
  }

  /** Regla de alertas: 3 faltas consecutivas o más de un mes sin asistir (RF10). */
  private toAlert(student: StudentView, alertData: Map<string, DocumentData>, notices: Map<string, DocumentData>): AlertView | null {
    const streak = student.asistencias.map(({ fecha, estado }) => ({ fecha, estado }));
    const reference = student.ultimaAsistencia ?? student.fechaInicio;
    let tipo: AlertType | null = null;
    let id = '';
    let motivo = '';
    if (requiresGuardianFollowUp(streak)) {
      tipo = 'TRES_FALTAS_CONSECUTIVAS';
      let oldest = student.asistencias[0]?.fecha ?? '';
      for (const record of student.asistencias) {
        if (record.estado !== 'AUSENTE') break;
        oldest = record.fecha;
      }
      id = `${student.alumnoId}_${tipo}_${oldest}`;
      motivo = `${countConsecutiveAbsences(streak)} faltas seguidas`;
    } else if (reference && hasMissedOneMonth(reference)) {
      tipo = 'BAJA_POR_UN_MES';
      id = `${student.alumnoId}_${tipo}_${reference}`;
      motivo = `${daysBetween(reference, isoDate())} días sin asistir`;
    }
    if (!tipo) return null;
    const data = alertData.get(id);
    const notice = notices.get(id);
    return {
      id,
      tipo,
      student,
      motivo,
      atendida: data?.['atendida'] === true,
      canal: (str(data?.['canalSeguimiento']) as AlertView['canal']) || '',
      intentos: num(notice?.['intentos']),
      asistenciaIds: student.asistencias.map((item) => item.id),
    };
  }

  /**
   * Mensualidad vigente para una sede y frecuencia: usa la tarifa registrada por el
   * administrador (la del nivel exacto primero) y, si no hay, el precio oficial.
   */
  tariffFor(tariffs: TariffView[], sede: string, nivel: string, frecuencia: number, fecha = isoDate()): TariffView | null {
    const registered = tariffs
      .filter((item) => item.sedeNombre === sede && item.frecuenciaSemanal === frecuencia
        && (!item.nivelNombre || item.nivelNombre === nivel) && item.vigenteDesde <= fecha)
      .sort((a, b) => Number(!!b.nivelNombre) - Number(!!a.nivelNombre) || b.vigenteDesde.localeCompare(a.vigenteDesde))[0];
    if (registered) return registered;
    const official = paquetesDeSede(sede).find((item) => item.frecuenciaSemanal === frecuencia);
    if (!official) return null;
    return {
      id: '', oficial: true, sedeNombre: sede, nivelNombre: '', frecuenciaSemanal: frecuencia,
      cantidadClases: official.cantidadClases, monto: official.monto, duracionDias: 30, vigenteDesde: '',
    };
  }

  // -------------------------------------------------------------------------
  // Escritura
  // -------------------------------------------------------------------------
  /** Campos del entrenador que se guardan en la clase. */
  private trainerFields(key: string) {
    const trainer = this.snapshot()?.trainers.find((item) => item.key === key);
    if (!trainer) throw new Error('Elige un entrenador de la lista.');
    return { entrenadorFichaId: trainer.fichaId, entrenadorId: trainer.usuarioId, entrenadorNombre: trainer.nombre };
  }

  async createClass(input: NewClassInput): Promise<void> {
    const { db, fs } = await this.firebase.firestore();
    const { entrenadorClave, ...data } = input;
    await fs.addDoc(fs.collection(db, 'clases'), {
      ...data,
      ...this.trainerFields(entrenadorClave),
      cupoMaximo: cupoPorNivel(input.nivelNombre),
      inscritos: 0,
      activa: true,
      creadoEn: fs.serverTimestamp(),
    });
    await this.load(true);
  }

  /** Cambia el entrenador de una clase (queda en el historial). */
  async assignTrainer(clase: ClassView, key: string): Promise<void> {
    const handle = await this.firebase.firestore();
    const { db, fs } = handle;
    const fields = this.trainerFields(key);
    const batch = fs.writeBatch(db);
    batch.update(fs.doc(db, 'clases', clase.id), fields);
    this.log(handle, batch, {
      entidad: 'clase', entidadId: clase.id, campo: 'entrenador', valorAnterior: clase.entrenadorNombre, valorNuevo: fields.entrenadorNombre,
      descripcion: `cambió el entrenador de ${clase.label} (${clase.sedeNombre}): ${clase.entrenadorNombre} → ${fields.entrenadorNombre}`,
    });
    await batch.commit();
    await this.load(true);
  }

  /**
   * Crea o actualiza la ficha de un entrenador. Si cambia su nombre o su cuenta de la app,
   * actualiza también las clases que tiene asignadas.
   */
  async saveTrainer(input: TrainerInput, current?: TrainerView): Promise<void> {
    const handle = await this.firebase.firestore();
    const { db, fs } = handle;
    const data = {
      nombres: input.nombres.trim(), apellidos: input.apellidos.trim(), dni: input.dni.trim(), telefono: input.telefono.trim(),
      sedes: input.sedes, usuarioId: input.usuarioId,
    };
    const nombre = `${data.nombres} ${data.apellidos}`.trim();
    const batch = fs.writeBatch(db);
    const ref = current?.fichaId ? fs.doc(db, 'entrenadores', current.fichaId) : fs.doc(fs.collection(db, 'entrenadores'));
    if (current?.fichaId) batch.update(ref, { ...data, actualizadoEn: fs.serverTimestamp() });
    else batch.set(ref, { ...data, activo: true, creadoEn: fs.serverTimestamp() });
    // Clases del entrenador: por ficha o, si solo tenía cuenta, por su UID.
    const classes = (this.snapshot()?.classes ?? []).filter((item) => current
      && ((current.fichaId && item.entrenadorFichaId === current.fichaId) || (!item.entrenadorFichaId && current.usuarioId && item.entrenadorId === current.usuarioId)));
    for (const clase of classes) {
      batch.update(fs.doc(db, 'clases', clase.id), { entrenadorFichaId: ref.id, entrenadorId: data.usuarioId, entrenadorNombre: nombre });
    }
    this.log(handle, batch, {
      entidad: 'entrenador', entidadId: ref.id, campo: current ? 'ficha' : 'alta', valorNuevo: nombre,
      descripcion: current?.fichaId ? `actualizó la ficha del entrenador ${nombre}` : `registró al entrenador ${nombre}`,
    });
    await batch.commit();
    await this.load(true);
  }

  async setTrainerActive(trainer: TrainerView, activo: boolean): Promise<void> {
    if (!trainer.fichaId) throw new Error('Primero guarda la ficha del entrenador.');
    if (!activo && trainer.clases > 0) throw new Error(`${trainer.nombre} tiene ${trainer.clases} clase(s) asignada(s). Asígnalas a otro entrenador antes de desactivarlo.`);
    const { db, fs } = await this.firebase.firestore();
    await fs.updateDoc(fs.doc(db, 'entrenadores', trainer.fichaId), { activo });
    await this.load(true);
  }

  async createTariff(input: Omit<TariffView, 'id'>): Promise<void> {
    const { db, fs } = await this.firebase.firestore();
    await fs.addDoc(fs.collection(db, 'tarifas'), { ...input, activa: true, creadoEn: fs.serverTimestamp() });
    await this.load(true);
  }

  async createDiscount(input: { tipo: DiscountType; nombre: string; porcentaje: number; vigenteDesde: string; vigenteHasta: string }): Promise<void> {
    const { db, fs } = await this.firebase.firestore();
    await fs.addDoc(fs.collection(db, 'descuentos'), {
      ...input,
      autorizadoPor: this.uid(),
      autorizadoPorNombre: this.auth.displayName(),
      activo: true,
      creadoEn: fs.serverTimestamp(),
    });
    await this.load(true);
  }

  async deactivateDiscount(id: string): Promise<void> {
    const { db, fs } = await this.firebase.firestore();
    await fs.updateDoc(fs.doc(db, 'descuentos', id), { activo: false, desactivadoPor: this.uid(), desactivadoEn: fs.serverTimestamp() });
    await this.load(true);
  }

  /** Edita datos del alumno, del apoderado y, si cambia, la clase (RF12, RNF04). */
  async updateStudent(student: StudentView, changes: StudentChanges): Promise<void> {
    const handle = await this.firebase.firestore();
    const { db, fs } = handle;
    const newClass = this.snapshot()?.classes.find((item) => item.id === changes.claseId);
    const classChanged = !!student.clase && !!newClass && newClass.id !== student.clase.id;
    await fs.runTransaction(db, async (tx) => {
      let newClassCount = 0;
      let oldClassCount = 0;
      if (classChanged && newClass && student.clase) {
        const [newSnap, oldSnap] = await Promise.all([tx.get(fs.doc(db, 'clases', newClass.id)), tx.get(fs.doc(db, 'clases', student.clase.id))]);
        if (!newSnap.exists() || newSnap.data()['activa'] !== true) throw new Error('La clase elegida ya no está activa.');
        newClassCount = Math.max(num(newSnap.data()['inscritos']), newClass.inscritos);
        oldClassCount = Math.max(num(oldSnap.data()?.['inscritos']), student.clase.inscritos);
        if (newClass.cupoMaximo !== null && newClassCount >= newClass.cupoMaximo) throw new Error('La clase elegida no tiene cupo disponible.');
      }
      const studentUpdates: Record<string, string> = {};
      const fields: Array<[keyof StudentChanges, keyof StudentView, string]> = [
        ['nombres', 'nombres', 'nombres'], ['apellidos', 'apellidos', 'apellidos'], ['dni', 'dni', 'DNI'], ['telefono', 'telefono', 'el celular'],
      ];
      for (const [key, current, label] of fields) {
        const value = changes[key].trim();
        if (value !== student[current]) {
          studentUpdates[key] = value;
          this.log(handle, tx, { entidad: 'alumno', entidadId: student.alumnoId, alumnoId: student.alumnoId, campo: key, valorAnterior: student[current], valorNuevo: value, descripcion: `cambió ${label} del alumno: ${student[current] || '—'} → ${value}` });
        }
      }
      if (Object.keys(studentUpdates).length) tx.update(fs.doc(db, 'alumnos', student.alumnoId), studentUpdates);
      if (student.apoderadoId) {
        const guardianUpdates: Record<string, string> = {};
        if (changes.apoderadoNombre.trim() !== student.apoderadoNombre) {
          guardianUpdates['nombres'] = changes.apoderadoNombre.trim();
          guardianUpdates['apellidos'] = '';
          this.log(handle, tx, { entidad: 'apoderado', entidadId: student.apoderadoId, alumnoId: student.alumnoId, campo: 'nombre', valorAnterior: student.apoderadoNombre, valorNuevo: changes.apoderadoNombre.trim(), descripcion: `cambió el nombre del apoderado: ${student.apoderadoNombre} → ${changes.apoderadoNombre.trim()}` });
        }
        if (changes.apoderadoTelefono.trim() !== student.apoderadoTelefono) {
          guardianUpdates['telefono'] = changes.apoderadoTelefono.trim();
          this.log(handle, tx, { entidad: 'apoderado', entidadId: student.apoderadoId, alumnoId: student.alumnoId, campo: 'telefono', valorAnterior: student.apoderadoTelefono, valorNuevo: changes.apoderadoTelefono.trim(), descripcion: `cambió el celular del apoderado: ${student.apoderadoTelefono || '—'} → ${changes.apoderadoTelefono.trim()}` });
        }
        if (Object.keys(guardianUpdates).length) tx.update(fs.doc(db, 'apoderados', student.apoderadoId), guardianUpdates);
      }
      const fullName = `${changes.nombres.trim()} ${changes.apellidos.trim()}`.trim();
      if (classChanged && newClass && student.clase) {
        const oldRef = fs.doc(db, 'clases', student.clase.id, 'lista', student.alumnoId);
        tx.update(oldRef, { activo: false, motivoSalida: 'CAMBIO_DE_CLASE', retiradoEn: fs.serverTimestamp() });
        tx.set(fs.doc(db, 'clases', newClass.id, 'lista', student.alumnoId), {
          alumnoId: student.alumnoId, nombre: fullName, matriculaId: student.matriculaId, nivelNombre: newClass.nivelNombre,
          fechaInicio: student.fechaInicio, fechaVencimiento: student.fechaVencimiento, cantidadClases: student.cantidadClases,
          esNuevo: false, activo: true, agregadoEn: fs.serverTimestamp(),
        });
        tx.update(fs.doc(db, 'clases', student.clase.id), { inscritos: Math.max(0, oldClassCount - 1) });
        tx.update(fs.doc(db, 'clases', newClass.id), { inscritos: newClassCount + 1 });
        if (student.matriculaId) {
          tx.update(fs.doc(db, 'matriculas', student.matriculaId), { claseId: newClass.id, sedeNombre: newClass.sedeNombre, nivelNombre: newClass.nivelNombre });
        }
        const changeText = student.clase.nivelNombre !== newClass.nivelNombre
          ? `cambió el nivel: ${student.clase.nivelNombre} → ${newClass.nivelNombre} (${newClass.horario}, ${newClass.sedeNombre})`
          : `cambió el horario: ${student.clase.horario} → ${newClass.horario} (${newClass.sedeNombre})`;
        this.log(handle, tx, { entidad: 'matricula', entidadId: student.matriculaId || student.alumnoId, alumnoId: student.alumnoId, campo: 'claseId', valorAnterior: student.clase.id, valorNuevo: newClass.id, descripcion: changeText });
      } else if (fullName !== student.nombre && student.clase) {
        tx.update(fs.doc(db, 'clases', student.clase.id, 'lista', student.alumnoId), { nombre: fullName });
      }
    });
    await this.load(true);
  }

  /** Da de baja o congela la matrícula, libera el cupo y conserva el historial (RF12). */
  async withdrawStudent(student: StudentView, motivo: string, estado: 'RETIRADA' | 'CONGELADA'): Promise<void> {
    const handle = await this.firebase.firestore();
    const { db, fs } = handle;
    await fs.runTransaction(db, async (tx) => {
      const classRef = student.clase ? fs.doc(db, 'clases', student.clase.id) : null;
      const classSnap = classRef ? await tx.get(classRef) : null;
      if (classRef && student.clase) {
        const count = Math.max(num(classSnap?.data()?.['inscritos']), student.clase.inscritos);
        tx.update(fs.doc(classRef, 'lista', student.alumnoId), { activo: false, motivoSalida: motivo, retiradoEn: fs.serverTimestamp() });
        tx.update(classRef, { inscritos: Math.max(0, count - 1) });
      }
      if (student.matriculaId) {
        tx.update(fs.doc(db, 'matriculas', student.matriculaId), { estado, motivoBaja: motivo, fechaBaja: isoDate() });
      }
      if (estado === 'RETIRADA') tx.update(fs.doc(db, 'alumnos', student.alumnoId), { activo: false });
      this.log(handle, tx, {
        entidad: 'matricula', entidadId: student.matriculaId || student.alumnoId, alumnoId: student.alumnoId, campo: 'estado',
        valorAnterior: student.estadoMatricula || 'ACTIVA', valorNuevo: estado,
        descripcion: `${estado === 'CONGELADA' ? 'congeló la matrícula' : 'dio de baja al alumno'}${student.clase ? ` y liberó su cupo en ${student.clase.label}` : ''}. Motivo: ${motivo}`,
      });
    });
    await this.load(true);
  }

  /** Registra un pago del saldo pendiente (RF05). */
  async registerPayment(student: StudentView, monto: number, medioPago: PaymentMethod, comprobante: string): Promise<void> {
    if (!student.matriculaId) throw new Error('El alumno no tiene una matrícula registrada.');
    const amount = round2(monto);
    if (amount <= 0 || amount > student.saldo) throw new Error(`El monto debe ser mayor a 0 y no superar el saldo de S/ ${student.saldo.toFixed(2)}.`);
    const handle = await this.firebase.firestore();
    const { db, fs } = handle;
    const batch = fs.writeBatch(db);
    const saldo = round2(student.saldo - amount);
    batch.set(fs.doc(db, 'pagos', `${student.matriculaId}_${Date.now()}`), {
      matriculaId: student.matriculaId, fechaPago: new Date().toISOString(), monto: amount, medioPago, saldoPendiente: saldo,
      nroComprobante: comprobante.trim(), estado: saldo === 0 ? 'PAGADO' : 'ADELANTO', registradoPor: this.uid(),
    });
    this.log(handle, batch, { entidad: 'pago', entidadId: student.matriculaId, alumnoId: student.alumnoId, campo: 'monto', valorAnterior: student.saldo, valorNuevo: saldo, descripcion: `registró un pago de S/ ${amount.toFixed(2)}; saldo pendiente S/ ${saldo.toFixed(2)}` });
    await batch.commit();
    await this.load(true);
  }

  /** Registra la llamada manual al apoderado (seguimiento existente). */
  async registerCall(alert: AlertView): Promise<void> {
    const { db, fs } = await this.firebase.firestore();
    await fs.setDoc(fs.doc(db, 'alertas', alert.id), {
      ...this.alertBase(alert), atendida: true, atendidaPor: this.uid(), atendidaEn: fs.serverTimestamp(), canalSeguimiento: 'LLAMADA_MANUAL',
    }, { merge: true });
    await this.load(true);
  }

  /**
   * Registra el aviso por WhatsApp (RF13). El mensaje se abre en WhatsApp con un
   * toque; aquí se guarda el aviso con su estado e intentos para evitar duplicados.
   */
  async registerWhatsappNotice(params: { alert?: AlertView; student: StudentView; destinatario: string; tipo: 'INASISTENCIA' | 'DEUDA' }): Promise<void> {
    const { db, fs } = await this.firebase.firestore();
    const noticeId = params.alert ? params.alert.id : `${params.student.matriculaId}_DEUDA_${params.student.fechaLimiteSaldo}`;
    const batch = fs.writeBatch(db);
    batch.set(fs.doc(db, 'avisos', noticeId), {
      alertaId: params.alert?.id ?? '', matriculaId: params.student.matriculaId, alumnoId: params.student.alumnoId, apoderadoId: params.student.apoderadoId,
      destinatario: params.destinatario, canal: 'WHATSAPP', tipo: params.tipo, estado: 'ENVIADO', intentos: fs.increment(1),
      creadoEn: fs.serverTimestamp(), enviadoEn: fs.serverTimestamp(), enviadoPor: this.uid(),
    }, { merge: true });
    if (params.alert) {
      batch.set(fs.doc(db, 'alertas', params.alert.id), {
        ...this.alertBase(params.alert), atendida: true, estadoAviso: 'ENVIADO', canalSeguimiento: 'WHATSAPP', atendidaPor: this.uid(), atendidaEn: fs.serverTimestamp(),
      }, { merge: true });
    }
    await batch.commit();
    await this.load(true);
  }

  async getHistory(alumnoId: string): Promise<HistoryEntry[]> {
    const { db, fs } = await this.firebase.firestore();
    const result = await fs.getDocs(fs.query(fs.collection(db, 'historialCambios'), fs.where('alumnoId', '==', alumnoId)));
    return result.docs.map((item) => item.data() as HistorialCambioDoc)
      .map((item) => ({ fechaHora: item.fechaHora, usuarioNombre: item.usuarioNombre, descripcion: item.descripcion }))
      .sort((a, b) => b.fechaHora.localeCompare(a.fechaHora));
  }

  /** Añade una entrada al historial de cambios dentro de la misma operación (RNF04). */
  log(handle: FirestoreHandle, writer: Transaction | WriteBatch, entry: Omit<HistorialCambioDoc, 'usuarioId' | 'usuarioNombre' | 'fechaHora'>): void {
    const { db, fs } = handle;
    const ref = fs.doc(fs.collection(db, 'historialCambios'));
    const data: HistorialCambioDoc = {
      ...entry,
      usuarioId: this.uid(),
      usuarioNombre: `${this.auth.roleLabel()} ${this.auth.displayName()}`.trim(),
      fechaHora: new Date().toISOString(),
    };
    (writer as WriteBatch).set(ref, data);
  }

  private alertBase(alert: AlertView) {
    return {
      alumnoId: alert.student.alumnoId,
      apoderadoIds: alert.student.apoderadoId ? [alert.student.apoderadoId] : [],
      tipo: alert.tipo,
      fechaGeneracion: new Date().toISOString(),
      asistenciasRelacionadas: alert.asistenciaIds,
    };
  }

  private uid(): string {
    const uid = this.auth.user()?.uid;
    if (!uid) throw new Error('Tu sesión expiró. Vuelve a iniciar sesión.');
    return uid;
  }
}
