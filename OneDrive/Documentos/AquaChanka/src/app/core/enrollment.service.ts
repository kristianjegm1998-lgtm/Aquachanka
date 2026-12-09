import { inject, Injectable } from '@angular/core';
import { AcademyService, ClassView, DiscountView, TariffView } from './academy.service';
import { AuthService } from './auth.service';
import { ADELANTO_PORCENTAJE, DIAS_PARA_COMPLETAR_SALDO, MAYORIA_DE_EDAD } from './catalog';
import { FirebaseService } from './firebase.service';
import type { PaymentMethod } from './models';
import { addDays, ageFrom, isoDate, round2 } from './utils';

export interface EnrollmentForm {
  apoderado: { nombreCompleto: string; dni: string; celular: string; correo: string };
  alumno: { nombres: string; apellidos: string; dni: string; fechaNacimiento: string; direccion: string; telefono: string };
  consentimiento: boolean;
}

/** Solo los menores de edad (o sin fecha de nacimiento) se matriculan con apoderado. */
export function needsGuardian(fechaNacimiento: string): boolean {
  const age = ageFrom(fechaNacimiento);
  return age === null || age < MAYORIA_DE_EDAD;
}

export interface ExistingStudent {
  alumnoId: string;
  apoderadoId: string;
  form: EnrollmentForm;
  previousEnrollments: Array<{ id: string; claseId: string }>;
}

export interface Quote {
  tariff: TariffView;
  discount?: DiscountView;
  base: number;
  discountAmount: number;
  total: number;
  advance: number;
}

export interface ConfirmInput {
  form: EnrollmentForm;
  existing: ExistingStudent | null;
  clase: ClassView;
  fechaInicio: string;
  quote: Quote;
  medioPago: PaymentMethod;
  pagoCompleto: boolean;
  comprobante: string;
  solicitudId?: string;
}

export interface ConfirmResult {
  matriculaId: string;
  codigo: string;
  alumnoNombre: string;
  /** Celular del apoderado (menor de edad) o del propio alumno (mayor de edad). */
  contactoCelular: string;
  clase: ClassView;
  fechaInicio: string;
  fechaVencimiento: string;
  cantidadClases: number;
  total: number;
  pagado: number;
  saldo: number;
  fechaLimiteSaldo: string;
}

export interface PendingRequest { id: string; nombre: string; dni: string; sede: string; nivel: string; fechaInicio: string }

const str = (value: unknown) => (value === undefined || value === null ? '' : String(value));

/** Matrícula mensual: registro, cálculo de tarifa, pago y asignación con cupo (RF01–RF07). */
@Injectable({ providedIn: 'root' })
export class EnrollmentService {
  private readonly firebase = inject(FirebaseService);
  private readonly auth = inject(AuthService);
  private readonly academy = inject(AcademyService);

  /** Si el alumno ya estuvo matriculado, recupera sus datos con el DNI (evita el registro repetido). */
  async findByDni(dni: string): Promise<ExistingStudent | null> {
    const { db, fs } = await this.firebase.firestore();
    const students = await fs.getDocs(fs.query(fs.collection(db, 'alumnos'), fs.where('dni', '==', dni), fs.limit(1)));
    const studentDoc = students.docs[0];
    if (!studentDoc) return null;
    const student = studentDoc.data();
    const guardianId = (Array.isArray(student['apoderadoIds']) ? student['apoderadoIds'][0] : '') as string;
    const [guardianSnap, enrollments] = await Promise.all([
      guardianId ? fs.getDoc(fs.doc(db, 'apoderados', guardianId)) : Promise.resolve(null),
      fs.getDocs(fs.query(fs.collection(db, 'matriculas'), fs.where('alumnoId', '==', studentDoc.id))),
    ]);
    const guardian = guardianSnap?.exists() ? guardianSnap.data() : {};
    return {
      alumnoId: studentDoc.id,
      apoderadoId: guardianSnap?.exists() ? guardianId : '',
      previousEnrollments: enrollments.docs.filter((item) => item.data()['estado'] === 'ACTIVA').map((item) => ({ id: item.id, claseId: str(item.data()['claseId']) })),
      form: {
        apoderado: {
          nombreCompleto: `${str(guardian['nombres'])} ${str(guardian['apellidos'])}`.trim(),
          dni: str(guardian['dni']),
          celular: str(guardian['telefono']),
          correo: str(guardian['correo']),
        },
        alumno: {
          nombres: str(student['nombres']), apellidos: str(student['apellidos']), dni: str(student['dni']),
          fechaNacimiento: str(student['fechaNacimiento']), direccion: str(student['direccion']), telefono: str(student['telefono']),
        },
        consentimiento: student['consentimientoDatos'] === true,
      },
    };
  }

