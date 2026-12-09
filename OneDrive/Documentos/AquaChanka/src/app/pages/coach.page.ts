import { Component, computed, effect, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AttendanceService, CoachClass, RosterRow, SaveResult } from '../core/attendance.service';
import { AuthService } from '../core/auth.service';
import type { AttendanceStatus } from '../core/models';
import { PwaInstallService } from '../core/pwa-install.service';
import { addDays, avatarClass, initials, isoDate, parseIso, sortDays, time12, weekdayName } from '../core/utils';
import { IconComponent } from '../ui/icon.component';

type Step = 'classes' | 'mark' | 'done';
const SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

@Component({
  selector: 'app-coach-page',
  imports: [FormsModule, RouterLink, IconComponent],
  templateUrl: './coach.page.html',
  styleUrl: './coach.page.css',
})
export class CoachPage implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly pwa = inject(PwaInstallService);
  private readonly attendance = inject(AttendanceService);
  protected readonly initials = initials;
  protected readonly avatarClass = avatarClass;
  protected readonly time12 = time12;

  protected readonly step = signal<Step>('classes');
  /** Cada paso empieza arriba (en el celular la pantalla anterior suele quedar desplazada). */
  private readonly scrollOnStep = effect(() => { this.step(); window.scrollTo({ top: 0 }); });
  protected readonly date = signal(isoDate());
  protected readonly sede = signal('');
  protected readonly classes = signal<CoachClass[]>([]);
  protected readonly selected = signal<CoachClass | null>(null);
  protected readonly rows = signal<RosterRow[]>([]);
  protected readonly result = signal<SaveResult | null>(null);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal('');

  protected readonly week = computed(() => {
    const current = parseIso(this.date());
    const monday = addDays(this.date(), -((current.getDay() + 6) % 7));
    return Array.from({ length: 7 }, (_, index) => {
      const value = addDays(monday, index);
      const day = parseIso(value);
      return { value, short: SHORT[day.getDay()], number: day.getDate() };
    });
  });
  protected readonly sedes = computed(() => [...new Set(this.classes().map((item) => item.sedeNombre))].sort());
  protected readonly todaysClasses = computed(() => {
    const dayName = weekdayName(this.date());
    return this.classes()
      .filter((item) => item.diasSemana.includes(dayName) && (!this.sede() || item.sedeNombre === this.sede()))
      .sort((a, b) => a.horaInicio.localeCompare(b.horaInicio));
  });
  protected readonly otherClasses = computed(() => this.classes().length - this.todaysClasses().length);
  protected readonly counts = computed(() => {
    const rows = this.rows();
    return {
      p: rows.filter((row) => row.estado === 'PRESENTE').length,
      t: rows.filter((row) => row.estado === 'TARDANZA').length,
      a: rows.filter((row) => row.estado === 'AUSENTE').length,
      marked: rows.filter((row) => !!row.estado).length,
    };
  });
  protected readonly pending = computed(() => this.rows().length - this.counts().marked);
  protected readonly greeting = computed(() => this.auth.role() === 'ENTRENADOR' ? `Prof. ${this.auth.displayName()}` : this.auth.displayName());

  ngOnInit(): void { void this.loadClasses(); }

  protected async loadClasses(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      this.classes.set(await this.attendance.classes(this.date()));
      if (this.sede() && !this.sedes().includes(this.sede())) this.sede.set('');
    } catch (error) {
      console.error('No se pudieron cargar las clases.', error);
      this.error.set('No se pudieron cargar tus clases. Revisa tu conexión o tus permisos.');
    } finally {
      this.loading.set(false);
    }
  }

  protected selectDate(value: string): void {
    this.date.set(value);
    void this.loadClasses();
  }

  protected shiftWeek(days: number): void { this.selectDate(addDays(this.date(), days)); }

  protected status(item: CoachClass): { label: string; css: string } | null {
    if (item.registrada) return { label: 'Registrada', css: 'c-blue' };
    if (this.date() !== isoDate()) return null;
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (hhmm >= item.horaInicio && hhmm < item.horaFin) return { label: 'Ahora', css: 'c-green' };
    if (hhmm < item.horaInicio) return { label: 'Próxima', css: 'c-gray' };
    return { label: 'Finalizada', css: 'c-gray' };
  }

  protected occupancy(item: CoachClass): number {
    return item.cupoMaximo ? Math.min(100, Math.round((item.inscritos / item.cupoMaximo) * 100)) : item.inscritos ? 100 : 0;
  }

  protected async open(item: CoachClass): Promise<void> {
    this.selected.set(item);
    this.step.set('mark');
    this.loading.set(true);
    this.error.set('');
    try {
      this.rows.set(await this.attendance.roster(item, this.date()));
    } catch (error) {
      console.error('No se pudo cargar la lista.', error);
      this.error.set('No se pudo cargar la lista. Verifica que la clase esté asignada a tu usuario.');
    } finally {
      this.loading.set(false);
    }
  }

  protected mark(row: RosterRow, estado: AttendanceStatus): void {
    row.estado = estado;
    this.rows.set([...this.rows()]);
  }

  protected markAllPresent(): void {
    for (const row of this.rows()) if (!row.estado) row.estado = 'PRESENTE';
    this.rows.set([...this.rows()]);
  }

  protected async save(): Promise<void> {
    const clase = this.selected();
    if (!clase || this.pending() > 0) return;
    this.saving.set(true);
    this.error.set('');
    try {
      this.result.set(await this.attendance.save(clase, this.rows(), this.date()));
      this.step.set('done');
      clase.registrada = true;
    } catch (error) {
      console.error('No se pudo guardar la asistencia.', error);
      this.error.set(error instanceof Error && !('code' in error) ? error.message : 'No se pudo guardar la asistencia. Confirma tu conexión y que la clase te pertenezca.');
    } finally {
      this.saving.set(false);
    }
  }

  protected backToClasses(): void {
    this.step.set('classes');
    this.selected.set(null);
    this.result.set(null);
    void this.loadClasses();
  }

  protected dateLabel(): string {
    const day = parseIso(this.date());
    return `${SHORT[day.getDay()]} ${day.getDate()} ${MONTHS[day.getMonth()]}`;
  }

  protected tagLabel(row: RosterRow): { text: string; css: string } | null {
    if (row.tag === 'NUEVO') return { text: 'Nuevo', css: 'c-blue' };
    if (row.tag === 'ULTIMA') return { text: 'Última clase', css: 'c-amber' };
    if (row.tag === 'VENCIDA') return { text: 'Mensualidad vencida', css: 'c-red' };
    return null;
  }

  protected isToday(): boolean { return this.date() === isoDate(); }

  /** "Mar y Jue" · "Lun, Mié y Vie" */
  protected daysLabel(item: CoachClass): string {
    const days = sortDays(item.diasSemana).map((day) => day.slice(0, 3).replace('Mie', 'Mié').replace('Sab', 'Sáb'));
    return days.length > 1 ? `${days.slice(0, -1).join(', ')} y ${days[days.length - 1]}` : days[0] ?? '';
  }
}
