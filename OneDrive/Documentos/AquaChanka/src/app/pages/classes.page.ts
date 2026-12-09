import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { AcademyService, ClassView, DiscountView, NewClassInput, TrainerInput, TrainerView } from '../core/academy.service';
import { cupoPorNivel, DIAS_SEMANA, frecuenciasTexto, NIVELES, paquetesDeSede, SEDES } from '../core/catalog';
import type { DiscountType } from '../core/models';
import { avatarClass, dateDmy, errorMessage, initials, isoDate, money, sortDays, time12 } from '../core/utils';
import { IconComponent } from '../ui/icon.component';

type Tab = 'clases' | 'entrenadores' | 'tarifas' | 'descuentos';

@Component({
  selector: 'app-classes-page',
  imports: [FormsModule, IconComponent],
  templateUrl: './classes.page.html',
  styleUrl: './classes.page.css',
})
export class ClassesPage implements OnInit {
  protected readonly academy = inject(AcademyService);
  private readonly route = inject(ActivatedRoute);
  protected readonly sedes = SEDES;
  protected readonly niveles = NIVELES;
  protected readonly dias = DIAS_SEMANA;
  protected readonly paquetesDeSede = paquetesDeSede;
  protected readonly frecuenciasTexto = frecuenciasTexto;
  protected readonly initials = initials;
  protected readonly avatarClass = avatarClass;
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
  protected tariffForm = { sedeNombre: '', nivelNombre: '', frecuenciaSemanal: 0, monto: 0, vigenteDesde: isoDate() };
  protected trainerForm: TrainerInput = this.emptyTrainer();
  /** Ficha que se está editando (null = nuevo entrenador). */
  protected readonly editingTrainer = signal<TrainerView | null>(null);
  /** Clase a la que se le cambia el entrenador. */
  protected readonly assigning = signal<ClassView | null>(null);
  protected assignKey = '';
  protected discountForm = this.emptyDiscount();
  protected readonly presets = ['Hermanos', 'Dos amigos', 'Campaña de verano', 'Vacaciones útiles'];
  protected readonly porcentajes = [5, 10, 15, 20, 25];

  protected readonly classes = computed(() => (this.academy.snapshot()?.classes ?? [])
    .filter((item) => !this.sedeFilter() || item.sedeNombre === this.sedeFilter())
    .sort((a, b) => a.sedeNombre.localeCompare(b.sedeNombre) || a.nivelNombre.localeCompare(b.nivelNombre) || a.horaInicio.localeCompare(b.horaInicio)));
  protected readonly allTrainers = computed(() => this.academy.snapshot()?.trainers ?? []);
  protected readonly trainers = computed(() => this.allTrainers().filter((item) => item.activo));
  /** Cuentas de la app con rol ENTRENADOR que se pueden vincular a una ficha. */
  protected readonly trainerAccounts = computed(() => (this.academy.snapshot()?.users ?? []).filter((user) => user.rol === 'ENTRENADOR'));
  /** Precio vigente por sede y frecuencia (oficial o registrado). */
  protected readonly priceTable = computed(() => SEDES.map((sede) => ({
    sede,
    rows: paquetesDeSede(sede).map((pack) => ({ ...pack, tariff: this.academy.tariffFor(this.academy.snapshot()?.tariffs ?? [], sede, '', pack.frecuenciaSemanal) })),
  })));

