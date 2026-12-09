import { Component, computed, effect, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from './core/auth.service';
import { PwaInstallService } from './core/pwa-install.service';
import { initials } from './core/utils';
import { SEDES } from './core/catalog';
import { IconComponent, IconName, LogoComponent } from './ui/icon.component';

interface NavItem { path: string; label: string; icon: IconName; exact?: boolean }

const NAV: NavItem[] = [
  { path: '/administracion', label: 'Panel', icon: 'grid', exact: true },
  { path: '/administracion/matriculados', label: 'Matriculados', icon: 'users' },
  { path: '/entrenador', label: 'Asistencias', icon: 'checkSquare' },
  { path: '/administracion/pagos', label: 'Pagos', icon: 'card' },
  { path: '/administracion/clases', label: 'Clases y cupos', icon: 'calendar' },
  { path: '/administracion/reportes', label: 'Reportes', icon: 'chart' },
  { path: '/administracion/usuarios', label: 'Usuarios y roles', icon: 'shield' },
];

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, FormsModule, IconComponent, LogoComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly pwa = inject(PwaInstallService);
  protected readonly installBarClosed = signal(typeof sessionStorage !== 'undefined' && sessionStorage.getItem('aqc-install-bar') === '0');
  private readonly router = inject(Router);
  protected email = '';
  protected password = '';
  protected signingIn = false;
  protected readonly showPassword = signal(false);
  protected readonly sedes = SEDES;
  protected readonly year = new Date().getFullYear();
  protected readonly menuOpen = signal(false);
  protected readonly nav = computed(() => NAV
    .filter((item) => this.auth.canAccess(item.path))
    .map((item) => item.path === '/entrenador' && this.auth.role() === 'ENTRENADOR' ? { ...item, label: 'Mis clases' } : item));
  protected readonly userInitials = computed(() => initials(this.auth.displayName()));

  constructor() {
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe(() => this.menuOpen.set(false));
    // Tras iniciar sesión, lleva al usuario a su espacio si la ruta actual no corresponde a su rol.
    effect(() => {
      if (this.auth.state() !== 'ready') return;
      const path = this.router.url.split(/[?#]/)[0];
      if (!this.auth.canAccess(path)) void this.router.navigateByUrl(this.auth.homeForRole());
    });
  }

  protected closeInstallBar(): void {
    this.installBarClosed.set(true);
    try { sessionStorage.setItem('aqc-install-bar', '0'); } catch { /* modo privado */ }
  }

  ngOnInit(): void { void this.auth.initialize(); }

  protected async login(): Promise<void> {
    this.signingIn = true;
    await this.auth.signIn(this.email, this.password);
    this.signingIn = false;
  }

  protected async logout(): Promise<void> { await this.auth.signOut(); }
}
