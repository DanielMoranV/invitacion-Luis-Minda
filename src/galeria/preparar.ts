import { LIMITES, MB, type Tipo } from './config';

/** Error cuyo mensaje se puede mostrar tal cual al invitado. */
export class ErrorUsuario extends Error {}

const EXTENSIONES: Record<string, Tipo> = {
  jpg: 'foto', jpeg: 'foto', png: 'foto', webp: 'foto', heic: 'foto', heif: 'foto',
  mp4: 'video', mov: 'video', webm: 'video', '3gp': 'video',
  mp3: 'audio', m4a: 'audio', wav: 'audio', aac: 'audio', ogg: 'audio',
};

export function detectarTipo(archivo: File): Tipo | null {
  // HEIC suele llegar sin tipo MIME, así que la extensión manda si el tipo no basta.
  const [grupo] = archivo.type.split('/');
  if (grupo === 'image') return 'foto';
  if (grupo === 'video') return 'video';
  if (grupo === 'audio') return 'audio';
  const ext = archivo.name.split('.').pop()?.toLowerCase() ?? '';
  return EXTENSIONES[ext] ?? null;
}

const enMB = (bytes: number) => Math.round(bytes / MB);

/** Segundos de un audio o video, o null si el navegador no logra leerlo. */
function duracionDe(archivo: File, etiqueta: 'video' | 'audio'): Promise<number | null> {
  return new Promise((resolver) => {
    const url = URL.createObjectURL(archivo);
    const medio = document.createElement(etiqueta);
    const terminar = (valor: number | null) => {
      clearTimeout(plazo);
      medio.removeAttribute('src');
      medio.load();
      URL.revokeObjectURL(url);
      resolver(valor);
    };
    const plazo = setTimeout(() => terminar(null), 6000);
    medio.preload = 'metadata';
    medio.onloadedmetadata = () =>
      terminar(Number.isFinite(medio.duration) ? medio.duration : null);
    medio.onerror = () => terminar(null);
    medio.src = url;
  });
}

export interface Preparado {
  tipo: Tipo;
  blob: Blob;
  nombreArchivo: string;
}

/** Reduce la foto a 2.000 px y JPEG. Si el navegador no la sabe leer (HEIC fuera de Safari), sube la original. */
async function reducirFoto(archivo: File): Promise<Blob> {
  const { ladoMax, calidad, origenBytes } = LIMITES.foto;
  let imagen: ImageBitmap;
  try {
    imagen = await createImageBitmap(archivo);
  } catch {
    return archivo;
  }
  const escala = Math.min(1, ladoMax / Math.max(imagen.width, imagen.height));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.round(imagen.width * escala);
  lienzo.height = Math.round(imagen.height * escala);
  lienzo.getContext('2d')?.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  imagen.close();

  const reducida = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, 'image/jpeg', calidad));
  if (!reducida) return archivo;
  // Una foto pequeña ya optimizada puede pesar más al recomprimirla: se queda la original.
  return reducida.size < archivo.size || archivo.size > origenBytes ? reducida : archivo;
}

/** Valida contra los límites y deja el archivo listo para subir. */
export async function preparar(archivo: File): Promise<Preparado> {
  const tipo = detectarTipo(archivo);
  if (!tipo) throw new ErrorUsuario('Este tipo de archivo no se puede subir.');

  if (tipo === 'foto') {
    if (archivo.size > LIMITES.foto.origenBytes) {
      throw new ErrorUsuario(`La foto pesa más de ${enMB(LIMITES.foto.origenBytes)} MB.`);
    }
    const blob = await reducirFoto(archivo);
    const base = archivo.name.replace(/\.[^.]+$/, '') || 'foto';
    const nombreArchivo = blob === archivo ? archivo.name : `${base}.jpg`;
    return { tipo, blob, nombreArchivo };
  }

  const limite = LIMITES[tipo];
  if (archivo.size > limite.bytes) {
    throw new ErrorUsuario(`El ${tipo} pesa más de ${enMB(limite.bytes)} MB.`);
  }
  const segundos = await duracionDe(archivo, tipo);
  if (segundos !== null && segundos > limite.segundos + 1) {
    const dura = limite.segundos >= 120 ? `${limite.segundos / 60} min` : `${limite.segundos} s`;
    throw new ErrorUsuario(`El ${tipo} dura más de ${dura}.`);
  }
  return { tipo, blob: archivo, nombreArchivo: archivo.name };
}
