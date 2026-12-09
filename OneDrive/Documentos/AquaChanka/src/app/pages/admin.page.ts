import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AcademyService, AlertView } from '../core/academy.service';
import { AuthService } from '../core/auth.service';
import { SEDES } from '../core/catalog';
import { EnrollmentService, PendingRequest } from '../core/enrollment.service';
import { absenceWhatsapp } from '../core/notices';
import { avatarClass, dateDmy, errorMessage, initials, isoDate, money, monthLabel, monthName } from '../core/utils';
import { IconComponent } from '../ui/icon.component';

@Component({
  selector: 'app-admin-page',
  imports: [FormsModule, RouterLink, IconComponent],
  templateUrl: './admin.page.html',
  styleUrl: './admin.page.css',
})
export class AdminPage implements OnInit {
  protected readonly academy = inject(AcademyService);
  protected readonly auth = inject(AuthService);
  private readonly enrollment = inject(EnrollmentService);
  protected readonly sedes = SEDES;
  protected readonly initials = initials;
  protected readonly avatarClass = avatarClass;
  protected readonly money = money;
  protected readonly dateDmy = dateDmy;
  protected readonly monthLabel = monthLabel;
  protected readonly whatsapp = absenceWhatsapp;

  protected readonly sede = signal('');
  protected readonly month = signal(isoDate().slice(0, 7));
  protected readonly showAll = signal(false);
  protected readonly busyId = signal('');
  protected readonly message = signal('');
  protected readonly requests = signal<PendingRequest[]>([]);

  private readonly students = computed(() => (this.academy.snapshot()?.students ?? []).filter((item) => !this.sede() || item.sede === this.sede()));
  protected readonly alerts = computed(() => (this.academy.snapshot()?.alerts ?? [])
    .filter((item) => !this.sede() || item.student.sede === this.sede())
    .sort((a, b) => Number(a.atendida) - Number(b.atendida) || a.student.nombre.localeCompare(b.student.nombre)));
  protected readonly visibleAlerts = computed(() => this.showAll() ? this.alerts() : this.alerts().slice(0, 5));
  protected readonly classes = computed(() => (this.academy.snapshot()?.classes ?? [])
    .filter((item) => !this.sede() || item.sedeNombre === this.sede())
    .sort((a, b) => a.label.localeCompare(b.label, 'es')));
  protected readonly fullClasses = computed(() => this.classes().filter((item) => item.cupoMaximo !== null && item.inscritos >= item.cupoMaximo).length);

  protected readonly kpis = computed(() => {
    const students = this.students();
    const month = this.month();
    const [y, m] = month.split('-').map(Number);
    const prevMonth = `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}`;
    const classIds = new Set(this.classes().map((item) => item.id));
    const records = (this.academy.snapshot()?.attendance ?? []).filter((item) => item.fecha.startsWith(month) && classIds.has(item.claseId));
    const attended = records.filter((item) => item.estado !== 'AUSENTE').length;
    const debtors = students.filter((item) => item.saldo > 0);
    const alerts = this.alerts();
    const started = students.filter((item) => item.fechaInicio.startsWith(month)).length;
    const startedPrev = students.filter((item) => item.fechaInicio.startsWith(prevMonth)).length;
    return {
      alumnos: students.length,
      nuevos: started - startedPrev,
      prevName: monthName(m - 2),
      asistencia: records.length ? Math.round((attended / records.length) * 100) : null,
      registros: records.length,
      deudores: debtors.length,
      porCobrar: debtors.reduce((sum, item) => sum + item.saldo, 0),
      alertas: alerts.length,
      avisos: alerts.filter((item) => item.canal === 'WHATSAPP').length,
    };
  });

  protected readonly payments = computed(() => {
    const month = this.month();
    const list = this.students().filter((item) => item.fechaInicio.startsWith(month));
    const pagado = list.filter((item) => item.saldo === 0).length;
    const pendiente = list.filter((item) => item.chip === 'PENDIENTE').length;
    const adelanto = list.length - pagado - pendiente;
    const pct = (value: number) => (list.length ? (value / list.length) * 100 : 0);
    return { total: list.length, pagado, adelanto, pendiente, pPagado: pct(pagado), pAdelanto: pct(adelanto), pPendiente: pct(pendiente) };
  });

  async ngOnInit(): Promise<void> {
    await this.academy.load();
    if (this.auth.role() === 'ADMINISTRADOR') {
      this.enrollment.pendingRequests().then((items) => this.requests.set(items)).catch(() => this.requests.set([]));
    }
  }

  protected refresh(): void { void this.academy.load(true); }

  protected scrollToAlerts(): void { document.getElementById('alertas')?.scrollIntoView({ behavior: 'smooth' }); }

  protected setMonth(value: string): void { if (value) this.month.set(value); }

  protected alertStatus(alert: AlertView): { label: string; css: string } {
    if (alert.canal === 'WHATSAPP') return { label: alert.intentos > 1 ? `Aviso enviado (${alert.intentos})` : 'Aviso enviado', css: 'c-green' };
    if (alert.canal === 'LLAMADA_MANUAL') return { label: 'Llamada registrada', css: 'c-green' };
    return alert.tipo === 'BAJA_POR_UN_MES' ? { label: 'Posible baja', css: 'c-red' } : { label: 'Pendiente', css: 'c-amber' };
  }

  protected occupancy(inscritos: number, cupo: number | null): number {
    return cupo ? Math.min(100, Math.round((inscritos / cupo) * 100)) : 100;
  }

  /** El enlace abre WhatsApp; aquí se registra el aviso para evitar duplicados. */
  protected async notified(alert: AlertView): Promise<void> {
    await this.run(alert.id, () => this.academy.registerWhatsappNotice({ alert, student: alert.student, destinatario: alert.student.apoderadoTelefono, tipo: 'INASISTENCIA' }),
      'Aviso registrado. Verifica que el mensaje se haya enviado en WhatsApp.');
  }

  protected async called(alert: AlertView): Promise<void> {
    await this.run(alert.id, () => this.academy.registerCall(alert), 'Llamada registrada en el seguimiento.');
  }

  private async run(id: string, action: () => Promise<void>, ok: string): Promise<void> {
    this.busyId.set(id);
    this.message.set('');
    try {
      await action();
      this.message.set(ok);
    } catch (error) {
      console.error(error);
      this.message.set(errorMessage(error, 'No se pudo guardar el seguimiento.'));
    } finally {
      this.busyId.set('');
    }
  }
}
