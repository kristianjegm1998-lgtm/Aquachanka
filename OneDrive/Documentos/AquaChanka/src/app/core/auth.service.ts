import { computed, Injectable, signal } from '@angular/core';
import type { User } from 'firebase/auth';
import type { UserRole, UsuarioDoc } from './models';
import { FirebaseService } from './firebase.service';

export type SessionState = 'loading' | 'signedOut' | 'ready' | 'missingRole' | 'error';

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMINISTRADOR: 'Administrador',
  ENCARGADO_ASISTENCIAS: 'Encargada de asistencias',
  ENTRENADOR: 'Entrenador',
};

/** Rutas permitidas por rol (RNF03). El administrador accede a todo. */
const ROLE_ROUTES: Record<Exclude<UserRole, 'ADMINISTRADOR'>, string[]> = {
  ENCARGADO_ASISTENCIAS: ['/administracion', '/administracion/matriculados', '/entrenador', '/administracion/reportes'],
  ENTRENADOR: ['/entrenador'],
};

@Injectable({ providedIn: 'root' })
export class AuthService {
  readonly state = signal<SessionState>('loading');
  readonly user = signal<User | null>(null);
  readonly role = signal<UserRole | null>(null);
  readonly profile = signal<UsuarioDoc | null>(null);
  readonly message = signal('');
  readonly displayName = computed(() => {
    const profile = this.profile();
    const name = `${profile?.nombres ?? ''} ${profile?.apellidos ?? ''}`.trim();
    return name || this.user()?.email || 'Usuario';
  });
  readonly roleLabel = computed(() => {
    const role = this.role();
    return role ? ROLE_LABELS[role] : '';
  });
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly firebase: FirebaseService) {}

  async initialize(): Promise<void> {
    if (this.unsubscribe) return;
    try {
      const { auth, authSdk } = await this.firebase.getAuth();
      this.unsubscribe = authSdk.onAuthStateChanged(auth, async (user) => {
        this.user.set(user);
        this.role.set(null);
        this.profile.set(null);
        this.message.set('');
        if (!user) {
          this.state.set('signedOut');
          return;
        }
        try {
          const profile = await this.firebase.getUserProfile(user.uid);
          if (!profile?.activo || !['ADMINISTRADOR', 'ENCARGADO_ASISTENCIAS', 'ENTRENADOR'].includes(profile.rol)) {
            this.state.set('missingRole');
            return;
          }
          this.profile.set(profile);
          this.role.set(profile.rol);
          this.state.set('ready');
        } catch {
          this.state.set('error');
          this.message.set('No se pudo validar tu perfil. Revisa la conexión e inténtalo otra vez.');
        }
      }, () => {
        this.state.set('error');
        this.message.set('No se pudo conectar con Firebase Authentication.');
      });
    } catch {
      this.state.set('error');
      this.message.set('No se pudo iniciar Firebase Authentication.');
    }
  }

  async signIn(email: string, password: string): Promise<void> {
    this.message.set('');
    try {
      const { auth, authSdk } = await this.firebase.getAuth();
      await authSdk.signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      this.message.set(code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/invalid-email'
        ? 'Correo o contraseña incorrectos.'
        : code === 'auth/too-many-requests'
          ? 'Demasiados intentos. Espera unos minutos e inténtalo otra vez.'
          : 'No se pudo iniciar sesión. Comprueba tu conexión y los datos.');
    }
  }

  /** Envía el correo de Firebase para restablecer la contraseña. */
  async resetPassword(email: string): Promise<void> {
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      this.message.set('Escribe tu correo en el campo de arriba para enviarte el enlace de recuperación.');
      return;
    }
    try {
      const { auth, authSdk } = await this.firebase.getAuth();
      await authSdk.sendPasswordResetEmail(auth, value);
    } catch {
      // Por seguridad no se revela si el correo existe.
    }
    this.message.set('Si el correo está registrado, recibirás un enlace para crear una nueva contraseña.');
  }

  async signOut(): Promise<void> {
    const { auth, authSdk } = await this.firebase.getAuth();
    await authSdk.signOut(auth);
  }

  canAccess(path: string, role = this.role()): boolean {
    if (!role) return false;
    if (role === 'ADMINISTRADOR') return true;
    return ROLE_ROUTES[role].includes(path);
  }

  homeForRole(role = this.role()): string {
    return role === 'ENTRENADOR' ? '/entrenador' : '/administracion';
  }
}
