import type { FirebaseOptions } from 'firebase/app';

// Configuración web del proyecto Firebase "aquachanka-a5056".
// No contiene claves privadas: la seguridad de los datos la dan las reglas de firestore.rules.
export const firebaseConfig: FirebaseOptions = {
  apiKey: 'AIzaSyDkjgUDWYcLZc4A8vuozRw8koM0h8fxxrE',
  authDomain: 'aquachanka-a5056.firebaseapp.com',
  projectId: 'aquachanka-a5056',
  storageBucket: 'aquachanka-a5056.firebasestorage.app',
  messagingSenderId: '608157768963',
  appId: '1:608157768963:web:1abefe7b648fb2ae645d36',
};

export const firebaseIsConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId,
);
