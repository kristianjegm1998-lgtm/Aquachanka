import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AcademyService, StudentView } from '../core/academy.service';
import { MEDIOS_PAGO, medioPagoNombre, SEDES } from '../core/catalog';
import type { PaymentMethod } from '../core/models';
import { debtWhatsapp, PAYMENT_CHIPS } from '../core/notices';
import { avatarClass, dateDmy, downloadCsv, errorMessage, initials, isoDate, money, monthLabel, normalize } from '../core/utils';
import { IconComponent } from '../ui/icon.component';

type Filter = '' | 'SALDO' | 'PAGADO';

@Component({
  selector: 'app-payments-page',
  imports: [FormsModule, IconComponent],
  templateUrl: './payments.page.html',
  styleUrl: './payments.page.css',
})
export class PaymentsPage implements OnInit {
  protected readonly academy = inject(AcademyService);
  protected readonly sedes = SEDES;
  protected readonly medios = MEDIOS_PAGO;
  protected readonly chips = PAYMENT_CHIPS;
  protected readonly money = money;
  protected readonly dateDmy = dateDmy;
  protected readonly initials = initials;
  protected readonly avatarClass = avatarClass;
  protected readonly medioNombre = medioPagoNombre;
  protected readonly whatsapp = debtWhatsapp;
  protected readonly monthLabel = monthLabel;

  protected readonly search = signal('');
  protected readonly sede = signal('');
  protected readonly filter = signal<Filter>('SALDO');
  protected readonly month = signal(isoDate().slice(0, 7));

  protected readonly rows = computed(() => {
    const term = normalize(this.search());
    return (this.academy.snapshot()?.students ?? []).filter((item) => item.matriculaId
      && (!term || normalize(`${item.nombre} ${item.dni} ${item.apoderadoNombre} ${item.codigo}`).includes(term))
      && (!this.sede() || item.sede === this.sede())
      && (this.filter() === '' || (this.filter() === 'SALDO' ? item.saldo > 0 : item.saldo === 0)))
      .sort((a, b) => b.saldo - a.saldo || a.nombre.localeCompare(b.nombre, 'es'));
  });

  protected readonly totals = computed(() => {
    const month = this.month();
    const students = (this.academy.snapshot()?.students ?? []).filter((item) => !this.sede() || item.sede === this.sede());
    const ids = new Set(students.map((item) => item.matriculaId));
    const income = (this.academy.snapshot()?.payments ?? []).filter((item) => ids.has(item.matriculaId) && item.fechaPago.startsWith(month));
    const debtors = students.filter((item) => item.saldo > 0);
    return {
      ingresos: income.reduce((sum, item) => sum + item.monto, 0),
      pagosMes: income.length,
      deudores: debtors.length,
      porCobrar: debtors.reduce((sum, item) => sum + item.saldo, 0),
      vencidas: debtors.filter((item) => item.chip === 'PENDIENTE').length,
      alDia: students.filter((item) => item.matriculaId && item.saldo === 0).length,
    };
  });

  protected readonly paying = signal<StudentView | null>(null);
  protected amount = 0;
  protected medio: PaymentMethod | '' = '';
  protected comprobante = '';
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly notice = signal('');

  ngOnInit(): void { void this.academy.load(); }

  protected open(student: StudentView): void {
    this.amount = student.saldo;
    this.medio = '';
    this.comprobante = '';
    this.error.set('');
    this.paying.set(student);
  }

  protected async save(): Promise<void> {
    const student = this.paying();
    if (!student || !this.medio) { this.error.set('Selecciona el medio de pago.'); return; }
    this.saving.set(true);
    this.error.set('');
    try {
      await this.academy.registerPayment(student, Number(this.amount), this.medio, this.comprobante);
      this.paying.set(null);
      this.notice.set(`Pago de ${money(Number(this.amount))} registrado para ${student.nombre}.`);
    } catch (error) {
      console.error(error);
      this.error.set(errorMessage(error, 'No se pudo registrar el pago.'));
    } finally {
      this.saving.set(false);
    }
  }

  protected async notified(student: StudentView): Promise<void> {
    try {
      await this.academy.registerWhatsappNotice({ student, destinatario: student.apoderadoTelefono, tipo: 'DEUDA' });
      this.notice.set(`Recordatorio registrado para el apoderado de ${student.nombre}.`);
    } catch (error) {
      this.notice.set(errorMessage(error, 'No se pudo registrar el aviso.'));
    }
  }

  protected notices(student: StudentView): number {
    return this.academy.snapshot()?.debtNotices[student.matriculaId] ?? 0;
  }

  protected exportExcel(): void {
    downloadCsv(`pagos-${isoDate()}.csv`,
      ['Alumno', 'Matrícula', 'Apoderado', 'Celular', 'Sede', 'Clase', 'Total S/', 'Pagado S/', 'Saldo S/', 'Fecha límite saldo', 'Estado', 'Pagos (fecha · medio · monto · comprobante)'],
      this.rows().map((item) => [item.nombre, item.codigo, item.apoderadoNombre, item.apoderadoTelefono, item.sede, item.clase?.label ?? '',
        item.montoTotal.toFixed(2), item.pagado.toFixed(2), item.saldo.toFixed(2), item.saldo > 0 ? dateDmy(item.fechaLimiteSaldo) : '', PAYMENT_CHIPS[item.chip].label,
        item.pagos.map((p) => `${dateDmy(p.fechaPago.slice(0, 10))} · ${medioPagoNombre(p.medioPago)} · ${p.monto.toFixed(2)} · ${p.nroComprobante || 's/n'}`).join(' | ')]));
  }
}
