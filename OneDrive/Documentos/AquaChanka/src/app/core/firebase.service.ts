import { Injectable } from '@angular/core';
import type { FirebaseApp, FirebaseOptions } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore, Timestamp } from 'firebase/firestore';
import { firebaseConfig, firebaseIsConfigured } from '../../environments/environment';
import type { AlumnoDoc, UsuarioDoc } from './models';
import { hasMissedOneMonth, requiresGuardianFollowUp } from './attendance-rules';
import type { AttendanceForStreak } from './attendance-rules';

export interface EnrollmentRecord {
  id: string;
  alumno?: { nombres?: string; apellidos?: string; dni?: string; fechaNacimiento?: string; telefono?: string; direccion?: string };
  apoderado?: { nombreCompleto?: string; telefono?: string };
  solicitud?: { sede?: string; nivel?: string; fechaInicio?: string; frecuencia?: string };
  estado?: string;
  creadoEn?: Timestamp;
  claseSeleccionada?: string;
  tarifaSeleccionada?: string;
}

export interface ClassOption {
  id: string;
  sedeNombre: string;
  nivelNombre: string;
  diasSemana: string[];
  horaInicio: string;
  horaFin: string;
}

export interface TrainerOption {
  id: string;
  nombre: string;
}

export interface TariffOption {
  id: string;
  sedeNombre: string;
  nivelNombre: string;
  frecuenciaSemanal: number;
  cantidadClases: number;
  monto: number;
  duracionDias: number;
  vigenteDesde: string;
}

export interface StudentMonitoringRecord {
  alumnoId: string;
  nombre: string;
  clase: string;
  asistencias: AttendanceForStreak[];
  asistenciaIds: string[];
  ultimaAsistencia?: string;
  apoderadoId?: string;
  apoderado: string;
  telefono: string;
  contactado: boolean;
  alertId?: string;
  alertType?: 'TRES_FALTAS_CONSECUTIVAS' | 'BAJA_POR_UN_MES';
}

export interface AdminDashboardData {
  alumnosActivos: number;
  porcentajeAsistencia: number;
  registrosAsistencia: number;
  students: StudentMonitoringRecord[];
}

export interface ClassRosterEntry {
  id: string;
  nombre: string;
  estado: 'PRESENTE' | 'TARDANZA' | 'AUSENTE';
}

@Injectable({ providedIn: 'root' })
export class FirebaseService {
  readonly isConfigured = firebaseIsConfigured;
  private firebasePromise: Promise<{
    db: Firestore;
    firestoreSdk: typeof import('firebase/firestore');
  }> | null = null;
  private authPromise: Promise<{ auth: Auth; authSdk: typeof import('firebase/auth') }> | null = null;

  async getAuth(): Promise<{ auth: Auth; authSdk: typeof import('firebase/auth') }> {
    if (!firebaseIsConfigured) throw new Error('Firebase no está configurado.');
    this.authPromise ??= this.initializeAuth();
    return this.authPromise;
  }

  async getUserProfile(uid: string): Promise<(UsuarioDoc & { uid: string }) | null> {
    const { db, firestoreSdk } = await this.getFirestore();
    const profile = await firestoreSdk.getDoc(firestoreSdk.doc(db, 'usuarios', uid));
    return profile.exists() ? ({ uid: profile.id, ...profile.data() } as UsuarioDoc & { uid: string }) : null;
  }

  async createEnrollment(data: Record<string, unknown>, userId: string): Promise<string> {
    const { db, firestoreSdk } = await this.getFirestore();
    const result = await firestoreSdk.addDoc(firestoreSdk.collection(db, 'inscripciones'), {
      ...data,
      estado: 'PENDIENTE_VALIDACION',
      registradoPor: userId,
      creadoEn: firestoreSdk.serverTimestamp(),
    });
    return result.id;
  }

