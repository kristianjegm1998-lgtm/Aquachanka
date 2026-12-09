import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AcademyService, HistoryEntry, StudentChanges, StudentView } from '../core/academy.service';
import { AuthService } from '../core/auth.service';
import { MOTIVOS_BAJA, NIVELES, SEDES } from '../core/catalog';
import { PAYMENT_CHIPS } from '../core/notices';
import { avatarClass, dateDm, dateDmy, downloadCsv, errorMessage, initials, isoDate, money, normalize } from '../core/utils';
import { IconComponent } from '../ui/icon.component';

const PAGE_SIZE = 10;

@Component({
  selector: 'app-students-page',
  imports: [FormsModule, RouterLink, IconComponent],
  templateUrl: './students.page.html',
  styleUrl: './students.page.css',
})
export class StudentsPage implements OnInit {
  protected readonly academy = inject(AcademyService);
  protected readonly auth = inject(AuthService);
  protected readonly sedes = SEDES;
  protected readonly niveles = NIVELES;
  protected readonly motivos = MOTIVOS_BAJA;
  protected readonly chips = PAYMENT_CHIPS;
  protected readonly chipOptions = Object.entries(PAYMENT_CHIPS).filter(([key]) => key !== 'SIN_MATRICULA');
  protected readonly initials = initials;
  protected readonly avatarClass = avatarClass;
  protected readonly dateDm = dateDm;
  protected readonly dateDmy = dateDmy;
  protected readonly money = money;

  protected readonly search = signal('');
  protected readonly sede = signal('');
  protected readonly nivel = signal('');
  protected readonly pago = signal('');
  protected readonly page = signal(1);

  protected readonly filtered = computed(() => {
    const term = normalize(this.search());
    return (this.academy.snapshot()?.students ?? []).filter((item) =>
      (!term || normalize(`${item.nombre} ${item.dni} ${item.apoderadoNombre}`).includes(term))
      && (!this.sede() || item.sede === this.sede())
      && (!this.nivel() || item.nivel === this.nivel())
      && (!this.pago() || item.chip === this.pago()));
  });
  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.filtered().length / PAGE_SIZE)));
  protected readonly visible = computed(() => {
    const page = Math.min(this.page(), this.pages());
    return this.filtered().slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  });
  protected readonly range = computed(() => {
    const start = (Math.min(this.page(), this.pages()) - 1) * PAGE_SIZE;
    return { from: this.filtered().length ? start + 1 : 0, to: start + this.visible().length };
  });
  protected readonly pageList = computed(() => Array.from({ length: this.pages() }, (_, index) => index + 1));

  // Panel lateral (ver / editar) y modal de baja
  protected readonly drawer = signal<{ student: StudentView; mode: 'view' | 'edit' } | null>(null);
  protected readonly history = signal<HistoryEntry[] | null>(null);
  protected edit: StudentChanges = { nombres: '', apellidos: '', dni: '', telefono: '', apoderadoNombre: '', apoderadoTelefono: '', claseId: '' };
  protected editNivel = '';
  protected readonly withdrawing = signal<StudentView | null>(null);
  protected motivoId = '';
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly notice = signal('');

  ngOnInit(): void { void this.academy.load(); }

  protected classesForEdit(student: StudentView) {
    const days = student.clase?.diasSemana.length ?? 0;
    return (this.academy.snapshot()?.classes ?? []).filter((item) =>
      (!this.editNivel || item.nivelNombre === this.editNivel) && (!days || item.diasSemana.length === days));
  }

  protected spotsLabel(item: { id: string; cupoMaximo: number | null; inscritos: number }, student: StudentView): string {
    if (item.id === student.clase?.id) return 'actual';
    if (item.cupoMaximo === null) return 'sin límite';
    const free = item.cupoMaximo - item.inscritos;
    return free > 0 ? `quedan ${free}` : 'sin cupo';
  }

  protected openDrawer(student: StudentView, mode: 'view' | 'edit'): void {
    this.error.set('');
    this.notice.set('');
    this.edit = {
      nombres: student.nombres, apellidos: student.apellidos, dni: student.dni, telefono: student.telefono,
      apoderadoNombre: student.apoderadoId ? student.apoderadoNombre : '',
      apoderadoTelefono: student.apoderadoTelefono, claseId: student.clase?.id ?? '',
    };
    this.editNivel = student.nivel;
    this.drawer.set({ student, mode });
    this.history.set(null);
    this.academy.getHistory(student.alumnoId).then((items) => this.history.set(items)).catch(() => this.history.set([]));
  }

  protected onNivelChange(student: StudentView): void {
    const options = this.classesForEdit(student);
    if (!options.some((item) => item.id === this.edit.claseId)) this.edit.claseId = '';
  }

  protected async saveEdit(formRef: NgForm): Promise<void> {
    const current = this.drawer();
    if (!current) return;
    formRef.control.markAllAsTouched();
    if (formRef.invalid) { this.error.set('Revisa los campos marcados.'); return; }
    if (current.student.clase && !this.edit.claseId) { this.error.set('Elige el horario del nivel seleccionado.'); return; }
    this.saving.set(true);
    this.error.set('');
    try {
      await this.academy.updateStudent(current.student, this.edit);
      this.drawer.set(null);
      this.notice.set('Cambios guardados. Quedaron registrados en el historial.');
    } catch (error) {
      console.error(error);
      this.error.set(errorMessage(error, 'No se pudieron guardar los cambios.'));
    } finally {
      this.saving.set(false);
    }
  }

  protected openWithdraw(student: StudentView): void {
    this.motivoId = '';
    this.error.set('');
    this.withdrawing.set(student);
  }

  protected async confirmWithdraw(): Promise<void> {
    const student = this.withdrawing();
    const motivo = MOTIVOS_BAJA.find((item) => item.id === this.motivoId);
    if (!student || !motivo) { this.error.set('Selecciona el motivo.'); return; }
    this.saving.set(true);
    this.error.set('');
    try {
      await this.academy.withdrawStudent(student, motivo.nombre, motivo.estado);
      this.withdrawing.set(null);
      this.notice.set(`${student.nombre} fue ${motivo.estado === 'CONGELADA' ? 'congelado(a)' : 'dado(a) de baja'}. Su cupo quedó libre.`);
    } catch (error) {
      console.error(error);
      this.error.set(errorMessage(error, 'No se pudo completar la acción.'));
    } finally {
      this.saving.set(false);
    }
  }

  protected exportExcel(): void {
    downloadCsv(`matriculados-${isoDate()}.csv`,
      ['Alumno', 'DNI', 'Apoderado', 'Celular de contacto', 'Sede', 'Nivel', 'Horario', 'Clases usadas', 'Clases del paquete', 'Inicio', 'Vence', 'Total S/', 'Pagado S/', 'Saldo S/', 'Estado'],
      this.filtered().map((item) => [item.nombre, item.dni, item.apoderadoNombre, item.contactoTelefono, item.sede, item.nivel, item.horario,
        item.clasesUsadas, item.cantidadClases, dateDmy(item.fechaInicio), dateDmy(item.fechaVencimiento), item.montoTotal.toFixed(2), item.pagado.toFixed(2), item.saldo.toFixed(2), PAYMENT_CHIPS[item.chip].label]));
  }

  protected historyDate(value: string): string {
    const date = new Date(value);
    return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')} · ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }
}
