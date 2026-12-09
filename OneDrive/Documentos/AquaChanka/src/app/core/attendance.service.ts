import { inject, Injectable } from '@angular/core';
import { AcademyService, ClassView } from './academy.service';
import { countConsecutiveAbsences } from './attendance-rules';
import { AuthService } from './auth.service';
import { FirebaseService } from './firebase.service';
import type { AttendanceStatus } from './models';

export interface CoachClass extends ClassView { registrada: boolean }

export type RosterTag = 'NUEVO' | 'ULTIMA' | 'VENCIDA' | '';

export interface RosterRow {
  alumnoId: string;
  nombre: string;
  /** Estado guardado previamente (para registrar correcciones). */
  anterior: AttendanceStatus | null;
  estado: AttendanceStatus | null;
  detalle: string;
  tag: RosterTag;
}

export interface SaveResult {
  presentes: number;
  tardanzas: number;
  ausentes: number;
  alertas: Array<{ nombre: string; faltas: number }>;
}

const str = (value: unknown) => (value === undefined || value === null ? '' : String(value));

/** Control de asistencia por clase (RF08, RF10, RNF01, RNF04). */
@Injectable({ providedIn: 'root' })
export class AttendanceService {
  private readonly firebase = inject(FirebaseService);
  private readonly auth = inject(AuthService);
  private readonly academy = inject(AcademyService);

  /** Clases activas: el entrenador solo ve las suyas; administración y encargada ven todas. */
  async classes(date: string): Promise<CoachClass[]> {
    const { db, fs } = await this.firebase.firestore();
    const uid = this.auth.user()?.uid ?? '';
    const constraints = [fs.where('activa', '==', true)];
    if (this.auth.role() === 'ENTRENADOR') constraints.push(fs.where('entrenadorId', '==', uid));
    const result = await fs.getDocs(fs.query(fs.collection(db, 'clases'), ...constraints));
    const isTrainer = this.auth.role() === 'ENTRENADOR';
    return Promise.all(result.docs.map(async (item) => {
      const [roster, today] = await Promise.all([
        fs.getCountFromServer(fs.query(fs.collection(db, 'clases', item.id, 'lista'), fs.where('activo', '==', true))),
        fs.getCountFromServer(fs.query(fs.collection(db, 'clases', item.id, 'asistencias'), fs.where('fecha', '==', date))),
      ]);
      const view = this.academy.toClassView(item.id, item.data(), roster.data().count);
      if (isTrainer && !item.data()['entrenadorNombre']) view.entrenadorNombre = this.auth.displayName();
      return { ...view, registrada: today.data().count > 0 };
    }));
  }

  /** Lista precargada de la clase con el estado de cada alumno en la fecha. */
  async roster(clase: ClassView, date: string): Promise<RosterRow[]> {
    const { db, fs } = await this.firebase.firestore();
    const [list, attendance] = await Promise.all([
      fs.getDocs(fs.query(fs.collection(db, 'clases', clase.id, 'lista'), fs.where('activo', '==', true))),
      fs.getDocs(fs.collection(db, 'clases', clase.id, 'asistencias')),
    ]);
    const records = attendance.docs.map((item) => item.data());
    return list.docs.map((item) => {
      const data = item.data();
      const alumnoId = str(data['alumnoId'] || item.id);
      const mine = records.filter((record) => record['alumnoId'] === alumnoId);
      const current = mine.find((record) => record['fecha'] === date)?.['estado'] as AttendanceStatus | undefined;
      const fechaInicio = str(data['fechaInicio']);
      const vence = str(data['fechaVencimiento']);
      const total = Number(data['cantidadClases'] ?? 0);
      const usadas = mine.filter((record) => record['estado'] !== 'AUSENTE' && str(record['fecha']) < date
        && (!fechaInicio || str(record['fecha']) >= fechaInicio)).length;
      let tag: RosterTag = '';
      if (total && (usadas >= total || (vence && vence < date))) tag = 'VENCIDA';
      else if (total && (usadas === total - 1 || vence === date)) tag = 'ULTIMA';
      else if (data['esNuevo'] === true && usadas === 0) tag = 'NUEVO';
      const nivel = str(data['nivelNombre']) || clase.nivelNombre;
      return {
        alumnoId,
        nombre: str(data['nombre']) || 'Alumno',
        anterior: current ?? null,
        estado: current ?? null,
        detalle: total ? `${nivel} · ${Math.min(usadas, total)} de ${total} clases` : nivel,
        tag,
      };
    }).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  /** Guarda la asistencia, registra correcciones y detecta 3 faltas consecutivas. */
  async save(clase: ClassView, rows: RosterRow[], date: string): Promise<SaveResult> {
    const uid = this.auth.user()?.uid;
    if (!uid) throw new Error('Tu sesión expiró. Vuelve a iniciar sesión.');
    if (rows.some((row) => !row.estado)) throw new Error('Marca a todos los alumnos antes de guardar.');
    const handle = await this.firebase.firestore();
    const { db, fs } = handle;
    const batch = fs.writeBatch(db);
    const labels: Record<AttendanceStatus, string> = { PRESENTE: 'Presente', TARDANZA: 'Tardanza', AUSENTE: 'Ausente' };
    for (const row of rows) {
      const id = `${date}_${row.alumnoId}`;
      batch.set(fs.doc(db, 'clases', clase.id, 'asistencias', id), {
        alumnoId: row.alumnoId, claseId: clase.id, fecha: date, estado: row.estado, esRecuperacion: false,
        registradoPor: uid, registradoEn: fs.serverTimestamp(),
      });
      if (row.anterior && row.anterior !== row.estado) {
        this.academy.log(handle, batch, {
          entidad: 'asistencia', entidadId: id, alumnoId: row.alumnoId, campo: 'estado', valorAnterior: row.anterior, valorNuevo: row.estado,
          descripcion: `corrigió la asistencia del ${date.split('-').reverse().join('/')} (${clase.label}): ${labels[row.anterior]} → ${labels[row.estado!]}`,
        });
      }
    }
    await batch.commit();
    for (const row of rows) row.anterior = row.estado;

    const attendance = await fs.getDocs(fs.collection(db, 'clases', clase.id, 'asistencias'));
    const records = attendance.docs.map((item) => item.data());
    const alertas = rows.filter((row) => row.estado === 'AUSENTE').map((row) => ({
      nombre: row.nombre,
      faltas: countConsecutiveAbsences(records.filter((record) => record['alumnoId'] === row.alumnoId)
        .map((record) => ({ fecha: str(record['fecha']), estado: record['estado'] as AttendanceStatus }))),
    })).filter((item) => item.faltas >= 3);
    if (this.academy.snapshot()) void this.academy.load(true);
    return {
      presentes: rows.filter((row) => row.estado === 'PRESENTE').length,
      tardanzas: rows.filter((row) => row.estado === 'TARDANZA').length,
      ausentes: rows.filter((row) => row.estado === 'AUSENTE').length,
      alertas,
    };
  }
}
