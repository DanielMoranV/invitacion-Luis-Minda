import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { BODA_ID, INTENTOS, URL_WORKER, type Tipo } from './config';
import { obtenerDb } from './firebase';
import { ErrorUsuario } from './preparar';

interface Firma {
  url: string;
  campos: Record<string, string | number>;
}

interface RespuestaNube {
  public_id: string;
  format: string;
  bytes: number;
  width?: number;
  height?: number;
  duration?: number;
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function pedirFirma(tipo: Tipo): Promise<Firma> {
  if (!URL_WORKER) throw new ErrorUsuario('La galería todavía no está configurada.');
  let r: Response;
  try {
    r = await fetch(`${URL_WORKER}/firma`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tipo }),
    });
  } catch {
    throw new Error('red');
  }
  if (r.status === 403) throw new ErrorUsuario('Las subidas están cerradas en este momento.');
  if (!r.ok) throw new Error('firma');
  return r.json();
}

function enviarANube(firma: Firma, blob: Blob, nombreArchivo: string, alProgreso: (f: number) => void) {
  return new Promise<RespuestaNube>((resolver, rechazar) => {
    const datos = new FormData();
    for (const [k, v] of Object.entries(firma.campos)) datos.append(k, String(v));
    datos.append('file', blob, nombreArchivo);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', firma.url);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) alProgreso(e.loaded / e.total);
    };
    xhr.onerror = () => rechazar(new Error('red'));
    xhr.ontimeout = () => rechazar(new Error('red'));
    xhr.onload = () => {
      if (xhr.status === 200) return resolver(JSON.parse(xhr.responseText));
      // 4xx son errores del archivo: reintentar no lo arregla.
      if (xhr.status >= 400 && xhr.status < 500) {
        return rechazar(new ErrorUsuario('Ese archivo no fue aceptado. Prueba con otro.'));
      }
      rechazar(new Error('nube'));
    };
    xhr.send(datos);
  });
}

/** Deja constancia en Firestore; es lo que hace aparecer el archivo en vivo en todos los teléfonos. */
async function registrar(r: RespuestaNube, tipo: Tipo, nombre: string) {
  const dato: Record<string, unknown> = {
    publicId: r.public_id,
    tipo,
    formato: r.format,
    bytes: Math.round(r.bytes),
    creadoEn: serverTimestamp(),
  };
  if (nombre) dato.nombre = nombre.slice(0, 60);
  if (Number.isInteger(r.width)) dato.ancho = r.width;
  if (Number.isInteger(r.height)) dato.alto = r.height;
  if (typeof r.duration === 'number') dato.duracion = r.duration;
  try {
    await addDoc(collection(obtenerDb(), 'bodas', BODA_ID, 'galeria'), dato);
  } catch {
    throw new ErrorUsuario('Se subió, pero no pudimos publicarlo. Las subidas pueden haberse cerrado.');
  }
}

/** Sube un archivo, con reintentos si falla la conexión. */
export async function subir(
  tipo: Tipo,
  blob: Blob,
  nombreArchivo: string,
  nombre: string,
  alProgreso: (fraccion: number) => void,
) {
  let respuesta: RespuestaNube | null = null;
  for (let intento = 1; !respuesta; intento++) {
    try {
      alProgreso(0);
      respuesta = await enviarANube(await pedirFirma(tipo), blob, nombreArchivo, alProgreso);
    } catch (e) {
      if (e instanceof ErrorUsuario || intento >= INTENTOS) {
        throw e instanceof ErrorUsuario ? e : new ErrorUsuario('Sin conexión estable. Toca "Reintentar".');
      }
      await esperar(1500 * intento);
    }
  }
  await registrar(respuesta, tipo, nombre);
}