  async getRecentEnrollments(): Promise<EnrollmentRecord[]> {
    const { db, firestoreSdk } = await this.getFirestore();
    const enrollments = await firestoreSdk.getDocs(firestoreSdk.query(
      firestoreSdk.collection(db, 'inscripciones'),
      firestoreSdk.orderBy('creadoEn', 'desc'),
      firestoreSdk.limit(50),
    ));
    return enrollments.docs.map((item) => ({ id: item.id, ...item.data() }));
  }

  async getActiveClasses(onlyTrainerUid?: string): Promise<ClassOption[]> {
    const { db, firestoreSdk } = await this.getFirestore();
    const constraints = [firestoreSdk.where('activa', '==', true)];
    if (onlyTrainerUid) constraints.push(firestoreSdk.where('entrenadorId', '==', onlyTrainerUid));
    const result = await firestoreSdk.getDocs(firestoreSdk.query(
      firestoreSdk.collection(db, 'clases'),
      ...constraints,
    ));
    return result.docs.map((item) => {
      const data = item.data();
      const days = Array.isArray(data['diasSemana']) ? data['diasSemana'].map(String) : [];
      return {
        id: item.id,
        sedeNombre: String(data['sedeNombre'] ?? data['sedeId'] ?? 'Sede sin nombre'),
        nivelNombre: String(data['nivelNombre'] ?? data['nivelId'] ?? 'Nivel sin nombre'),
        diasSemana: days,
        horaInicio: String(data['horaInicio'] ?? ''),
        horaFin: String(data['horaFin'] ?? ''),
      };
    });
  }

  async getActiveTrainers(): Promise<TrainerOption[]> {
    const { db, firestoreSdk } = await this.getFirestore();
    const result = await firestoreSdk.getDocs(firestoreSdk.query(
      firestoreSdk.collection(db, 'usuarios'),
      firestoreSdk.where('rol', '==', 'ENTRENADOR'),
      firestoreSdk.where('activo', '==', true),
    ));
    return result.docs.map((item) => {
      const data = item.data();
      return {
        id: item.id,
        nombre: `${String(data['nombres'] ?? '')} ${String(data['apellidos'] ?? '')}`.trim() || String(data['correo'] ?? item.id),
      };
    });
  }

