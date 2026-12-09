import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FirebaseService } from '../core/firebase.service';
import { AuthService } from '../core/auth.service';

@Component({
  standalone: true,
  selector: 'app-enrollment-page',
  imports: [FormsModule],
  templateUrl: './enrollment.page.html',
  styleUrl: './enrollment.page.css',
})
export class EnrollmentPage {
  private readonly firebase = inject(FirebaseService);
  private readonly auth = inject(AuthService);
  protected saved = false;
  protected saving = false;
  protected error = '';
  protected student = {
    nombres: '',
    apellidos: '',
    dni: '',
    nacimiento: '',
    direccion: '',
    telefono: '',
    apoderado: '',
    telefonoApoderado: '',
    sede: '',
    nivel: '',
    frecuencia: '',
    fechaInicio: '',
    pagoInicial: 0,
    medioPago: '',
    comprobante: '',
  };

  protected async register(): Promise<void> {
    const user = this.auth.user();
    if (!user) return;
    this.saving = true;
    this.error = '';
    try {
      await this.firebase.createEnrollment({
        alumno: {
          nombres: this.student.nombres.trim(),
          apellidos: this.student.apellidos.trim(),
          dni: this.student.dni.trim(),
          fechaNacimiento: this.student.nacimiento,
          direccion: this.student.direccion.trim(),
          telefono: this.student.telefono.trim(),
        },
        apoderado: {
          nombreCompleto: this.student.apoderado.trim(),
          telefono: this.student.telefonoApoderado.trim(),
        },
        solicitud: {
          sede: this.student.sede,
          nivel: this.student.nivel,
          frecuencia: this.student.frecuencia,
          fechaInicio: this.student.fechaInicio,
          pagoInicial: Number(this.student.pagoInicial),
          medioPago: this.student.medioPago,
          comprobante: this.student.comprobante.trim(),
        },
      }, user.uid);
      this.saved = true;
    } catch (error) {
      console.error('No se pudo guardar la inscripción en Firestore.', error);
      this.error = 'No se pudo guardar. Verifica tu conexión y que tu cuenta tenga rol de administrador.';
    } finally {
      this.saving = false;
    }
  }
}
