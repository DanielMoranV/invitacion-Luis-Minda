import { initializeApp, getApps } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator, type Firestore } from 'firebase/firestore';

/**
 * Firestore para la página pública de la galería. Aquí sí se usa el SDK:
 * la vista en vivo necesita listeners en tiempo real. Solo se descarga en
 * /galeria; la invitación sigue sin él.
 */
let db: Firestore | null = null;

export function obtenerDb(): Firestore {
  if (db) return db;
  const app =
    getApps()[0] ??
    initializeApp({
      apiKey: import.meta.env.PUBLIC_FIREBASE_API_KEY,
      projectId: import.meta.env.PUBLIC_FIREBASE_PROJECT_ID,
    });
  db = getFirestore(app);

  const emulador = import.meta.env.PUBLIC_FIRESTORE_EMULATOR;
  if (emulador) {
    const [host, puerto] = String(emulador).split(':');
    connectFirestoreEmulator(db, host, Number(puerto));
  }
  return db;
}