  ngOnInit(): void {
    const tab = this.route.snapshot.queryParamMap.get('tab');
    if (tab === 'clases' || tab === 'entrenadores' || tab === 'tarifas' || tab === 'descuentos') this.tab.set(tab);
    void this.academy.load();
  }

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
    if (!paquetesDeSede(form.sedeNombre).some((item) => item.frecuenciaSemanal === form.diasSemana.length)) {
      this.fail(`En ${form.sedeNombre} las clases son ${frecuenciasTexto(form.sedeNombre)} veces por semana: elige esa cantidad de días.`); return;
    }
    if (form.horaFin <= form.horaInicio) { this.fail('La hora de fin debe ser posterior a la hora de inicio.'); return; }
    await this.run(() => this.academy.createClass({ ...form, piscina: form.piscina.trim() }), 'Clase creada. Ya puede recibir matrículas.', () => {
      this.classForm = this.emptyClass();
      formRef.resetForm(this.classForm);
    });
  }

  protected async createTariff(formRef: NgForm): Promise<void> {
    const form = this.tariffForm;
    const pack = paquetesDeSede(form.sedeNombre).find((item) => item.frecuenciaSemanal === Number(form.frecuenciaSemanal));
    if (formRef.invalid || !pack || form.monto <= 0) { this.fail('Ingresa sede, veces por semana, un precio mayor a cero y la fecha desde la que rige.'); return; }
    await this.run(() => this.academy.createTariff({
      sedeNombre: form.sedeNombre, nivelNombre: form.nivelNombre, frecuenciaSemanal: pack.frecuenciaSemanal, cantidadClases: pack.cantidadClases,
      monto: Number(form.monto), duracionDias: 30, vigenteDesde: form.vigenteDesde,
    }), 'Nuevo precio guardado. Se aplica a las matrículas que inicien desde esa fecha.', () => {
      this.tariffForm = { sedeNombre: '', nivelNombre: '', frecuenciaSemanal: 0, monto: 0, vigenteDesde: isoDate() };
      formRef.resetForm(this.tariffForm);
    });
  }

  protected tariffSedeChanged(): void { this.tariffForm.frecuenciaSemanal = 0; }

  // ---- Entrenadores ----
  protected editTrainer(trainer: TrainerView | null): void {
    this.message.set(null);
    this.editingTrainer.set(trainer);
    this.trainerForm = trainer
      ? { nombres: trainer.nombres, apellidos: trainer.apellidos, dni: trainer.dni, telefono: trainer.telefono, sedes: [...trainer.sedes], usuarioId: trainer.usuarioId }
      : this.emptyTrainer();
  }

  protected toggleTrainerSede(sede: string): void {
    const sedes = this.trainerForm.sedes;
    this.trainerForm.sedes = sedes.includes(sede) ? sedes.filter((item) => item !== sede) : SEDES.filter((item) => sedes.includes(item) || item === sede);
  }

  /** Una cuenta de la app solo puede vincularse a una ficha. */
  protected accountTaken(uid: string): boolean {
    const editing = this.editingTrainer();
    return this.allTrainers().some((item) => item.fichaId && item.usuarioId === uid && item.fichaId !== editing?.fichaId);
  }

  protected async saveTrainer(formRef: NgForm): Promise<void> {
    if (formRef.invalid || !this.trainerForm.sedes.length) { this.fail('Completa nombres, apellidos, celular y al menos una sede.'); return; }
    const current = this.editingTrainer() ?? undefined;
    await this.run(() => this.academy.saveTrainer(this.trainerForm, current), current?.fichaId ? 'Datos del entrenador actualizados.' : 'Entrenador registrado. Ya puedes asignarlo a una clase.', () => {
      this.editTrainer(null);
      formRef.resetForm(this.trainerForm);
    });
  }

  protected async toggleTrainer(trainer: TrainerView): Promise<void> {
    await this.run(() => this.academy.setTrainerActive(trainer, !trainer.activo), trainer.activo ? 'Entrenador desactivado.' : 'Entrenador activado.');
  }

  /** Entrenadores activos que trabajan en la sede (los que solo tienen cuenta se muestran siempre). */
  protected trainersFor(sede: string): TrainerView[] {
    return this.trainers().filter((item) => !sede || !item.sedes.length || item.sedes.includes(sede));
  }

  protected openAssign(clase: ClassView): void {
    this.message.set(null);
    this.assignKey = this.trainers().find((item) => (clase.entrenadorFichaId && item.fichaId === clase.entrenadorFichaId)
      || (!clase.entrenadorFichaId && item.usuarioId === clase.entrenadorId))?.key ?? '';
    this.assigning.set(clase);
  }

  protected async saveAssign(): Promise<void> {
    const clase = this.assigning();
    if (!clase || !this.assignKey) return;
    await this.run(() => this.academy.assignTrainer(clase, this.assignKey), 'Entrenador de la clase actualizado.', () => this.assigning.set(null));
  }

  protected async createDiscount(formRef: NgForm): Promise<void> {
    const form = this.discountForm;
    const porcentaje = Number(form.porcentaje);
    const nombre = form.nombre.trim();
    if (!nombre || !(porcentaje > 0 && porcentaje < 100)) { this.fail('Escribe un nombre y un porcentaje entre 1 y 99.'); return; }
    if (form.temporada && (!form.vigenteDesde || !form.vigenteHasta)) { this.fail('Indica desde y hasta qué fecha dura la temporada.'); return; }
    if (form.temporada && form.vigenteHasta < form.vigenteDesde) { this.fail('La fecha final debe ser posterior a la inicial.'); return; }
    const tipo: DiscountType = form.temporada ? 'TEMPORADA' : /amig|grupo|conjunt|junt/i.test(nombre) ? 'GRUPO' : 'HERMANOS';
    await this.run(() => this.academy.createDiscount({
      tipo, nombre, porcentaje,
      vigenteDesde: form.temporada ? form.vigenteDesde : '',
      vigenteHasta: form.temporada ? form.vigenteHasta : '',
    }), `Descuento “${nombre}” guardado. Ya puedes usarlo al matricular.`, () => { formRef.resetForm(); this.discountForm = this.emptyDiscount(); });
  }

  private emptyDiscount() { return { nombre: '', porcentaje: 10, temporada: false, vigenteDesde: isoDate(), vigenteHasta: '' }; }

  protected vigencia(item: DiscountView): string {
    if (!item.vigenteDesde && !item.vigenteHasta) return 'Siempre';
    if (!item.vigenteHasta) return `Desde ${dateDmy(item.vigenteDesde)}`;
    return `${item.vigenteDesde ? dateDmy(item.vigenteDesde) + ' – ' : 'Hasta '}${dateDmy(item.vigenteHasta)}`;
  }

  protected async deactivate(id: string): Promise<void> {
    await this.run(() => this.academy.deactivateDiscount(id), 'Descuento desactivado.');
  }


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
    return { sedeNombre: '', nivelNombre: '', diasSemana: [], horaInicio: '', horaFin: '', piscina: '', entrenadorClave: '' };
  }

  private emptyTrainer(): TrainerInput {
    return { nombres: '', apellidos: '', dni: '', telefono: '', sedes: [], usuarioId: '' };
  }
}