  async getAdminDashboard(): Promise<AdminDashboardData> {
    const { db, firestoreSdk } = await this.getFirestore();
    const [classes, students, guardians, alerts] = await Promise.all([
      firestoreSdk.getDocs(firestoreSdk.query(firestoreSdk.collection(db, 'clases'), firestoreSdk.where('activa', '==', true))),
      firestoreSdk.getDocs(firestoreSdk.query(firestoreSdk.collection(db, 'alumnos'), firestoreSdk.where('activo', '==', true))),
      firestoreSdk.getDocs(firestoreSdk.collection(db, 'apoderados')),
      firestoreSdk.getDocs(firestoreSdk.collection(db, 'alertas')),
    ]);
    const studentById = new Map(students.docs.map((item) => [item.id, item.data()]));
    const guardianById = new Map(guardians.docs.map((item) => [item.id, item.data()]));
    const alertById = new Map(alerts.docs.map((item) => [item.id, item.data()]));
    const classGroups = await Promise.all(classes.docs.map(async (classDoc) => {
      const [roster, attendance] = await Promise.all([
        firestoreSdk.getDocs(firestoreSdk.query(
          firestoreSdk.collection(db, 'clases', classDoc.id, 'lista'),
          firestoreSdk.where('activo', '==', true),
        )),
        firestoreSdk.getDocs(firestoreSdk.collection(db, 'clases', classDoc.id, 'asistencias')),
      ]);
      return { classDoc, roster: roster.docs, attendance: attendance.docs };
    }));
    const attendanceByStudent = new Map<string, Array<AttendanceForStreak & { id: string }>>();
    let attendedCount = 0;
    let attendanceCount = 0;
    for (const group of classGroups) {
      for (const record of group.attendance) {
        const data = record.data();
        const studentId = String(data['alumnoId'] ?? '');
        const status = data['estado'];
        const date = String(data['fecha'] ?? '');
        if (!studentId || !date || !['PRESENTE', 'TARDANZA', 'AUSENTE'].includes(String(status))) continue;
        attendanceCount++;
        if (status === 'PRESENTE' || status === 'TARDANZA') attendedCount++;
        const records = attendanceByStudent.get(studentId) ?? [];
        records.push({ id: record.id, fecha: date, estado: status as AttendanceForStreak['estado'] });
        attendanceByStudent.set(studentId, records);
      }
    }
    const monitoring: StudentMonitoringRecord[] = [];
    for (const group of classGroups) {
      const classData = group.classDoc.data();
      const className = `${String(classData['nivelNombre'] ?? '')} · ${String(classData['sedeNombre'] ?? '')} · ${String(classData['horaInicio'] ?? '')}`;
      for (const rosterEntry of group.roster) {
        const rosterData = rosterEntry.data();
        const studentId = String(rosterData['alumnoId'] ?? rosterEntry.id);
        const student = studentById.get(studentId);
        if (!student) continue;
        const records = (attendanceByStudent.get(studentId) ?? []).sort((a, b) => b.fecha.localeCompare(a.fecha));
        const streak = records.map(({ fecha, estado }) => ({ fecha, estado }));
        const lastAttended = records.find((item) => item.estado === 'PRESENTE' || item.estado === 'TARDANZA')?.fecha;
        const guardianIds = Array.isArray(student['apoderadoIds']) ? student['apoderadoIds'] as string[] : [];
        const guardianId = guardianIds[0];
        const guardian = guardianId ? guardianById.get(guardianId) : undefined;
        const type = requiresGuardianFollowUp(streak)
          ? 'TRES_FALTAS_CONSECUTIVAS'
          : hasMissedOneMonth(lastAttended) ? 'BAJA_POR_UN_MES' : undefined;
        let alertId: string | undefined;
        if (type === 'TRES_FALTAS_CONSECUTIVAS') {
          let oldestDateInCurrentStreak = records[0]?.fecha ?? '';
          for (const record of records) {
            if (record.estado !== 'AUSENTE') break;
            oldestDateInCurrentStreak = record.fecha;
          }
          alertId = `${studentId}_${type}_${oldestDateInCurrentStreak}`;
        } else if (type === 'BAJA_POR_UN_MES' && lastAttended) {
          alertId = `${studentId}_${type}_${lastAttended}`;
        }
        const alert = alertId ? alertById.get(alertId) : undefined;
        monitoring.push({
          alumnoId: studentId,
          nombre: `${String(student['nombres'] ?? '')} ${String(student['apellidos'] ?? '')}`.trim(),
          clase: className,
          asistencias: streak,
          asistenciaIds: records.map((item) => item.id),
          ultimaAsistencia: lastAttended,
          apoderadoId: guardianId,
          apoderado: guardian ? `${String(guardian['nombres'] ?? '')} ${String(guardian['apellidos'] ?? '')}`.trim() : 'Sin apoderado registrado',
          telefono: String(guardian?.['telefono'] ?? ''),
          contactado: alert?.['atendida'] === true,
          alertId,
          alertType: type,
        });
      }
    }
    return {
      alumnosActivos: students.size,
      porcentajeAsistencia: attendanceCount ? Math.round((attendedCount / attendanceCount) * 100) : 0,
      registrosAsistencia: attendanceCount,
      students: monitoring,
    };
  }

  async registerGuardianFollowUp(student: StudentMonitoringRecord, uid: string): Promise<void> {
    if (!student.alertId || !student.alertType) throw new Error('No hay una alerta activa para este alumno.');
    const { db, firestoreSdk } = await this.getFirestore();
    await firestoreSdk.setDoc(firestoreSdk.doc(db, 'alertas', student.alertId), {
      alumnoId: student.alumnoId,
      apoderadoIds: student.apoderadoId ? [student.apoderadoId] : [],
      tipo: student.alertType,
      fechaGeneracion: new Date().toISOString(),
      atendida: true,
      asistenciasRelacionadas: student.asistenciaIds,
      estadoAviso: 'PENDIENTE',
      atendidaPor: uid,
      atendidaEn: firestoreSdk.serverTimestamp(),
      canalSeguimiento: 'LLAMADA_MANUAL',
    }, { merge: true });
  }

