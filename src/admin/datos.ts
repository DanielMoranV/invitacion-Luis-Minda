import {
  collection, doc, onSnapshot, orderBy, query,
  setDoc, updateDoc, deleteDoc, serverTimestamp, writeBatch, Timestamp,
} from 'firebase/firestore';
import { obtenerDb, BODA_ID } from './firebase';
import evento from '../content/evento.json';

export type Estado = 'pendiente' | 'confirmado' | 'declinado';

/** Tope de pases por defecto cuando el invitado no trae uno propio. */
export const PASES_POR_DEFECTO = evento.invitadoPorDefecto.pases;

export interface CuentaBancaria {
  titular: string;
  banco: string;
  cuenta: string;
  cci: string;
}

export interface CuentasBancarias {
  novia: CuentaBancaria;
  novio: CuentaBancaria;
  gruposHabilitados: string[];
}

export const CUENTAS_POR_DEFECTO: CuentasBancarias = (evento as any).cuentasBancarias ?? {
  novia: {
    titular: 'Minda Loren',
    banco: 'BCP Soles',
    cuenta: '47503534419078',
    cci: '00247510353441907825',
  },
  novio: {
    titular: 'Luis Ángel',
    banco: 'BCP Soles',
    cuenta: '47572217761090',
    cci: '00247517221776109022',
  },
  gruposHabilitados: [],
};

export interface Invitado {
  slug: string;
  nombre: string;
  grupo: string | null;
  telefono: string | null;
  estado: Estado;
  asistentes: number | null;
  pases: number;
  dieta: string | null;
  nombreConfirmado: string | null;
  confirmadoEn: Date | null;
  enviadoEn: Date | null;
  envios: number;
  recordadoEn: Date | null;
  recordatorios: number;
  conRegalo: boolean | null;
}

export interface NuevoInvitado {
  nombre: string;
  grupo?: string | null;
  telefono?: string | null;
  pases?: number;
  conRegalo?: boolean | null;
}

/** Deja el número de pases dentro del rango que aceptan las reglas de Firestore. */
const acotarPases = (n: number) => Math.min(Math.max(Math.round(n) || PASES_POR_DEFECTO, 1), 20);

const coleccion = () => collection(obtenerDb(), 'bodas', BODA_ID, 'invitados');
const documento = (slug: string) => doc(obtenerDb(), 'bodas', BODA_ID, 'invitados', slug);

const fecha = (v: unknown): Date | null => (v instanceof Timestamp ? v.toDate() : null);

function aInvitado(id: string, d: Record<string, any>): Invitado {
  return {
    slug: id,
    nombre: String(d.nombre ?? ''),
    grupo: d.grupo ?? null,
    telefono: d.telefono ?? null,
    estado: (d.estado ?? 'pendiente') as Estado,
    asistentes: d.asistentes ?? null,
    pases: Number(d.pases ?? PASES_POR_DEFECTO),
    dieta: d.dieta ?? null,
    nombreConfirmado: d.nombreConfirmado ?? null,
    confirmadoEn: fecha(d.confirmadoEn),
    enviadoEn: fecha(d.enviadoEn),
    // Los documentos creados antes de existir el campo no lo tienen.
    envios: Number(d.envios ?? 0),
    recordadoEn: fecha(d.recordadoEn),
    recordatorios: Number(d.recordatorios ?? 0),
    conRegalo: typeof d.conRegalo === 'boolean' ? d.conRegalo : null,
  };
}

/** Suscripción en vivo a la lista completa. Devuelve la función para cancelar. */
export function escucharInvitados(
  alCambiar: (lista: Invitado[]) => void,
  alFallar: (e: Error) => void,
) {
  return onSnapshot(
    query(coleccion(), orderBy('nombre')),
    (snap) => alCambiar(snap.docs.map((d) => aInvitado(d.id, d.data()))),
    alFallar,
  );
}

