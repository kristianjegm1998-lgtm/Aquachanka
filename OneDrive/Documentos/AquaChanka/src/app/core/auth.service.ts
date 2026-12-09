import { Injectable, signal } from '@angular/core';
import type { User } from 'firebase/auth';
import type { UserRole, UsuarioDoc } from './models';
import { FirebaseService } from './firebase.service';

export type SessionState = 'loading' | 'signedOut' | 'ready' | 'missingRole' | 'error';

@Injectable({ providedIn: 'root' })
export class AuthService {
  readonly state = signal<SessionState>('loading');
  readonly user = signal<User | null>(null);
  readonly role = signal<UserRole | null>(null);
  readonly message = signal('');
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly firebase: FirebaseService) {}

  async initialize(): Promise<void> {
    if (this.unsubscribe) return;
    try {
      const { auth, authSdk } = await this.firebase.getAuth();
      this.unsubscribe = authSdk.onAuthStateChanged(auth, async (user) => {
        this.user.set(user);
        this.role.set(null);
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
      this.message.set(code === 'auth/invalid-credential' || code === 'auth/wrong-password'
        ? 'Correo o contraseña incorrectos.'
        : 'No se pudo iniciar sesión. Comprueba tu conexión y los datos.');
    }
  }

  async signOut(): Promise<void> {
    const { auth, authSdk } = await this.firebase.getAuth();
    await authSdk.signOut(auth);
  }

  canAccess(path: string, role = this.role()): boolean {
    if (!role) return false;
    if (role === 'ADMINISTRADOR') return true;
    if (role === 'ENCARGADO_ASISTENCIAS') return path === '/administracion' || path === '/entrenador';
    return path === '/entrenador';
  }

  homeForRole(role = this.role()): string {
    return role === 'ENTRENADOR' ? '/entrenador' : '/administracion';
  }
}