  async createClass(data: Omit<ClassOption, 'id'> & { entrenadorId: string }): Promise<string> {
    const { db, firestoreSdk } = await this.getFirestore();
    const result = await firestoreSdk.addDoc(firestoreSdk.collection(db, 'clases'), {
      ...data,
      activa: true,
      creadoEn: firestoreSdk.serverTimestamp(),
    });
    return result.id;
  }

  async getActiveTariffs(): Promise<TariffOption[]> {
    const { db, firestoreSdk } = await this.getFirestore();
    const result = await firestoreSdk.getDocs(firestoreSdk.query(
      firestoreSdk.collection(db, 'tarifas'),
      firestoreSdk.where('activa', '==', true),
    ));
    return result.docs.map((item) => {
      const data = item.data();
      return {
        id: item.id,
        sedeNombre: String(data['sedeNombre'] ?? ''),
        nivelNombre: String(data['nivelNombre'] ?? ''),
        frecuenciaSemanal: Number(data['frecuenciaSemanal'] ?? 0),
        cantidadClases: Number(data['cantidadClases'] ?? 0),
        monto: Number(data['monto'] ?? 0),
        duracionDias: Number(data['duracionDias'] ?? 30),
        vigenteDesde: String(data['vigenteDesde'] ?? ''),
      };
    });
  }

  async createTariff(data: Omit<TariffOption, 'id'>): Promise<string> {
    const { db, firestoreSdk } = await this.getFirestore();
    const result = await firestoreSdk.addDoc(firestoreSdk.collection(db, 'tarifas'), {
      ...data,
      activa: true,
      creadoEn: firestoreSdk.serverTimestamp(),
    });
    return result.id;
  }