const ALFABETO = 'abcdefghijkmnpqrstuvwxyz23456789'; // sin l/o/0/1

export function generarSlug(nombre: string): string {
  const base =
    nombre
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'invitado';
  let sufijo = '';
  for (let i = 0; i < 4; i++) sufijo += ALFABETO[Math.floor(Math.random() * ALFABETO.length)];
  return `${base}-${sufijo}`;
}

function documentoNuevo(g: NuevoInvitado) {
  const doc: Record<string, any> = {
    nombre: g.nombre.trim().slice(0, 120),
    grupo: g.grupo?.trim() || null,
    telefono: g.telefono?.trim() || null,
    estado: 'pendiente' as const,
    asistentes: null,
    pases: acotarPases(g.pases ?? PASES_POR_DEFECTO),
    enviadoEn: null,
    envios: 0,
    creadoEn: serverTimestamp(),
  };
  if (typeof g.conRegalo === 'boolean') {
    doc.conRegalo = g.conRegalo;
  }
  return doc;
}

/**
 * Alta de un invitado. No hace falta comprobar antes si el slug existe:
 * Firestore rechaza un `create` sobre un documento ya presente, así que
 * basta reintentar con otro sufijo.
 */
export async function crearInvitado(g: NuevoInvitado): Promise<string> {
  const datos = documentoNuevo(g);
  for (let intento = 0; intento < 5; intento++) {
    const slug = generarSlug(g.nombre);
    try {
      // `setDoc` sin merge sobre un doc inexistente = create.
      await setDoc(documento(slug), datos);
      return slug;
    } catch (e) {
      if (intento === 4) throw e;
    }
  }
  throw new Error('No se pudo generar un enlace único');
}

/** Alta en lote, para la importación. Firestore admite 500 por lote. */
export async function crearInvitadosEnLote(lista: NuevoInvitado[]): Promise<string[]> {
  const db = obtenerDb();
  const slugs: string[] = [];
  for (let i = 0; i < lista.length; i += 400) {
    const trozo = lista.slice(i, i + 400);
    const lote = writeBatch(db);
    for (const g of trozo) {
      const slug = generarSlug(g.nombre);
      slugs.push(slug);
      lote.set(documento(slug), documentoNuevo(g));
    }
    await lote.commit();
  }
  return slugs;
}

/**
 * Traduce un fallo al guardar en un aviso claro para quien usa el panel.
 * No expone códigos ni detalles internos: solo dice qué pasó y qué hacer.
 */
export function avisoAlGuardar(e: unknown): string {
  switch ((e as { code?: string })?.code) {
    case 'permission-denied':
    case 'unauthenticated':
      return 'Hubo un problema con tu sesión. Cierra sesión, vuelve a entrar e inténtalo otra vez.';
    case 'unavailable':
    case 'deadline-exceeded':
    case 'cancelled':
      return 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.';
    case 'resource-exhausted':
      return 'El servidor está ocupado ahora mismo. Espera unos segundos e inténtalo de nuevo.';
    default:
      return 'No se pudo guardar. Inténtalo de nuevo en unos segundos.';
  }
}

export async function editarInvitado(
  slug: string,
  cambios: Partial<Pick<Invitado, 'nombre' | 'grupo' | 'telefono' | 'pases' | 'conRegalo'>>,
) {
  await updateDoc(documento(slug), cambios);
}

export async function borrarInvitado(slug: string) {
  await deleteDoc(documento(slug));
}

/** Marca que se abrió WhatsApp para este invitado. Suma al contador. */
export async function marcarEnviado(inv: Invitado) {
  await updateDoc(documento(inv.slug), {
    enviadoEn: serverTimestamp(),
    envios: inv.envios + 1,
  });
}

/** Deshace la marca: abrieron WhatsApp pero no llegaron a enviar. */
export async function desmarcarEnviado(slug: string) {
  await updateDoc(documento(slug), { enviadoEn: null, envios: 0 });
}

