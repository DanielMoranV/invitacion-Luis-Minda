#!/usr/bin/env node
// Pruebas de la lógica pura del worker. Uso: node worker/prueba.mjs
import assert from 'node:assert/strict';
import worker from './src/index.js';
import {
  FORMATOS, recursoDe, firmar, idAleatorio, leerConfig, estaAbierta, origenPermitido,
} from './src/firma.js';

let pasadas = 0;
const prueba = async (nombre, fn) => {
  await fn();
  pasadas++;
  console.log(`  ✔ ${nombre}`);
};

await prueba('la firma coincide con el ejemplo de la documentación de Cloudinary', async () => {
  const f = await firmar(
    { eager: 'w_400,h_300,c_pad|w_260,h_200,c_crop', public_id: 'sample_image', timestamp: '1315060510' },
    'abcd',
  );
  assert.equal(f, 'bfd09f95f331f558cbd1320e67aa8d488770583e');
});

await prueba('la firma no depende del orden en que se pasen los parámetros', async () => {
  const a = await firmar({ b: 1, a: 2 }, 's');
  const b = await firmar({ a: 2, b: 1 }, 's');
  assert.equal(a, b);
});

await prueba('el audio y el video van como recurso `video`; la foto como `image`', () => {
  assert.equal(recursoDe('foto'), 'image');
  assert.equal(recursoDe('video'), 'video');
  assert.equal(recursoDe('audio'), 'video');
});

await prueba('ningún formato ejecutable ni documento está permitido', () => {
  const todos = Object.values(FORMATOS).flat();
  for (const malo of ['svg', 'html', 'js', 'exe', 'pdf', 'zip', 'gif']) {
    assert.ok(!todos.includes(malo), malo);
  }
});

await prueba('los identificadores son hexadecimales de 16 caracteres y no se repiten', () => {
  const ids = new Set(Array.from({ length: 200 }, idAleatorio));
  assert.equal(ids.size, 200);
  for (const id of ids) assert.match(id, /^[0-9a-f]{16}$/);
});

const doc = (activa, desde, hasta) => ({
  fields: {
    activa: { booleanValue: activa },
    desde: { timestampValue: desde },
    hasta: { timestampValue: hasta },
  },
});

await prueba('lee la configuración de Firestore y respeta el rango', () => {
  const c = leerConfig(doc(true, '2027-01-30T00:00:00Z', '2027-01-31T12:00:00Z'));
  assert.ok(estaAbierta(c, Date.parse('2027-01-30T20:00:00Z')));
  assert.ok(!estaAbierta(c, Date.parse('2027-01-29T20:00:00Z')));
  assert.ok(!estaAbierta(c, Date.parse('2027-02-01T00:00:00Z')));
});

await prueba('apagada, mal formada o ausente cuenta como cerrada', () => {
  assert.equal(leerConfig(doc(false, '2027-01-30T00:00:00Z', '2027-01-31T00:00:00Z')), null);
  assert.equal(leerConfig({ fields: {} }), null);
  assert.equal(leerConfig({ fields: { activa: { booleanValue: true } } }), null);
  assert.equal(leerConfig(undefined), null);
  assert.ok(!estaAbierta(null));
});

await prueba('solo acepta los orígenes de la lista', () => {
  const lista = 'https://a.web.app, http://localhost:4321';
  assert.ok(origenPermitido('https://a.web.app', lista));
  assert.ok(origenPermitido('http://localhost:4321', lista));
  assert.ok(!origenPermitido('https://a.web.app.malo.com', lista));
  assert.ok(!origenPermitido(null, lista));
  assert.ok(!origenPermitido('https://a.web.app', ''));
});

// ── Flujo completo del worker con Firestore simulado ─────────────────────
const env = {
  BODA_ID: 'luis-minda',
  FIREBASE_PROJECT_ID: 'p',
  FIREBASE_API_KEY: 'k',
  CLOUDINARY_CLOUD_NAME: 'nube',
  CLOUDINARY_API_KEY: '123',
  CLOUDINARY_API_SECRET: 'secreto',
  ALLOWED_ORIGINS: 'https://sitio.test',
};
const pedir = (cuerpo, origen = 'https://sitio.test', metodo = 'POST', ruta = '/firma') =>
  worker.fetch(
    new Request(`https://w.test${ruta}`, {
      method: metodo,
      headers: { 'content-type': 'application/json', ...(origen ? { origin: origen } : {}) },
      body: metodo === 'POST' ? JSON.stringify(cuerpo) : undefined,
    }),
    env,
  );
