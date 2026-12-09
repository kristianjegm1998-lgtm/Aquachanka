import { Component, computed, inject, OnInit } from '@angular/core';
import { AcademyService } from '../core/academy.service';
import { ROLE_LABELS } from '../core/auth.service';
import { avatarClass, initials } from '../core/utils';
import { IconComponent } from '../ui/icon.component';

@Component({
  selector: 'app-users-page',
  imports: [IconComponent],
  template: `
    <header class="page-top"><h1>Usuarios y roles</h1></header>
    <div class="page-body">
      <p class="notice info"><app-icon name="shield" />
        <span>Por seguridad, los roles no se asignan desde la aplicación. Para agregar un usuario: créalo en Firebase Console → Authentication,
        copia su UID y crea el documento <b>usuarios/UID</b> con <b>rol</b> (ADMINISTRADOR, ENCARGADO_ASISTENCIAS o ENTRENADOR), <b>activo: true</b>, nombres, apellidos, DNI y teléfono.</span></p>
      <section class="card">
        <div class="table-wrap">
          <table>
            <thead><tr><th>Usuario</th><th>Correo</th><th>DNI</th><th>Teléfono</th><th>Rol</th><th>Estado</th></tr></thead>
            <tbody>
              @for (user of users(); track user.id) {
                <tr>
                  <td><div class="person"><span class="avatar sm" [class]="avatarClass(user.nombre)">{{ initials(user.nombre) }}</span><strong>{{ user.nombre }}</strong></div></td>
                  <td class="muted">{{ user.correo || '—' }}</td>
                  <td>{{ user.dni || '—' }}</td>
                  <td>{{ user.telefono || '—' }}</td>
                  <td><span class="chip c-blue">{{ roles[user.rol] || user.rol }}</span></td>
                  <td><span class="chip" [class]="user.activo ? 'c-green' : 'c-gray'">{{ user.activo ? 'Activo' : 'Inactivo' }}</span></td>
                </tr>
              } @empty {
                <tr><td colspan="6" class="empty">{{ academy.loading() ? 'Cargando usuarios…' : 'No hay usuarios registrados.' }}</td></tr>
              }
            </tbody>
          </table>
        </div>
      </section>
      <section class="card card-pad">
        <h2 class="strong">Permisos por rol</h2>
        <ul class="small muted perms">
          <li><b>Administrador:</b> acceso completo (matrículas, pagos, tarifas, descuentos, clases, reportes y asistencias).</li>
          <li><b>Encargada de asistencias:</b> panel, matriculados (ver, editar y dar de baja), asistencias de todas las clases y reportes.</li>
          <li><b>Entrenador:</b> solo sus clases asignadas: lista de alumnos y registro o corrección de asistencia.</li>
        </ul>
      </section>
    </div>`,
  styles: [':host{display:block}.perms{margin:10px 0 0;padding-left:18px;line-height:1.8}'],
})
export class UsersPage implements OnInit {
  protected readonly academy = inject(AcademyService);
  protected readonly roles: Record<string, string> = ROLE_LABELS;
  protected readonly initials = initials;
  protected readonly avatarClass = avatarClass;
  protected readonly users = computed(() => [...(this.academy.snapshot()?.users ?? [])].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')));

  ngOnInit(): void { void this.academy.load(); }
}
