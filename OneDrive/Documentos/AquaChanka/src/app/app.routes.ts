import { Routes } from '@angular/router';
import { roleGuard } from './core/role.guard';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'administracion' },
  { path: 'administracion', loadComponent: () => import('./pages/admin.page').then((m) => m.AdminPage), canActivate: [roleGuard], title: 'Panel general | AquaChanka' },
  { path: 'administracion/matriculados', loadComponent: () => import('./pages/students.page').then((m) => m.StudentsPage), canActivate: [roleGuard], title: 'Matriculados | AquaChanka' },
  { path: 'administracion/pagos', loadComponent: () => import('./pages/payments.page').then((m) => m.PaymentsPage), canActivate: [roleGuard], title: 'Pagos | AquaChanka' },
  { path: 'administracion/clases', loadComponent: () => import('./pages/classes.page').then((m) => m.ClassesPage), canActivate: [roleGuard], title: 'Clases y cupos | AquaChanka' },
  { path: 'administracion/reportes', loadComponent: () => import('./pages/reports.page').then((m) => m.ReportsPage), canActivate: [roleGuard], title: 'Reportes | AquaChanka' },
  { path: 'administracion/usuarios', loadComponent: () => import('./pages/users.page').then((m) => m.UsersPage), canActivate: [roleGuard], title: 'Usuarios y roles | AquaChanka' },
  { path: 'entrenador', loadComponent: () => import('./pages/coach.page').then((m) => m.CoachPage), canActivate: [roleGuard], title: 'Asistencia | AquaChanka' },
  { path: 'inscripcion', loadComponent: () => import('./pages/enrollment.page').then((m) => m.EnrollmentPage), canActivate: [roleGuard], title: 'Nueva matrícula | AquaChanka' },
  { path: '**', redirectTo: 'administracion' },
];
