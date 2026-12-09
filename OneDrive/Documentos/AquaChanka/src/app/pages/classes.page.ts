import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { AcademyService, NewClassInput } from '../core/academy.service';
import { cupoPorNivel, DIAS_SEMANA, NIVELES, PAQUETES, SEDES, TIPOS_DESCUENTO } from '../core/catalog';
import type { DiscountType } from '../core/models';
import { dateDmy, errorMessage, isoDate, money, sortDays, time12 } from '../core/utils';

type Tab = 'clases' | 'tarifas' | 'descuentos';

@Component({
  selector: 'app-classes-page',
  imports: [FormsModule],
  templateUrl: './classes.page.html',
  styleUrl: './classes.page.css',
})
export class ClassesPage implements OnInit {
  protected readonly academy = inject(AcademyService);
  protected readonly sedes = SEDES;
  protected readonly niveles = NIVELES;
  protected readonly dias = DIAS_SEMANA;
  protected readonly paquetes = PAQUETES;
  protected readonly tipos = TIPOS_DESCUENTO;
  protected readonly money = money;
  protected readonly dateDmy = dateDmy;
  protected readonly time12 = time12;
  protected readonly sortDays = sortDays;
  protected readonly cupoPorNivel = cupoPorNivel;

  protected readonly tab = signal<Tab>('clases');
  protected readonly sedeFilter = signal('');
  protected readonly saving = signal(false);
  protected readonly message = signal<{ ok: boolean; text: string } | null>(null);

  protected classForm: NewClassInput = this.emptyClass();
  protected tariffForm = { sedeNombre: '', nivelNombre: '', frecuenciaSemanal: 2, monto: 0, duracionDias: 30, vigenteDesde: isoDate() };
  protected discountForm = { tipo: '' as DiscountType | '', nombre: '', porcentaje: 10, vigenteDesde: isoDate(), vigenteHasta: '' };

  protected readonly classes = computed(() => (this.academy.snapshot()?.classes ?? [])
    .filter((item) => !this.sedeFilter() || item.sedeNombre === this.sedeFilter())
    .sort((a, b) => a.sedeNombre.localeCompare(b.sedeNombre) || a.nivelNombre.localeCompare(b.nivelNombre) || a.horaInicio.localeCompare(b.horaInicio)));
  protected readonly trainers = computed(() => this.academy.snapshot()?.trainers ?? []);

  ngOnInit(): void { void this.academy.load(); }

  protected setTab(tab: Tab): void { this.tab.set(tab); this.message.set(null); }

  protected toggleDay(day: string): void {
    const days = this.classForm.diasSemana;
    this.classForm.diasSemana = days.includes(day) ? days.filter((item) => item !== day) : DIAS_SEMANA.filter((item) => days.includes(item) || item === day);
  }

  protected occupancy(inscritos: number, cupo: number | null): number {
    return cupo ? Math.min(100, Math.round((inscritos / cupo) * 100)) : 100;
  }

  protected async createClass(formRef: NgForm): Promise<void> {
    const form = this.classForm;
    if (formRef.invalid) { this.fail('Completa sede, nivel, horario y entrenador.'); return; }
    if (!PAQUETES.some((item) => item.frecuenciaSemanal === form.diasSemana.length)) { this.fail('Elige 2 días (paquete de 8 clases) o 3 días (paquete de 12 clases).'); return; }
    if (form.horaFin <= form.horaInicio) { this.fail('La hora de fin debe ser posterior a la hora de inicio.'); return; }
    await this.run(() => this.academy.createClass({ ...form, piscina: form.piscina.trim() }), 'Clase creada. Ya puede recibir matrículas.', () => {
      this.classForm = this.emptyClass();
      formRef.resetForm(this.classForm);
    });
  }

  protected async createTariff(formRef: NgForm): Promise<void> {
    const form = this.tariffForm;
    const pack = PAQUETES.find((item) => item.frecuenciaSemanal === Number(form.frecuenciaSemanal));
    if (formRef.invalid || !pack || form.monto <= 0 || form.duracionDias <= 0) { this.fail('Ingresa sede, nivel, paquete, un precio mayor a cero y la vigencia.'); return; }
    await this.run(() => this.academy.createTariff({
      sedeNombre: form.sedeNombre, nivelNombre: form.nivelNombre, frecuenciaSemanal: pack.frecuenciaSemanal, cantidadClases: pack.cantidadClases,
      monto: Number(form.monto), duracionDias: Number(form.duracionDias), vigenteDesde: form.vigenteDesde,
    }), 'Tarifa guardada. Se aplicará según sede, nivel, paquete y fecha de inicio.');
  }

  protected async createDiscount(formRef: NgForm): Promise<void> {
    const form = this.discountForm;
    if (formRef.invalid || !form.tipo || form.porcentaje <= 0 || form.porcentaje >= 100) { this.fail('Indica el tipo, un nombre y un porcentaje entre 1 y 99.'); return; }
    if (form.vigenteHasta && form.vigenteHasta < form.vigenteDesde) { this.fail('La fecha final debe ser posterior a la inicial.'); return; }
    await this.run(() => this.academy.createDiscount({ ...form, tipo: form.tipo as DiscountType, nombre: form.nombre.trim(), porcentaje: Number(form.porcentaje) }),
      'Descuento autorizado y registrado con tu usuario.', () => formRef.resetForm({ tipo: '', nombre: '', porcentaje: 10, vigenteDesde: isoDate(), vigenteHasta: '' }));
  }

  protected async deactivate(id: string): Promise<void> {
    await this.run(() => this.academy.deactivateDiscount(id), 'Descuento desactivado.');
  }

  protected tipoNombre(id: string): string { return TIPOS_DESCUENTO.find((item) => item.id === id)?.nombre ?? id; }

  private async run(action: () => Promise<void>, ok: string, after?: () => void): Promise<void> {
    this.saving.set(true);
    this.message.set(null);
    try {
      await action();
      after?.();
      this.message.set({ ok: true, text: ok });
    } catch (error) {
      console.error(error);
      this.fail(errorMessage(error, 'No se pudo guardar. Verifica tu acceso de administrador.'));
    } finally {
      this.saving.set(false);
    }
  }

  private fail(text: string): void { this.message.set({ ok: false, text }); }

  private emptyClass(): NewClassInput {
    return { sedeNombre: '', nivelNombre: '', diasSemana: [], horaInicio: '', horaFin: '', piscina: '', entrenadorId: '' };
  }
}