/** Marca que se abrió WhatsApp con el recordatorio. Suma al contador. */
export async function marcarRecordado(inv: Invitado) {
  await updateDoc(documento(inv.slug), {
    recordadoEn: serverTimestamp(),
    recordatorios: inv.recordatorios + 1,
  });
}

/** Deshace la marca del último recordatorio: abrieron WhatsApp pero no lo enviaron. */
export async function desmarcarRecordado(inv: Invitado) {
  await updateDoc(documento(inv.slug), {
    recordadoEn: null,
    recordatorios: Math.max(inv.recordatorios - 1, 0),
  });
}

/** Confirmación registrada a mano, por quien avisó de viva voz. */
export async function confirmarAMano(slug: string, estado: Estado, asistentes: number) {
  await updateDoc(documento(slug), {
    estado,
    asistentes: estado === 'confirmado' ? asistentes : 0,
    confirmadoEn: serverTimestamp(),
  });
}

/** Cierre de lista: marca como "no asiste" a varios pendientes de una vez. */
export async function declinarEnLote(slugs: string[]) {
  const db = obtenerDb();
  for (let i = 0; i < slugs.length; i += 400) {
    const lote = writeBatch(db);
    for (const slug of slugs.slice(i, i + 400)) {
      lote.update(documento(slug), {
        estado: 'declinado',
        asistentes: 0,
        confirmadoEn: serverTimestamp(),
      });
    }
    await lote.commit();
  }
}

export async function volverAPendiente(slug: string) {
  await updateDoc(documento(slug), {
    estado: 'pendiente',
    asistentes: null,
    confirmadoEn: null,
  });
}

const docBoda = () => doc(obtenerDb(), 'bodas', BODA_ID);

/** Escucha en tiempo real la configuración de cuentas bancarias de la boda. */
export function escucharCuentas(
  alActualizar: (c: CuentasBancarias) => void,
  alFallar?: (e: Error) => void,
) {
  return onSnapshot(
    docBoda(),
    (snap) => {
      const data = snap.data();
      if (data?.cuentasBancarias) {
        alActualizar({
          novia: { ...CUENTAS_POR_DEFECTO.novia, ...(data.cuentasBancarias.novia ?? {}) },
          novio: { ...CUENTAS_POR_DEFECTO.novio, ...(data.cuentasBancarias.novio ?? {}) },
          gruposHabilitados: Array.isArray(data.cuentasBancarias.gruposHabilitados)
            ? data.cuentasBancarias.gruposHabilitados
            : CUENTAS_POR_DEFECTO.gruposHabilitados,
        });
      } else {
        alActualizar(CUENTAS_POR_DEFECTO);
      }
    },
    (e) => {
      console.error('Error al cargar cuentas:', e);
      if (alFallar) alFallar(e);
    },
  );
}

/** Guarda la configuración de cuentas bancarias y grupos habilitados en Firestore. */
export async function guardarCuentas(cuentas: CuentasBancarias) {
  await setDoc(docBoda(), { cuentasBancarias: cuentas }, { merge: true });
  try {
    await setDoc(doc(obtenerDb(), 'bodas', BODA_ID, 'config', 'cuentas'), cuentas, { merge: true });
  } catch (err) {
    console.error('Error al guardar en config/cuentas:', err);
  }
}

/** Activa o desactiva individualmente las cuentas para un invitado. */
export async function alternarRegaloInvitado(slug: string, conRegalo: boolean) {
  await updateDoc(documento(slug), { conRegalo });
}

/** Determina si a un invitado le corresponde recibir las cuentas en su mensaje. */
export function debeIncluirCuentas(inv: Invitado, cuentas: CuentasBancarias): boolean {
  if (typeof inv.conRegalo === 'boolean') return inv.conRegalo;
  if (inv.grupo && cuentas.gruposHabilitados.includes(inv.grupo)) return true;
  return false;
}
