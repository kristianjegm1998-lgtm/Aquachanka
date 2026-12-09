import type { FirebaseOptions } from 'firebase/app';

// Completa estos datos con la configuración web de Firebase cuando creemos el proyecto.
// La configuración web no contiene la clave privada de administración.
export const firebaseConfig: FirebaseOptions = {
  apiKey: 'AIzaSyBKFzp7c8E5FS58ytixbxTnGdwMmxNYR0A',
  authDomain: 'aquachanka.firebaseapp.com',
  projectId: 'aquachanka',
  storageBucket: 'aquachanka.firebasestorage.app',
  messagingSenderId: '422413079812',
  appId: '1:422413079812:web:1eee1f895b0b930c632c51',
  measurementId: 'G-C3734KQ3E6',
};

export const firebaseIsConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId,
);