  /** Solicitudes guardadas con la versión anterior (pendientes de completar). */
  async pendingRequests(): Promise<PendingRequest[]> {
    const { db, fs } = await this.firebase.firestore();
    const result = await fs.getDocs(fs.query(fs.collection(db, 'inscripciones'), fs.where('estado', '==', 'PENDIENTE_VALIDACION')));
    return result.docs.map((item) => {
      const data = item.data();
      return {
        id: item.id,
        nombre: `${str(data['alumno']?.['nombres'])} ${str(data['alumno']?.['apellidos'])}`.trim(),
        dni: str(data['alumno']?.['dni']),
        sede: str(data['solicitud']?.['sede']),
        nivel: str(data['solicitud']?.['nivel']),
        fechaInicio: str(data['solicitud']?.['fechaInicio']),
      };
    });
  }

  async loadRequest(id: string): Promise<{ form: EnrollmentForm; fechaInicio: string } | null> {
    const { db, fs } = await this.firebase.firestore();
    const snap = await fs.getDoc(fs.doc(db, 'inscripciones', id));
    if (!snap.exists() || snap.data()['estado'] !== 'PENDIENTE_VALIDACION') return null;
    const data = snap.data();
    return {
      fechaInicio: str(data['solicitud']?.['fechaInicio']),
      form: {
        apoderado: { nombreCompleto: str(data['apoderado']?.['nombreCompleto']), dni: '', celular: str(data['apoderado']?.['telefono']), correo: '' },
        alumno: {
          nombres: str(data['alumno']?.['nombres']), apellidos: str(data['alumno']?.['apellidos']), dni: str(data['alumno']?.['dni']),
          fechaNacimiento: str(data['alumno']?.['fechaNacimiento']), direccion: str(data['alumno']?.['direccion']), telefono: str(data['alumno']?.['telefono']),
        },
        consentimiento: false,
      },
    };
  }

  /** Mensualidad según sede y frecuencia (tarifa registrada u oficial), con el descuento autorizado (RF03, RF04). */
  quote(tariffs: TariffView[], clase: ClassView, fechaInicio: string, discount?: DiscountView): Quote | null {
    const tariff = this.academy.tariffFor(tariffs, clase.sedeNombre, clase.nivelNombre, clase.diasSemana.length, fechaInicio);
    if (!tariff) return null;
    const base = round2(tariff.monto);
    const discountAmount = discount ? round2(base * discount.porcentaje / 100) : 0;
    const total = round2(base - discountAmount);
    return { tariff, discount, base, discountAmount, total, advance: round2(total * ADELANTO_PORCENTAJE / 100) };
  }

  validDiscounts(discounts: DiscountView[], fechaInicio: string): DiscountView[] {
    return discounts.filter((item) => item.vigenteDesde <= fechaInicio && (!item.vigenteHasta || item.vigenteHasta >= fechaInicio));
  }

