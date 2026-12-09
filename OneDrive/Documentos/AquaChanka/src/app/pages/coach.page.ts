import { Component, inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../core/auth.service';
import { FirebaseService } from '../core/firebase.service';
import type { ClassOption, ClassRosterEntry } from '../core/firebase.service';
import { PwaInstallService } from '../core/pwa-install.service';

@Component({
  standalone: true,
  selector: 'app-coach-page',
  imports: [FormsModule],
  templateUrl: './coach.page.html',
  styleUrl: './coach.page.css',
})
export class CoachPage implements OnInit {
  protected readonly pwa = inject(PwaInstallService);
  private readonly firebase = inject(FirebaseService);
  private readonly auth = inject(AuthService);
  protected classes: ClassOption[] = [];
  protected selectedClassId = '';
  protected roster: ClassRosterEntry[] = [];
  protected sessionDate = this.localDate();
  protected loading = true;
  protected saving = false;
  protected saved = false;
  protected error = '';

  ngOnInit(): void { void this.loadClasses(); }

  protected get selectedClass(): ClassOption | undefined {
    return this.classes.find((item) => item.id === this.selectedClassId);
  }

  protected get presentCount(): number { return this.roster.filter((item) => item.estado === 'PRESENTE').length; }
  protected get absentCount(): number { return this.roster.filter((item) => item.estado === 'AUSENTE').length; }
  protected get lateCount(): number { return this.roster.filter((item) => item.estado === 'TARDANZA').length; }

  protected async loadClasses(): Promise<void> {
    const user = this.auth.user();
    if (!user) return;
    this.loading = true;
    this.error = '';
    try {
      this.classes = await this.firebase.getActiveClasses(user.uid);
      this.selectedClassId = this.classes[0]?.id ?? '';
      if (this.selectedClassId) await this.loadRoster();
    } catch (error) {
      console.error('No se pudieron cargar las clases asignadas.', error);
      this.error = 'No se pudieron cargar tus clases. Revisa el acceso o la conexión.';
    } finally {
      this.loading = false;
    }
  }

  protected async loadRoster(): Promise<void> {
    if (!this.selectedClassId) { this.roster = []; return; }
    this.loading = true;
    this.saved = false;
    this.error = '';
    try {
      this.roster = await this.firebase.getClassRoster(this.selectedClassId, this.sessionDate);
    } catch (error) {
      console.error('No se pudo cargar la lista de la clase.', error);
      this.error = 'No se pudo cargar la lista. Verifica que la clase esté asignada a tu usuario.';
    } finally {
      this.loading = false;
    }
  }

  protected async saveAttendance(): Promise<void> {
    const user = this.auth.user();
    if (!user || !this.selectedClassId || !this.roster.length) return;
    this.saving = true;
    this.error = '';
    try {
      await this.firebase.saveClassAttendance(this.selectedClassId, this.roster, this.sessionDate, user.uid);
      this.saved = true;
    } catch (error) {
      console.error('No se pudo guardar la asistencia.', error);
      this.error = 'No se pudo guardar la asistencia. Confirma que eres el entrenador de esta clase.';
    } finally {
      this.saving = false;
    }
  }

  protected statusLabel(status: ClassRosterEntry['estado']): string {
    return status === 'PRESENTE' ? 'Presente' : status === 'TARDANZA' ? 'Tardanza' : 'Ausente';
  }

  protected setStatus(student: ClassRosterEntry, status: ClassRosterEntry['estado']): void {
    student.estado = status;
    this.saved = false;
  }

  private localDate(): string {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60_000;
    return new Date(now.getTime() - offset).toISOString().slice(0, 10);
  }
}
