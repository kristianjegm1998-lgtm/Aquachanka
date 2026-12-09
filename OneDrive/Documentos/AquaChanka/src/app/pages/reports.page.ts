import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AcademyService } from '../core/academy.service';
import { SEDES } from '../core/catalog';
import { downloadCsv, isoDate, monthLabel } from '../core/utils';
import { IconComponent } from '../ui/icon.component';

/** Meta de asistencia mostrada en el prototipo. */
const META = 85;

@Component({
  selector: 'app-reports-page',
  imports: [FormsModule, IconComponent],
  templateUrl: './reports.page.html',
  styleUrl: './reports.page.css',
})
export class ReportsPage implements OnInit {
  protected readonly academy = inject(AcademyService);
  protected readonly sedes = SEDES;
  protected readonly meta = META;
  protected readonly monthLabel = monthLabel;
  protected readonly sede = signal('');
  protected readonly month = signal(isoDate().slice(0, 7));

  private readonly classes = computed(() => (this.academy.snapshot()?.classes ?? []).filter((item) => !this.sede() || item.sedeNombre === this.sede()));
  private readonly records = computed(() => {
    const ids = new Set(this.classes().map((item) => item.id));
    return (this.academy.snapshot()?.attendance ?? []).filter((item) => ids.has(item.claseId) && item.fecha.startsWith(this.month()));
  });

  protected readonly summary = computed(() => {
    const records = this.records();
    const attended = records.filter((item) => item.estado !== 'AUSENTE').length;
    const late = records.filter((item) => item.estado === 'TARDANZA').length;
    const alerts = (this.academy.snapshot()?.alerts ?? []).filter((item) => item.tipo === 'TRES_FALTAS_CONSECUTIVAS' && (!this.sede() || item.student.sede === this.sede()));
    return {
      total: records.length,
      promedio: records.length ? Math.round((attended / records.length) * 100) : null,
      tardanzas: late,
      pctTardanzas: records.length ? Math.round((late / records.length) * 100) : 0,
      ausencias: records.filter((item) => item.estado === 'AUSENTE').length,
      conAlerta: alerts.length,
      avisos: alerts.filter((item) => item.canal === 'WHATSAPP').length,
    };
  });

  /** Semanas del mes: días 1–7, 8–14, 15–21, 22–28 y 29 en adelante. */
  protected readonly weeks = computed(() => {
    const groups = [0, 1, 2, 3, 4].map((index) => ({ label: `Sem ${index + 1}`, total: 0, attended: 0 }));
    for (const record of this.records()) {
      const group = groups[Math.min(4, Math.floor((Number(record.fecha.slice(8, 10)) - 1) / 7))];
      group.total++;
      if (record.estado !== 'AUSENTE') group.attended++;
    }
    return groups.filter((group, index) => index < 4 || group.total > 0)
      .map((group) => ({ ...group, pct: group.total ? Math.round((group.attended / group.total) * 100) : null }));
  });

  protected readonly byClass = computed(() => {
    const records = this.records();
    const alerts = this.academy.snapshot()?.alerts ?? [];
    return this.classes().map((item) => {
      const mine = records.filter((record) => record.claseId === item.id);
      const attended = mine.filter((record) => record.estado !== 'AUSENTE').length;
      return {
        clase: item,
        pct: mine.length ? Math.round((attended / mine.length) * 100) : null,
        registros: mine.length,
        alertas: alerts.filter((alert) => alert.student.clase?.id === item.id).length,
      };
    }).sort((a, b) => a.clase.label.localeCompare(b.clase.label, 'es'));
  });

  ngOnInit(): void { void this.academy.load(); }

  protected level(pct: number | null): string {
    if (pct === null) return '';
    return pct >= META ? 'green' : pct >= 70 ? 'amber' : 'red';
  }

  protected print(): void { window.print(); }

  protected exportExcel(): void {
    downloadCsv(`reporte-asistencia-${this.month()}${this.sede() ? '-' + this.sede() : ''}.csv`,
      ['Clase', 'Sede', 'Entrenador', 'Alumnos', 'Registros', 'Asistencia %', 'Alertas'],
      this.byClass().map((row) => [row.clase.label, row.clase.sedeNombre, row.clase.entrenadorNombre, row.clase.inscritos, row.registros, row.pct ?? '', row.alertas]));
  }

  protected setMonth(value: string): void { if (value) this.month.set(value); }
}