  /**
   * Registra la matrícula en una sola transacción: verifica cupo, guarda alumno,
   * apoderado, matrícula, pago, lista de la clase e historial.
   */
  async confirm(input: ConfirmInput): Promise<ConfirmResult> {
    const uid = this.auth.user()?.uid;
    if (!uid) throw new Error('Tu sesión expiró. Vuelve a iniciar sesión.');
    if (!input.form.consentimiento) throw new Error('Falta la autorización del tratamiento de datos personales.');
    const handle = await this.firebase.firestore();
    const { db, fs } = handle;
    const { clase, quote } = input;
    const pagado = input.pagoCompleto ? quote.total : quote.advance;
    if (pagado <= 0) throw new Error('El monto a pagar debe ser mayor a cero.');
    const saldo = round2(quote.total - pagado);
    const fechaVencimiento = addDays(input.fechaInicio, quote.tariff.duracionDias || 30);
    const fechaLimiteSaldo = addDays(isoDate(), DIAS_PARA_COMPLETAR_SALDO);
    const studentRef = input.existing ? fs.doc(db, 'alumnos', input.existing.alumnoId) : fs.doc(fs.collection(db, 'alumnos'));
    const guardianRef = input.existing?.apoderadoId ? fs.doc(db, 'apoderados', input.existing.apoderadoId) : fs.doc(fs.collection(db, 'apoderados'));
    const enrollmentRef = fs.doc(fs.collection(db, 'matriculas'));
    const codigo = `MAT-${input.fechaInicio.slice(0, 4)}-${enrollmentRef.id.slice(0, 5).toUpperCase()}`;
    const classRef = fs.doc(db, 'clases', clase.id);
    const previous = input.existing?.previousEnrollments ?? [];
    const alreadyInClass = previous.some((item) => item.claseId === clase.id);
    const studentName = `${input.form.alumno.nombres.trim()} ${input.form.alumno.apellidos.trim()}`.trim();
    const withGuardian = needsGuardian(input.form.alumno.fechaNacimiento);
    if (!withGuardian && !input.form.alumno.telefono.trim()) throw new Error('Registra el celular del alumno: es mayor de edad y no tiene apoderado.');

    await fs.runTransaction(db, async (tx) => {
      const classSnap = await tx.get(classRef);
      const tariffSnap = quote.tariff.oficial ? null : await tx.get(fs.doc(db, 'tarifas', quote.tariff.id));
      const discountSnap = quote.discount ? await tx.get(fs.doc(db, 'descuentos', quote.discount.id)) : null;
      const oldClassSnaps = await Promise.all(previous.filter((item) => item.claseId && item.claseId !== clase.id)
        .map((item) => tx.get(fs.doc(db, 'clases', item.claseId))));
      if (!classSnap.exists() || classSnap.data()['activa'] !== true) throw new Error('La clase elegida ya no está activa.');
      if (tariffSnap && (!tariffSnap.exists() || tariffSnap.data()['activa'] !== true)) throw new Error('La tarifa ya no está vigente. Actualiza la página.');
      if (discountSnap && (!discountSnap.exists() || discountSnap.data()['activo'] !== true)) throw new Error('El descuento elegido ya no está vigente.');
      const inscritos = Math.max(Number(classSnap.data()['inscritos'] ?? 0), clase.inscritos);
      if (!alreadyInClass && clase.cupoMaximo !== null && inscritos >= clase.cupoMaximo) {
        throw new Error('La clase ya no tiene cupo disponible. Elige otro horario.');
      }

      // Renovación: cierra la matrícula anterior y libera el cupo si cambia de clase.
      for (const item of previous) tx.update(fs.doc(db, 'matriculas', item.id), { estado: 'VENCIDA', renovadaPor: enrollmentRef.id });
      for (const oldSnap of oldClassSnaps) {
        if (!oldSnap.exists()) continue;
        tx.update(fs.doc(db, 'clases', oldSnap.id, 'lista', studentRef.id), { activo: false, motivoSalida: 'RENOVACION_EN_OTRA_CLASE' });
        tx.update(oldSnap.ref, { inscritos: Math.max(0, Number(oldSnap.data()['inscritos'] ?? 1) - 1) });
      }

      const alumno = input.form.alumno;
      const apoderado = input.form.apoderado;
      tx.set(studentRef, {
        dni: alumno.dni.trim(), nombres: alumno.nombres.trim(), apellidos: alumno.apellidos.trim(), fechaNacimiento: alumno.fechaNacimiento,
        direccion: alumno.direccion.trim(), telefono: alumno.telefono.trim(), activo: true,
        ...(withGuardian ? { apoderadoIds: fs.arrayUnion(guardianRef.id) } : input.existing ? {} : { apoderadoIds: [] }),
        consentimientoDatos: true, consentimientoFecha: new Date().toISOString(),
        ...(input.existing ? {} : { creadoEn: fs.serverTimestamp() }),
      }, { merge: true });
      if (withGuardian) {
        tx.set(guardianRef, {
          nombres: apoderado.nombreCompleto.trim(), apellidos: '', dni: apoderado.dni.trim(), telefono: apoderado.celular.trim(),
          correo: apoderado.correo.trim(), parentesco: 'Apoderado', alumnoIds: fs.arrayUnion(studentRef.id),
        }, { merge: true });
      }
      tx.set(enrollmentRef, {
        codigo, alumnoId: studentRef.id, apoderadoId: withGuardian ? guardianRef.id : '', claseId: clase.id, tarifaId: quote.tariff.id || `OFICIAL_${clase.sedeNombre}_${clase.diasSemana.length}`,
        sedeNombre: clase.sedeNombre, nivelNombre: clase.nivelNombre, frecuenciaSemanal: clase.diasSemana.length,
        descuentoId: quote.discount?.id ?? '', descuentoPorcentaje: quote.discount?.porcentaje ?? 0,
        montoBase: quote.base, montoDescuento: quote.discountAmount, montoTotal: quote.total,
        fechaInicio: input.fechaInicio, fechaVencimiento, cantidadClases: quote.tariff.cantidadClases, clasesUsadas: 0,
        estado: 'ACTIVA', registradoPor: uid, creadoEn: fs.serverTimestamp(),
      });
      tx.set(fs.doc(db, 'pagos', `${enrollmentRef.id}_inicial`), {
        matriculaId: enrollmentRef.id, fechaPago: new Date().toISOString(), monto: pagado, medioPago: input.medioPago,
        saldoPendiente: saldo, fechaLimiteSaldo: saldo > 0 ? fechaLimiteSaldo : '', nroComprobante: input.comprobante.trim(),
        estado: saldo === 0 ? 'PAGADO' : 'ADELANTO', registradoPor: uid,
      });
      tx.set(fs.doc(classRef, 'lista', studentRef.id), {
        alumnoId: studentRef.id, nombre: studentName, matriculaId: enrollmentRef.id, nivelNombre: clase.nivelNombre,
        fechaInicio: input.fechaInicio, fechaVencimiento, cantidadClases: quote.tariff.cantidadClases,
        esNuevo: !input.existing, activo: true, agregadoEn: fs.serverTimestamp(),
      });
      if (!alreadyInClass) tx.update(classRef, { inscritos: inscritos + 1 });
      if (input.solicitudId) {
        tx.update(fs.doc(db, 'inscripciones', input.solicitudId), { estado: 'APROBADA', alumnoId: studentRef.id, matriculaId: enrollmentRef.id, claseId: clase.id });
      }
      this.academy.log(handle, tx, {
        entidad: 'matricula', entidadId: enrollmentRef.id, alumnoId: studentRef.id, campo: 'estado', valorNuevo: 'ACTIVA',
        descripcion: `${input.existing ? 'renovó' : 'registró'} la matrícula ${codigo} en ${clase.label} (${clase.sedeNombre}); pago ${saldo === 0 ? 'completo' : 'adelanto'} S/ ${pagado.toFixed(2)}`,
      });
    });
    void this.academy.load(true);
    return {
      matriculaId: enrollmentRef.id, codigo, alumnoNombre: studentName, contactoCelular: withGuardian ? input.form.apoderado.celular : input.form.alumno.telefono, clase,
      fechaInicio: input.fechaInicio, fechaVencimiento, cantidadClases: quote.tariff.cantidadClases,
      total: quote.total, pagado, saldo, fechaLimiteSaldo,
    };
  }
}
