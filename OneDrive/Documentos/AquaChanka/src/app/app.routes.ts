import { Routes } from '@angular/router';
import { AdminPage } from './pages/admin.page';
import { CoachPage } from './pages/coach.page';
import { EnrollmentPage } from './pages/enrollment.page';
import { roleGuard } from './core/role.guard';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'administracion' },
  { path: 'administracion', component: AdminPage, canActivate: [roleGuard], title: 'Administración | AquaChanka' },
  { path: 'entrenador', component: CoachPage, canActivate: [roleGuard], title: 'Entrenador | AquaChanka' },
  { path: 'inscripcion', component: EnrollmentPage, canActivate: [roleGuard], title: 'Inscripción | AquaChanka' },
  { path: '**', redirectTo: 'administracion' },
];
