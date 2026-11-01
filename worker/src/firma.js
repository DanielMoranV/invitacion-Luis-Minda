/**
 * Lógica pura del worker de la galería: sin acceso a la red ni al entorno,
 * para poder probarla con `node worker/prueba.mjs`.
 */

/** Formatos que acepta cada tipo; Cloudinary rechaza cualquier otro. */
export const FORMATOS = {
  foto: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'],
  video: ['mp4', 'mov', 'webm', '3gp'],
  audio: ['mp3', 'm4a', 'wav', 'aac', 'ogg'],
};

/** Cloudinary guarda el audio bajo el tipo de recurso `video`. */
export const recursoDe = (tipo) => (tipo === 'foto' ? 'image' : 'video');

const hex = (buffer) =>
  Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Firma de Cloudinary: SHA-1 de los parámetros ordenados alfabéticamente
 * (`clave=valor` unidos con `&`) seguidos del secreto, sin separador.
 */
export async function firmar(parametros, secreto) {
  const cadena = Object.keys(parametros)
    .sort()
    .map((k) => `${k}=${parametros[k]}`)
    .join('&');
  const resumen = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(cadena + secreto));
  return hex(resumen);
}

/** Identificador aleatorio de 16 caracteres, solo letras y números. */
export function idAleatorio() {
  return hex(crypto.getRandomValues(new Uint8Array(8)));
}

/**
 * Interpreta el documento config/galeria que devuelve la API REST de
 * Firestore. Cualquier forma inesperada se trata como "cerrada".
 */
export function leerConfig(documento) {
  const f = documento?.fields;
  if (!f) return null;
  const desde = Date.parse(f.desde?.timestampValue ?? '');
  const hasta = Date.parse(f.hasta?.timestampValue ?? '');
  if (f.activa?.booleanValue !== true || Number.isNaN(desde) || Number.isNaN(hasta)) return null;
  return { desde, hasta };
}

export const estaAbierta = (config, ahora = Date.now()) =>
  !!config && ahora >= config.desde && ahora <= config.hasta;

/** Orígenes permitidos: lista separada por comas en ALLOWED_ORIGINS. */
export function origenPermitido(origen, lista) {
  if (!origen) return false;
  return String(lista ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean)
    .includes(origen);
}
