import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, OnInit, signal } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AcademyService, ClassView } from '../core/academy.service';
import { ADELANTO_PORCENTAJE, frecuenciasTexto, MAYORIA_DE_EDAD, MEDIOS_PAGO, NIVELES, paquetesDeSede, SEDES } from '../core/catalog';
import { ConfirmResult, EnrollmentForm, EnrollmentService, ExistingStudent, needsGuardian, Quote } from '../core/enrollment.service';
import type { PaymentMethod } from '../core/models';
import { ageFrom, dateDmy, dateLong, errorMessage, isoDate, money, shortDays, time12, whatsappLink } from '../core/utils';
import { IconComponent } from '../ui/icon.component';

type Step = 1 | 2 | 3 | 4;

const emptyForm = (): EnrollmentForm => ({
  apoderado: { nombreCompleto: '', dni: '', celular: '', correo: '' },
  alumno: { nombres: '', apellidos: '', dni: '', fechaNacimiento: '', direccion: '', telefono: '' },
  consentimiento: false,
});

@Component({
  selector: 'app-enrollment-page',
  imports: [FormsModule, NgTemplateOutlet, RouterLink, IconComponent],
  templateUrl: './enrollment.page.html',
  styleUrl: './enrollment.page.css',
})
export class EnrollmentPage implements OnInit {
  protected readonly academy = inject(AcademyService);
  private readonly enrollment = inject(EnrollmentService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly sedes = SEDES;
  protected readonly niveles = NIVELES;
  protected readonly mayoriaDeEdad = MAYORIA_DE_EDAD;
  protected readonly medios = MEDIOS_PAGO;
  protected readonly adelanto = ADELANTO_PORCENTAJE;
  protected readonly money = money;
  protected readonly time12 = time12;
  protected readonly shortDays = shortDays;
  protected readonly dateLong = dateLong;
  protected readonly dateDmy = dateDmy;
  protected readonly today = isoDate();

  protected readonly step = signal<Step>(1);
  /** Cada paso empieza arriba (en el celular la pantalla anterior suele quedar desplazada). */
  private readonly scrollOnStep = effect(() => { this.step(); window.scrollTo({ top: 0 }); });
  protected form = emptyForm();
  protected readonly existing = signal<ExistingStudent | null>(null);
  protected readonly lookup = signal<'idle' | 'searching' | 'found' | 'new'>('idle');
  protected solicitudId = '';

  protected readonly sede = signal<string>(SEDES[0]);
  protected readonly nivel = signal('');
  protected readonly classId = signal('');
  protected fechaInicio = isoDate();
  protected readonly discountId = signal('');
  protected readonly medio = signal<PaymentMethod | ''>('');
  protected readonly pagoCompleto = signal(true);
  protected comprobante = '';

  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly result = signal<ConfirmResult | null>(null);

  protected readonly classOptions = computed(() => (this.academy.snapshot()?.classes ?? [])
    .filter((item) => item.sedeNombre === this.sede() && item.nivelNombre === this.nivel())
    .sort((a, b) => a.diasSemana.length - b.diasSemana.length || a.horaInicio.localeCompare(b.horaInicio)));
  protected readonly selectedClass = computed(() => this.classOptions().find((item) => item.id === this.classId()) ?? null);
  protected readonly discounts = computed(() => this.enrollment.validDiscounts(this.academy.snapshot()?.discounts ?? [], this.fechaInicioSignal()));
  private readonly fechaInicioSignal = signal(isoDate());
  /** Descuento elegido con un clic (hermanos, temporada, etc.). */
  protected readonly discount = computed(() => this.discounts().find((item) => item.id === this.discountId()) ?? null);
  protected readonly quote = computed<Quote | null>(() => {
    const clase = this.selectedClass();
    if (!clase) return null;
    return this.enrollment.quote(this.academy.snapshot()?.tariffs ?? [], clase, this.fechaInicioSignal(), this.discount() ?? undefined);
  });
  protected readonly amountToPay = computed(() => {
    const quote = this.quote();
    return quote ? (this.pagoCompleto() ? quote.total : quote.advance) : 0;
  });
  protected readonly age = computed(() => ageFrom(this.birthSignal()));
  private readonly birthSignal = signal('');
  /** El apoderado solo se pide si el alumno es menor de edad. */
  protected readonly minor = computed(() => !!this.birthSignal() && needsGuardian(this.birthSignal()));
  /** Paquetes de la sede elegida con la mensualidad vigente (precio oficial o tarifa registrada). */
  protected readonly packs = computed(() => paquetesDeSede(this.sede()).map((pack) => {
    const tariff = this.academy.tariffFor(this.academy.snapshot()?.tariffs ?? [], this.sede(), this.nivel(), pack.frecuenciaSemanal, this.fechaInicioSignal());
    const monto = tariff?.monto ?? pack.monto;
    const pct = this.discount()?.porcentaje ?? 0;
    return { ...pack, monto, final: pct ? Math.round(monto * (100 - pct)) / 100 : monto };
  }));
  protected readonly frecuencias = computed(() => frecuenciasTexto(this.sede()));
  protected studentName(): string { return `${this.form.alumno.nombres} ${this.form.alumno.apellidos}`.trim(); }

  async ngOnInit(): Promise<void> {
    await this.academy.load();
    const solicitud = this.route.snapshot.queryParamMap.get('solicitud');
    if (solicitud) {
      const request = await this.enrollment.loadRequest(solicitud);
      if (request) {
        this.solicitudId = solicitud;
        this.form = request.form;
        if (request.fechaInicio >= this.today) this.setStart(request.fechaInicio);
        this.birthSignal.set(this.form.alumno.fechaNacimiento);
        if (this.form.alumno.dni.length === 8) void this.searchDni();
      }
    }
  }

  // ---- Paso 1 ----
  protected async searchDni(): Promise<void> {
    const dni = this.form.alumno.dni.trim();
    if (!/^\d{8}$/.test(dni)) { this.lookup.set('idle'); this.existing.set(null); return; }
    this.lookup.set('searching');
    try {
      const found = await this.enrollment.findByDni(dni);
      this.existing.set(found);
      if (found) {
        const consent = this.form.consentimiento;
        this.form = { ...found.form, consentimiento: found.form.consentimiento || consent };
        this.birthSignal.set(this.form.alumno.fechaNacimiento);
      }
      this.lookup.set(found ? 'found' : 'new');
    } catch (error) {
      console.error('No se pudo buscar el DNI.', error);
      this.lookup.set('idle');
    }
  }

  protected setBirth(value: string): void {
    this.form.alumno.fechaNacimiento = value;
    this.birthSignal.set(value);
  }

  protected continueData(formRef: NgForm): void {
    formRef.control.markAllAsTouched();
    if (formRef.invalid) {
      this.error.set('Revisa los campos marcados en rojo.');
      return;
    }
    if (this.minor()) {
      if (!this.form.alumno.telefono.trim()) this.form.alumno.telefono = this.form.apoderado.celular;
    } else {
      // Mayor de edad: no se registra apoderado.
      this.form.apoderado = { nombreCompleto: '', dni: '', celular: '', correo: '' };
    }
    this.error.set('');
    this.step.set(2);
  }

  // ---- Paso 2 ----
  protected setNivel(value: string): void { this.nivel.set(value); this.classId.set(''); }
  protected setSede(value: string): void { this.sede.set(value); this.classId.set(''); }
  protected setStart(value: string): void { this.fechaInicio = value; this.fechaInicioSignal.set(value);
    if (!this.discount()) this.discountId.set('');
  }
  protected pickDiscount(id: string): void { this.discountId.set(this.discountId() === id ? '' : id); }

  protected spots(item: ClassView): number | null {
    return item.cupoMaximo === null ? null : Math.max(0, item.cupoMaximo - item.inscritos);
  }

  protected isCurrentClass(item: ClassView): boolean {
    return !!this.existing()?.previousEnrollments.some((prev) => prev.claseId === item.id);
  }

  protected full(item: ClassView): boolean {
    return this.spots(item) === 0 && !this.isCurrentClass(item);
  }

  protected cupoHint(): string {
    return NIVELES.map((item) => `${item.nombre} ${item.cupo ?? 'sin límite'}`).join(' · ');
  }

  protected continueClass(): void {
    const clase = this.selectedClass();
    if (!clase) { this.error.set('Elige un horario con cupo disponible.'); return; }
    if (!this.fechaInicio) { this.error.set('Indica la fecha de inicio.'); return; }
    if (!this.quote()) {
      this.error.set(`En ${clase.sedeNombre} las clases son ${this.frecuencias()} veces por semana. El horario elegido tiene ${clase.diasSemana.length} días: revisa la clase en Clases y cupos.`);
      return;
    }
    this.error.set('');
    this.step.set(3);
  }

  // ---- Paso 3 ----

  protected async confirm(): Promise<void> {
    const clase = this.selectedClass();
    const quote = this.quote();
    const medio = this.medio();
    if (!clase || !quote) { this.error.set('No hay una tarifa vigente para este horario.'); return; }
    if (!medio) { this.error.set('Selecciona el medio de pago.'); return; }
    this.saving.set(true);
    this.error.set('');
    try {
      this.result.set(await this.enrollment.confirm({
        form: this.form, existing: this.existing(), clase, fechaInicio: this.fechaInicio, quote, medioPago: medio,
        pagoCompleto: this.pagoCompleto(), comprobante: this.comprobante, solicitudId: this.solicitudId || undefined,
      }));
      this.step.set(4);
      window.scrollTo({ top: 0 });
    } catch (error) {
      console.error('No se pudo registrar la matrícula.', error);
      this.error.set(errorMessage(error, 'No se pudo registrar la matrícula. Inténtalo otra vez.'));
    } finally {
      this.saving.set(false);
    }
  }

  // ---- Paso 4 ----
  protected whatsapp(): string | null {
    const res = this.result();
    if (!res) return null;
    const pago = res.saldo > 0
      ? `Adelanto S/ ${res.pagado.toFixed(2)}; saldo S/ ${res.saldo.toFixed(2)} hasta el ${dateDmy(res.fechaLimiteSaldo)}.`
      : `Pago completo S/ ${res.pagado.toFixed(2)}.`;
    return whatsappLink(res.contactoCelular,
      `Hola, la matrícula de ${res.alumnoNombre} en AquaChanka quedó confirmada (N.º ${res.codigo}).\n`
      + `${res.clase.nivelNombre} · ${shortDays(res.clase.diasSemana)} ${time12(res.clase.horaInicio)} · ${res.clase.sedeNombre}.\n`
      + `Inicio: ${dateDmy(res.fechaInicio)} · ${res.cantidadClases} clases · vence ${dateDmy(res.fechaVencimiento)}.\n${pago}`);
  }

  protected print(): void { window.print(); }

  protected restart(): void {
    this.form = emptyForm();
    this.existing.set(null);
    this.lookup.set('idle');
    this.solicitudId = '';
    this.nivel.set('');
    this.classId.set('');
    this.setStart(isoDate());
    this.medio.set('');
    this.pagoCompleto.set(true);
    this.comprobante = '';
    this.result.set(null);
    this.birthSignal.set('');
    this.step.set(1);
    void this.router.navigate([], { queryParams: {} });
  }

  protected back(): void {
    this.error.set('');
    const step = this.step();
    if (step === 1) void this.router.navigateByUrl('/administracion/matriculados');
    else this.step.set((step - 1) as Step);
  }

  /** Mensualidad del horario elegido (para marcar el paquete en el paso 2). */
  protected packSelected(frecuencia: number): boolean { return this.selectedClass()?.diasSemana.length === frecuencia; }

  protected range(count: number): number[] { return Array.from({ length: count }, (_, index) => index); }
}