  async approveEnrollment(enrollment: EnrollmentRecord, classId: string, tariffId: string): Promise<void> {
    const { db, firestoreSdk } = await this.getFirestore();
    const enrollmentRef = firestoreSdk.doc(db, 'inscripciones', enrollment.id);
    const classRef = firestoreSdk.doc(db, 'clases', classId);
    const tariffRef = firestoreSdk.doc(db, 'tarifas', tariffId);
    const [snapshot, classSnapshot, tariffSnapshot] = await Promise.all([
      firestoreSdk.getDoc(enrollmentRef),
      firestoreSdk.getDoc(classRef),
      firestoreSdk.getDoc(tariffRef),
    ]);
    if (!snapshot.exists() || snapshot.data()['estado'] !== 'PENDIENTE_VALIDACION') {
      throw new Error('La solicitud ya no está pendiente. Actualiza la página.');
    }
    if (!classSnapshot.exists() || classSnapshot.data()['activa'] !== true) {
      throw new Error('La clase seleccionada ya no está activa. Actualiza la página.');
    }
    const requestData = snapshot.data();
    const classData = classSnapshot.data();
    if (!tariffSnapshot.exists() || tariffSnapshot.data()['activa'] !== true) {
      throw new Error('La tarifa seleccionada ya no está activa. Actualiza la página.');
    }
    const tariffData = tariffSnapshot.data();
    const enrollmentData = requestData['solicitud'] ?? {};
    const weeklyFrequency = Number(String(enrollmentData['frecuencia'] ?? '').match(/\d+/)?.[0] ?? 0);
    if (classData['sedeNombre'] !== requestData['solicitud']?.['sede']
      || classData['nivelNombre'] !== requestData['solicitud']?.['nivel']) {
      throw new Error('La sede o el nivel de la clase no coincide con la solicitud.');
    }
    if (Number(tariffData['frecuenciaSemanal']) !== weeklyFrequency
      || tariffData['sedeNombre'] !== enrollmentData['sede']
      || tariffData['nivelNombre'] !== enrollmentData['nivel']) {
      throw new Error('La tarifa no coincide con la sede, nivel o frecuencia de la solicitud.');
    }
    const classDays = Array.isArray(classData['diasSemana']) ? classData['diasSemana'] : [];
    if (classDays.length !== weeklyFrequency) {
      throw new Error('La cantidad de días de la clase debe coincidir con la frecuencia semanal solicitada.');
    }
    const startDate = String(enrollmentData['fechaInicio'] ?? '');
    if (String(tariffData['vigenteDesde'] ?? '') > startDate) {
      throw new Error('La tarifa aún no estaba vigente para la fecha de inicio.');
    }
    const total = Number(tariffData['monto'] ?? 0);
    const initialPayment = Number(enrollmentData['pagoInicial'] ?? 0);
    if (total <= 0 || initialPayment < total * 0.5 || initialPayment > total) {
      throw new Error('El pago inicial debe ser al menos el 50% y no superar la tarifa total.');
    }
    const paymentMethod = String(enrollmentData['medioPago'] ?? '').normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').toUpperCase();
    if (!['YAPE', 'EFECTIVO', 'TRANSFERENCIA', 'DEPOSITO'].includes(paymentMethod)) {
      throw new Error('Selecciona un medio de pago válido.');
    }
    const durationDays = Number(tariffData['duracionDias'] ?? 30);
    const expiryDate = new Date(`${startDate}T00:00:00`);
    expiryDate.setDate(expiryDate.getDate() + durationDays);
    const studentName = `${enrollment.alumno?.nombres ?? ''} ${enrollment.alumno?.apellidos ?? ''}`.trim();
    if (!studentName) throw new Error('La solicitud no contiene el nombre del alumno.');
    const studentRef = firestoreSdk.doc(db, 'alumnos', enrollment.id);
    const guardianRef = firestoreSdk.doc(db, 'apoderados', enrollment.id);
    const enrollmentRecordRef = firestoreSdk.doc(db, 'matriculas', enrollment.id);
    const paymentRef = firestoreSdk.doc(db, 'pagos', `${enrollment.id}_inicial`);
    const batch = firestoreSdk.writeBatch(db);
    batch.update(enrollmentRef, {
      estado: 'APROBADA',
      claseId: classId,
      alumnoId: studentRef.id,
      apoderadoId: guardianRef.id,
      matriculaId: enrollmentRecordRef.id,
      tarifaId: tariffRef.id,
    });
    batch.set(studentRef, {
      dni: enrollment.alumno?.dni ?? '',
      nombres: enrollment.alumno?.nombres ?? '',
      apellidos: enrollment.alumno?.apellidos ?? '',
      fechaNacimiento: enrollment.alumno?.fechaNacimiento ?? '',
      telefono: enrollment.alumno?.telefono ?? '',
      direccion: enrollment.alumno?.direccion ?? '',
      activo: true,
      apoderadoIds: [guardianRef.id],
      creadoEn: firestoreSdk.serverTimestamp(),
      inscripcionId: enrollment.id,
    });
    batch.set(guardianRef, {
      nombres: requestData['apoderado']?.['nombreCompleto'] ?? '',
      apellidos: '',
      telefono: requestData['apoderado']?.['telefono'] ?? '',
      parentesco: 'Apoderado',
      alumnoIds: [studentRef.id],
    });
    batch.set(enrollmentRecordRef, {
      alumnoId: studentRef.id,
      claseId: classId,
      tarifaId: tariffRef.id,
      fechaInicio: startDate,
      fechaVencimiento: expiryDate.toISOString().slice(0, 10),
      cantidadClases: Number(tariffData['cantidadClases'] ?? 0),
      clasesUsadas: 0,
      montoTotal: total,
      estado: 'ACTIVA',
    });
    batch.set(paymentRef, {
      matriculaId: enrollmentRecordRef.id,
      fechaPago: new Date().toISOString(),
      monto: initialPayment,
      medioPago: paymentMethod,
      saldoPendiente: total - initialPayment,
      fechaLimiteSaldo: expiryDate.toISOString().slice(0, 10),
      nroComprobante: enrollmentData['comprobante'] ?? '',
      estado: initialPayment === total ? 'PAGADO' : 'ADELANTO',
    });
    batch.set(firestoreSdk.doc(classRef, 'lista', studentRef.id), {
      alumnoId: studentRef.id,
      nombre: studentName,
      inscripcionId: enrollment.id,
      activo: true,
      agregadoEn: firestoreSdk.serverTimestamp(),
    });
    await batch.commit();
  }

