import {
  FORMATOS, recursoDe, firmar, idAleatorio, leerConfig, estaAbierta, origenPermitido,
} from './firma.js';

/**
 * Worker de la galería. Hoy hace una sola cosa: firmar subidas a Cloudinary.
 *
 *   POST /firma   { "tipo": "foto" | "video" | "audio" }
 *
 * Solo firma si config/galeria en Firestore está activa y la hora actual cae
 * dentro del rango que fijaron los novios. El secreto de Cloudinary vive solo
 * aquí (como secret de Cloudflare); el navegador nunca lo ve.
 *
 * Variables: ver worker/wrangler.toml. Secreto: CLOUDINARY_API_SECRET.
 */

const json = (cuerpo, estado, cabeceras) =>
  new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'content-type': 'application/json', ...cabeceras },
  });

async function leerConfigGaleria(env) {
  const url =
    `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}` +
    `/databases/(default)/documents/bodas/${env.BODA_ID}/config/galeria` +
    `?key=${encodeURIComponent(env.FIREBASE_API_KEY)}`;
  const r = await fetch(url, { headers: { accept: 'application/json' } });
  if (!r.ok) return null;
  return leerConfig(await r.json());
}

export default {
  async fetch(peticion, env) {
    const origen = peticion.headers.get('origin');
    const permitido = origenPermitido(origen, env.ALLOWED_ORIGINS);
    const cors = permitido
      ? {
          'access-control-allow-origin': origen,
          'access-control-allow-methods': 'POST, OPTIONS',
          'access-control-allow-headers': 'content-type',
          'access-control-max-age': '86400',
          vary: 'origin',
        }
      : { vary: 'origin' };

    if (peticion.method === 'OPTIONS') {
      return new Response(null, { status: permitido ? 204 : 403, headers: cors });
    }

    const { pathname } = new URL(peticion.url);
    if (peticion.method !== 'POST' || pathname !== '/firma') {
      return json({ error: 'no-encontrado' }, 404, cors);
    }
    if (!permitido) return json({ error: 'origen' }, 403, cors);

    let tipo;
    try {
      ({ tipo } = await peticion.json());
    } catch {
      return json({ error: 'cuerpo' }, 400, cors);
    }
    if (!Object.hasOwn(FORMATOS, tipo)) return json({ error: 'tipo' }, 400, cors);

    let config;
    try {
      config = await leerConfigGaleria(env);
    } catch {
      return json({ error: 'sin-configuracion' }, 502, cors);
    }
    if (!estaAbierta(config)) return json({ error: 'cerrada' }, 403, cors);

    const recurso = recursoDe(tipo);
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = `galeria/${env.BODA_ID}/${idAleatorio()}`;
    const allowedFormats = FORMATOS[tipo].join(',');

    const signature = await firmar(
      { allowed_formats: allowedFormats, public_id: publicId, timestamp },
      env.CLOUDINARY_API_SECRET,
    );

    return json(
      {
        url: `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/${recurso}/upload`,
        publicId,
        campos: {
          api_key: env.CLOUDINARY_API_KEY,
          timestamp,
          signature,
          public_id: publicId,
          allowed_formats: allowedFormats,
        },
      },
      200,
      cors,
    );
  },
};