const firestoreCon = (respuesta) => {
  globalThis.fetch = async (url) => {
    assert.ok(String(url).includes('/bodas/luis-minda/config/galeria'));
    return new Response(JSON.stringify(respuesta), { status: respuesta ? 200 : 404 });
  };
};
const ahora = Date.now();
const abierta = doc(true, new Date(ahora - 3600e3).toISOString(), new Date(ahora + 3600e3).toISOString());

await prueba('con la galería abierta devuelve una firma válida para el tipo pedido', async () => {
  firestoreCon(abierta);
  const r = await pedir({ tipo: 'video' });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://sitio.test');
  const d = await r.json();
  assert.equal(d.url, 'https://api.cloudinary.com/v1_1/nube/video/upload');
  assert.match(d.publicId, /^galeria\/luis-minda\/[0-9a-f]{16}$/);
  assert.equal(d.campos.allowed_formats, 'mp4,mov,webm,3gp');
  assert.ok(!JSON.stringify(d).includes('secreto'));
  const esperada = await firmar(
    { allowed_formats: d.campos.allowed_formats, public_id: d.publicId, timestamp: d.campos.timestamp },
    'secreto',
  );
  assert.equal(d.campos.signature, esperada);
});

await prueba('las fotos van al recurso `image`', async () => {
  firestoreCon(abierta);
  const d = await (await pedir({ tipo: 'foto' })).json();
  assert.equal(d.url, 'https://api.cloudinary.com/v1_1/nube/image/upload');
});

await prueba('cerrada: 403 y sin firma', async () => {
  firestoreCon(doc(false, new Date(ahora - 3600e3).toISOString(), new Date(ahora + 3600e3).toISOString()));
  const r = await pedir({ tipo: 'foto' });
  assert.equal(r.status, 403);
  assert.equal((await r.json()).error, 'cerrada');
});

await prueba('fuera del rango: 403', async () => {
  firestoreCon(doc(true, new Date(ahora + 3600e3).toISOString(), new Date(ahora + 7200e3).toISOString()));
  assert.equal((await pedir({ tipo: 'foto' })).status, 403);
});

await prueba('sin documento de configuración: 403', async () => {
  firestoreCon(null);
  assert.equal((await pedir({ tipo: 'foto' })).status, 403);
});

await prueba('origen no permitido: 403 y sin cabeceras CORS', async () => {
  firestoreCon(abierta);
  const r = await pedir({ tipo: 'foto' }, 'https://malo.test');
  assert.equal(r.status, 403);
  assert.equal(r.headers.get('access-control-allow-origin'), null);
});

await prueba('tipo inválido, cuerpo roto y ruta desconocida', async () => {
  firestoreCon(abierta);
  assert.equal((await pedir({ tipo: 'documento' })).status, 400);
  assert.equal((await pedir({ tipo: 'constructor' })).status, 400);
  const rota = await worker.fetch(
    new Request('https://w.test/firma', { method: 'POST', headers: { origin: 'https://sitio.test' }, body: '{' }),
    env,
  );
  assert.equal(rota.status, 400);
  assert.equal((await pedir({}, 'https://sitio.test', 'POST', '/otra')).status, 404);
});

await prueba('el preflight CORS responde 204 solo al origen permitido', async () => {
  const bueno = await worker.fetch(
    new Request('https://w.test/firma', { method: 'OPTIONS', headers: { origin: 'https://sitio.test' } }), env);
  const malo = await worker.fetch(
    new Request('https://w.test/firma', { method: 'OPTIONS', headers: { origin: 'https://malo.test' } }), env);
  assert.equal(bueno.status, 204);
  assert.equal(malo.status, 403);
});

console.log(`\n  ${pasadas} pruebas pasadas\n`);