  async getClassRoster(classId: string, date: string): Promise<ClassRosterEntry[]> {
    const { db, firestoreSdk } = await this.getFirestore();
    const [result, attendance] = await Promise.all([firestoreSdk.getDocs(firestoreSdk.query(
      firestoreSdk.collection(db, 'clases', classId, 'lista'),
      firestoreSdk.where('activo', '==', true),
    )), firestoreSdk.getDocs(firestoreSdk.query(
      firestoreSdk.collection(db, 'clases', classId, 'asistencias'),
      firestoreSdk.where('fecha', '==', date),
    ))]);
    const statusByStudent = new Map(attendance.docs.map((item) => [item.data()['alumnoId'], item.data()['estado']]));
    return result.docs.map((item) => {
      const status = statusByStudent.get(item.id);
      return {
        id: item.id,
        nombre: String(item.data()['nombre'] ?? 'Alumno'),
        estado: status === 'AUSENTE' || status === 'TARDANZA' ? status : 'PRESENTE',
      };
    });
  }

  async saveClassAttendance(classId: string, roster: ClassRosterEntry[], date: string, uid: string): Promise<void> {
    const { db, firestoreSdk } = await this.getFirestore();
    const batch = firestoreSdk.writeBatch(db);
    for (const student of roster) {
      const attendanceRef = firestoreSdk.doc(db, 'clases', classId, 'asistencias', `${date}_${student.id}`);
      batch.set(attendanceRef, {
        alumnoId: student.id,
        fecha: date,
        estado: student.estado,
        registradoPor: uid,
        registradoEn: firestoreSdk.serverTimestamp(),
      });
    }
    await batch.commit();
  }

  async getActiveStudents(): Promise<AlumnoDoc[]> {
    const { db, firestoreSdk } = await this.getFirestore();
    const studentsQuery = firestoreSdk.query(
      firestoreSdk.collection(db, 'alumnos'),
      firestoreSdk.where('activo', '==', true),
    );
    const snapshot = await firestoreSdk.getDocs(studentsQuery);
    return snapshot.docs.map((student) => student.data() as AlumnoDoc);
  }

  async addStudent(student: Omit<AlumnoDoc, 'activo' | 'creadoEn'>): Promise<string> {
    const { db, firestoreSdk } = await this.getFirestore();
    const result = await firestoreSdk.addDoc(firestoreSdk.collection(db, 'alumnos'), {
      ...student,
      activo: true,
      creadoEn: new Date().toISOString(),
    });
    return result.id;
  }

  private async getFirestore(): Promise<{ db: Firestore; firestoreSdk: typeof import('firebase/firestore') }> {
    if (!firebaseIsConfigured) {
      throw new Error('Firebase aún no está configurado. Completa src/environments/environment.ts.');
    }
    this.firebasePromise ??= this.initializeFirestore();
    return this.firebasePromise;
  }

  private async initializeFirestore(): Promise<{
    db: Firestore;
    firestoreSdk: typeof import('firebase/firestore');
  }> {
    const [appSdk, firestoreSdk] = await Promise.all([
      import('firebase/app'),
      import('firebase/firestore'),
    ]);
    const app: FirebaseApp = appSdk.getApps().length
      ? appSdk.getApp()
      : appSdk.initializeApp(firebaseConfig as FirebaseOptions);
    return { db: firestoreSdk.getFirestore(app), firestoreSdk };
  }

  private async initializeAuth(): Promise<{ auth: Auth; authSdk: typeof import('firebase/auth') }> {
    const [appSdk, authSdk] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
    const app: FirebaseApp = appSdk.getApps().length
      ? appSdk.getApp()
      : appSdk.initializeApp(firebaseConfig as FirebaseOptions);
    return { auth: authSdk.getAuth(app), authSdk };
  }
}
