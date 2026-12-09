import { Injectable } from '@angular/core';
import type { FirebaseApp, FirebaseOptions } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { firebaseConfig, firebaseIsConfigured } from '../../environments/environment';
import type { UsuarioDoc } from './models';

export type FirestoreSdk = typeof import('firebase/firestore');
export interface FirestoreHandle { db: Firestore; fs: FirestoreSdk }

/**
 * Acceso de bajo nivel a Firebase. Los SDK se cargan de forma diferida para
 * que la pantalla inicial sea ligera. La lógica de cada área está en
 * AcademyService, EnrollmentService y AttendanceService.
 */
@Injectable({ providedIn: 'root' })
export class FirebaseService {
  readonly isConfigured = firebaseIsConfigured;
  private firestorePromise: Promise<FirestoreHandle> | null = null;
  private authPromise: Promise<{ auth: Auth; authSdk: typeof import('firebase/auth') }> | null = null;

  async getAuth(): Promise<{ auth: Auth; authSdk: typeof import('firebase/auth') }> {
    if (!firebaseIsConfigured) throw new Error('Firebase no está configurado.');
    this.authPromise ??= this.initializeAuth();
    return this.authPromise;
  }

  async firestore(): Promise<FirestoreHandle> {
    if (!firebaseIsConfigured) {
      throw new Error('Firebase aún no está configurado. Completa src/environments/environment.ts.');
    }
    this.firestorePromise ??= this.initializeFirestore();
    return this.firestorePromise;
  }

  async getUserProfile(uid: string): Promise<(UsuarioDoc & { uid: string }) | null> {
    const { db, fs } = await this.firestore();
    const profile = await fs.getDoc(fs.doc(db, 'usuarios', uid));
    return profile.exists() ? ({ uid: profile.id, ...profile.data() } as UsuarioDoc & { uid: string }) : null;
  }

  private async app(): Promise<FirebaseApp> {
    const appSdk = await import('firebase/app');
    return appSdk.getApps().length ? appSdk.getApp() : appSdk.initializeApp(firebaseConfig as FirebaseOptions);
  }

  private async initializeFirestore(): Promise<FirestoreHandle> {
    const [app, fs] = await Promise.all([this.app(), import('firebase/firestore')]);
    return { db: fs.getFirestore(app), fs };
  }

  private async initializeAuth(): Promise<{ auth: Auth; authSdk: typeof import('firebase/auth') }> {
    const [app, authSdk] = await Promise.all([this.app(), import('firebase/auth')]);
    return { auth: authSdk.getAuth(app), authSdk };
  }
}
