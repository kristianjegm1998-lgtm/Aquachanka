import { Component, inject, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { countConsecutiveAbsences, hasMissedOneMonth, requiresGuardianFollowUp } from '../core/attendance-rules';
import type { AttendanceForStreak } from '../core/attendance-rules';
import { FirebaseService } from '../core/firebase.service';
import type { ClassOption, EnrollmentRecord, StudentMonitoringRecord, TariffOption, TrainerOption } from '../core/firebase.service';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../core/auth.service';

type FollowUp = StudentMonitoringRecord;

@Component({
  standalone: true,
  selector: 'app-admin-page',
  imports: [RouterLink, FormsModule],
  templateUrl: './admin.page.html',
  styleUrl: './admin.page.css',
})
export class AdminPage implements OnInit {
  private readonly firebase = inject(FirebaseService);
  private readonly auth = inject(AuthService);
  protected enrollments: EnrollmentRecord[] = [];
  protected students: StudentMonitoringRecord[] = [];
  protected activeStudentCount = 0;
  protected attendancePercent = 0;
  protected attendanceRecords = 0;
  protected enrollmentLoading = true;
  protected enrollmentError = '';
  protected classOptions: ClassOption[] = [];
  protected tariffs: TariffOption[] = [];
  protected trainers: TrainerOption[] = [];
  protected classSaving = false;
  protected classMessage = '';
  protected classForm = {
    sedeNombre: '',
    nivelNombre: '',
    diasSemana: [] as string[],
    horaInicio: '',
    horaFin: '',
    entrenadorId: '',
  };
  protected tariffSaving = false;
  protected tariffMessage = '';
  protected tariffForm = {
    sedeNombre: '',
    nivelNombre: '',
    frecuenciaSemanal: 2,
    cantidadClases: 8,
    monto: 0,
    duracionDias: 30,
    vigenteDesde: this.localDate(),
  };
  protected approvalMessage = '';
  protected approvingId = '';
  protected contactingId = '';

  ngOnInit(): void {
    void this.loadEnrollments();
  }

  private async loadEnrollments(): Promise<void> {
    try {
      const [enrollments, classes, trainers, dashboard, tariffs] = await Promise.all([
        this.firebase.getRecentEnrollments(),
        this.firebase.getActiveClasses(),
        this.firebase.getActiveTrainers(),
        this.firebase.getAdminDashboard(),
        this.firebase.getActiveTariffs(),
      ]);
      this.enrollments = enrollments;
      this.classOptions = classes;
      this.trainers = trainers;
      this.tariffs = tariffs;
      this.students = dashboard.students;
      this.followUps = dashboard.students;
      this.activeStudentCount = dashboard.alumnosActivos;
      this.attendancePercent = dashboard.porcentajeAsistencia;
      this.attendanceRecords = dashboard.registrosAsistencia;
    } catch (error) {
      console.error('No se pudieron leer las inscripciones.', error);
      this.enrollmentError = 'No se pudieron cargar las solicitudes de inscripción.';
    } finally {
      this.enrollmentLoading = false;
    }
  }

  protected async createTariff(): Promise<void> {
    if (this.tariffForm.cantidadClases < this.tariffForm.frecuenciaSemanal
      || this.tariffForm.monto <= 0 || this.tariffForm.duracionDias <= 0) {
      this.tariffMessage = 'Ingresa un precio y una cantidad de clases válidos.';
      return;
    }
    this.tariffSaving = true;
    this.tariffMessage = '';
    try {
      await this.firebase.createTariff(this.tariffForm);
      this.tariffs = await this.firebase.getActiveTariffs();
      this.tariffMessage = 'Tarifa guardada. Se usará según sede, nivel, frecuencia y vigencia.';
    } catch (error) {
      console.error('No se pudo crear la tarifa.', error);
      this.tariffMessage = 'No se pudo guardar la tarifa. Verifica tu acceso de administrador.';
    } finally {
      this.tariffSaving = false;
    }
  }

  protected async createClass(): Promise<void> {
    if (this.classForm.horaFin <= this.classForm.horaInicio) {
      this.classMessage = 'La hora de fin debe ser posterior a la hora de inicio.';
      return;
    }
    this.classSaving = true;
    this.classMessage = '';
    try {
      await this.firebase.createClass(this.classForm);
      this.classMessage = 'Clase creada. Ya puedes asignar solicitudes a esta clase.';
      this.classForm = { sedeNombre: '', nivelNombre: '', diasSemana: [], horaInicio: '', horaFin: '', entrenadorId: '' };
      this.classOptions = await this.firebase.getActiveClasses();
    } catch (error) {
      console.error('No se pudo crear la clase.', error);
      this.classMessage = 'No se pudo crear la clase. Revisa que tu perfil sea administrador.';
    } finally {
      this.classSaving = false;
    }
  }

  protected classesFor(item: EnrollmentRecord): ClassOption[] {
    const sede = item.solicitud?.sede?.trim().toLocaleLowerCase();
    const nivel = item.solicitud?.nivel?.trim().toLocaleLowerCase();
    const frequency = this.requestedFrequency(item);
    return this.classOptions.filter((classItem) =>
      (!sede || classItem.sedeNombre.toLocaleLowerCase() === sede)
      && (!nivel || classItem.nivelNombre.toLocaleLowerCase() === nivel),
    ).filter((classItem) => !frequency || classItem.diasSemana.length === frequency);
  }

  protected tariffsFor(item: EnrollmentRecord): TariffOption[] {
    const sede = item.solicitud?.sede?.trim().toLocaleLowerCase();
    const nivel = item.solicitud?.nivel?.trim().toLocaleLowerCase();
    const frequency = this.requestedFrequency(item);
    const start = item.solicitud?.fechaInicio ?? '';
    return this.tariffs.filter((tariff) =>
      tariff.sedeNombre.toLocaleLowerCase() === sede
      && tariff.nivelNombre.toLocaleLowerCase() === nivel
      && tariff.frecuenciaSemanal === frequency
      && tariff.vigenteDesde <= start,
    ).sort((a, b) => b.vigenteDesde.localeCompare(a.vigenteDesde));
  }

  protected tariffLabel(tariff: TariffOption): string {
    return `S/ ${tariff.monto.toFixed(2)} · ${tariff.cantidadClases} clases / ${tariff.duracionDias} días`;
  }

  protected minimumPayment(tariff: TariffOption): string {
    return (tariff.monto / 2).toFixed(2);
  }

  private requestedFrequency(item: EnrollmentRecord): number {
    return Number(item.solicitud?.frecuencia?.match(/\d+/)?.[0] ?? 0);
  }

  private localDate(): string {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  }

  protected classLabel(item: ClassOption): string {
    const schedule = [item.diasSemana.join('/'), [item.horaInicio, item.horaFin].filter(Boolean).join('–')]
      .filter(Boolean).join(' · ');
    return `${item.nivelNombre} · ${item.sedeNombre}${schedule ? ` · ${schedule}` : ''}`;
  }

  protected async approveEnrollment(item: EnrollmentRecord): Promise<void> {
    const classId = item.claseSeleccionada;
    const tariffId = item.tarifaSeleccionada;
    if (!classId || !this.classesFor(item).some((candidate) => candidate.id === classId)) {
      this.approvalMessage = 'Selecciona una clase activa que coincida con la sede, nivel y frecuencia.';
      return;
    }
    if (!tariffId || !this.tariffsFor(item).some((candidate) => candidate.id === tariffId)) {
      this.approvalMessage = 'Selecciona la tarifa vigente para esta inscripción.';
      return;
    }
    this.approvingId = item.id;
    this.approvalMessage = '';
    try {
      await this.firebase.approveEnrollment(item, classId, tariffId);
      item.estado = 'APROBADA';
      await this.loadEnrollments();
      this.approvalMessage = 'Solicitud aprobada y añadida a la lista oficial de la clase.';
    } catch (error) {
      console.error('No se pudo aprobar la solicitud.', error);
      this.approvalMessage = error instanceof Error ? error.message : 'No se pudo aprobar la solicitud.';
    } finally {
      this.approvingId = '';
    }
  }

  protected enrollmentDate(value: unknown): string {
    if (value && typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function') {
      return value.toDate().toLocaleDateString('es-PE');
    }
    return '—';
  }
  protected search = '';
  protected followUps: FollowUp[] = [];

  protected get contactedCount(): number {
    return this.followUps.filter((item) => this.needsFollowUp(item) && item.contactado).length;
  }

  protected get alertCount(): number {
    return this.followUps.filter((item) => this.needsFollowUp(item)).length;
  }

  protected get visibleFollowUps(): FollowUp[] {
    const term = this.search.trim().toLocaleLowerCase();
    return this.followUps.filter((item) => this.needsFollowUp(item) && `${item.nombre} ${item.apoderado}`.toLocaleLowerCase().includes(term));
  }

  protected countAbsences(item: FollowUp): number {
    return countConsecutiveAbsences(item.asistencias);
  }

  protected needsFollowUp(item: FollowUp): boolean {
    return requiresGuardianFollowUp(item.asistencias) || hasMissedOneMonth(item.ultimaAsistencia);
  }

  protected followUpReason(item: FollowUp): string {
    return requiresGuardianFollowUp(item.asistencias)
      ? `${this.countAbsences(item)} faltas seguidas`
      : 'Un mes sin asistir';
  }

  protected async markContacted(item: FollowUp): Promise<void> {
    const uid = this.auth.user()?.uid;
    if (!uid || !item.alertId || item.contactado) return;
    this.contactingId = item.alumnoId;
    try {
      await this.firebase.registerGuardianFollowUp(item, uid);
      item.contactado = true;
    } catch (error) {
      console.error('No se pudo guardar el seguimiento.', error);
      this.approvalMessage = 'No se pudo guardar la llamada en Firestore.';
    } finally {
      this.contactingId = '';
    }
  }
}
