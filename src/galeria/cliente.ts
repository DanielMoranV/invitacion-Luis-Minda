import {
  collection, doc, getDocs, limit, onSnapshot, orderBy, query, startAfter, where,
  type DocumentData, type QueryDocumentSnapshot, type Timestamp,
} from 'firebase/firestore';
import { BODA_ID, PAGINA, URL_WORKER, type Tipo } from './config';
import { obtenerDb } from './firebase';
import { audioUrl, fotoGrande, miniatura, videoPoster, videoUrl, type Archivo } from './nube';
import { ErrorUsuario, preparar } from './preparar';
import { subir } from './subir';

/**
 * Cliente de /galeria: estado de las subidas, cola de envío, mosaico en vivo y visor.
 *
 * Lecturas de Firestore (plan gratis: 50.000 al día): se piden los últimos 40
 * una sola vez y después solo se escuchan los archivos NUEVOS, así que cada
 * archivo subido cuesta una lectura por teléfono conectado, no un recuento.
 */

const q = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const raiz = document.querySelector('[data-galeria]');
if (!raiz) throw new Error('galeria: falta el contenedor');

const db = obtenerDb();
const cfg = doc(db, 'bodas', BODA_ID, 'config', 'galeria');
const coleccion = collection(db, 'bodas', BODA_ID, 'galeria');

const elEstado = q<HTMLElement>('[data-estado]');
const elSubir = q<HTMLElement>('[data-subir]');
const elCola = q<HTMLElement>('[data-cola]');
const elNombre = q<HTMLInputElement>('[data-nombre]');
const elMosaico = q<HTMLElement>('[data-mosaico]');
const elVacio = q<HTMLElement>('[data-vacio]');
const elMas = q<HTMLButtonElement>('[data-mas]');

/* ── Estado de las subidas (config/galeria) ────────────────────────── */

interface Config { activa: boolean; desde: number; hasta: number }
let config: Config | null | undefined; // undefined = aún no llegó

const aMs = (t: unknown) => (t && typeof (t as Timestamp).toMillis === 'function' ? (t as Timestamp).toMillis() : NaN);

const fechaLarga = new Intl.DateTimeFormat('es-PE', {
  weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit',
});

function pintarEstado() {
  let texto: string;
  let tono: 'abierta' | 'cerrada' | '' = '';
  let abierta = false;

  if (config === undefined) {
    texto = 'Conectando…';
  } else if (!URL_WORKER) {
    texto = 'La galería todavía no está configurada.';
  } else if (config === null || !config.activa) {
    texto = 'Las subidas están cerradas. Puedes ver los recuerdos de todos.';
    tono = 'cerrada';
  } else if (Date.now() < config.desde) {
    texto = `Las subidas se abren el ${fechaLarga.format(config.desde)}.`;
  } else if (Date.now() > config.hasta) {
    texto = 'Las subidas ya cerraron. ¡Gracias por compartir! Puedes ver los recuerdos de todos.';
    tono = 'cerrada';
  } else {
    texto = 'Las subidas están abiertas. ¡Comparte tus recuerdos!';
    tono = 'abierta';
    abierta = true;
  }
  elEstado.textContent = texto;
  elEstado.dataset.tono = tono;
  elSubir.hidden = !abierta;
}

onSnapshot(
  cfg,
  (s) => {
    const d = s.data();
    config = d ? { activa: d.activa === true, desde: aMs(d.desde), hasta: aMs(d.hasta) } : null;
    pintarEstado();
  },
  () => {
    config = null;
    pintarEstado();
  },
);
// Si el reloj cruza el inicio o el fin del rango con la página abierta.
setInterval(pintarEstado, 30_000);

/* ── Mosaico en vivo ───────────────────────────────────────────────── */

const archivos = new Map<string, Archivo>();
const celdas = new Map<string, HTMLElement>();
let cargado = false;

function aArchivo(d: QueryDocumentSnapshot<DocumentData>): Archivo {
  const x = d.data({ serverTimestamps: 'estimate' });
  return {
    id: d.id,
    publicId: x.publicId,
    tipo: x.tipo,
    formato: x.formato,
    nombre: x.nombre ?? null,
    creadoEn: aMs(x.creadoEn) || Date.now(),
  };
}

const orden = () => [...archivos.values()].sort((a, b) => b.creadoEn - a.creadoEn);

function crearCelda(a: Archivo, nueva: boolean): HTMLElement {
  const li = document.createElement('li');
  li.className = 'gv__celda' + (nueva ? ' gv__celda--nueva' : '');
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.className = 'gv__abrir';
  boton.dataset.id = a.id;
  const quien = a.nombre ? ` de ${a.nombre}` : '';
  boton.setAttribute('aria-label', `Abrir ${a.tipo}${quien}`);

  if (a.tipo === 'audio') {
    boton.innerHTML = '<span class="gv__sonido"><span aria-hidden="true">♪</span><small>AUDIO</small></span>';
  } else {
    const img = document.createElement('img');
    img.className = 'gv__miniatura';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = '';
    img.src = miniatura(a);
    boton.append(img);
    if (a.tipo === 'video') {
      const marca = document.createElement('span');
      marca.className = 'gv__marca';
      marca.textContent = '▶ VIDEO';
      boton.append(marca);
    }
  }
  li.append(boton);
  return li;
}

function pintarMosaico() {
  const lista = orden();
  const vigentes = new Set(lista.map((a) => a.id));
  for (const [id, el] of celdas) {
    if (!vigentes.has(id)) {
      el.remove();
      celdas.delete(id);
    }
  }
  lista.forEach((a, i) => {
    let el = celdas.get(a.id);
    if (!el) {
      el = crearCelda(a, cargado);
      celdas.set(a.id, el);
    }
    // Solo se mueve lo que no está ya en su sitio: evita reiniciar videos y parpadeos.
    if (elMosaico.children[i] !== el) elMosaico.insertBefore(el, elMosaico.children[i] ?? null);
  });
  elVacio.hidden = lista.length > 0;
}

let cursor: QueryDocumentSnapshot<DocumentData> | null = null;

function escucharNuevos(desdeMs: number) {
  const nuevos = query(coleccion, where('creadoEn', '>', new Date(desdeMs)), orderBy('creadoEn', 'asc'));
  onSnapshot(nuevos, (s) => {
    s.docChanges().forEach((c) => {
      if (c.type === 'removed') archivos.delete(c.doc.id);
      else archivos.set(c.doc.id, aArchivo(c.doc));
    });
    pintarMosaico();
  });
}

async function iniciarMosaico() {
  try {
    const primera = await getDocs(query(coleccion, orderBy('creadoEn', 'desc'), limit(PAGINA)));
    primera.docs.forEach((d) => archivos.set(d.id, aArchivo(d)));
    cursor = primera.docs.at(-1) ?? null;
    elMas.hidden = primera.size < PAGINA;
    const masReciente = primera.docs[0] ? aArchivo(primera.docs[0]).creadoEn : 0;
    pintarMosaico();
    cargado = true;
    // Se escucha desde el archivo más reciente ya cargado, no desde el reloj del teléfono.
    escucharNuevos(masReciente);
  } catch {
    elVacio.textContent = 'No pudimos cargar la galería. Revisa tu conexión y recarga la página.';
    elVacio.hidden = false;
  }
}

elMas.addEventListener('click', async () => {
  if (!cursor) return;
  elMas.disabled = true;
  try {
    const mas = await getDocs(query(coleccion, orderBy('creadoEn', 'desc'), startAfter(cursor), limit(PAGINA)));
    mas.docs.forEach((d) => archivos.set(d.id, aArchivo(d)));
    cursor = mas.docs.at(-1) ?? cursor;
    elMas.hidden = mas.size < PAGINA;
    pintarMosaico();
  } finally {
    elMas.disabled = false;
  }
});

iniciarMosaico();

/* ── Visor ─────────────────────────────────────────────────────────── */

const visor = q<HTMLDialogElement>('[data-visor]');
const visorMedio = q<HTMLElement>('[data-visor-medio]');
const visorPie = q<HTMLElement>('[data-visor-pie]');
const btnAnt = q<HTMLButtonElement>('[data-visor-ant]');
const btnSig = q<HTMLButtonElement>('[data-visor-sig]');
let actual = -1;

function mostrar(indice: number) {
  const lista = orden();
  const a = lista[indice];
  if (!a) return;
  actual = indice;
  visorMedio.replaceChildren();

  if (a.tipo === 'foto') {
    const img = document.createElement('img');
    img.alt = a.nombre ? `Foto de ${a.nombre}` : 'Foto de la boda';
    img.src = fotoGrande(a);
    visorMedio.append(img);
  } else if (a.tipo === 'video') {
    const v = document.createElement('video');
    v.controls = true;
    v.playsInline = true;
    v.preload = 'metadata';
    v.poster = videoPoster(a);
    v.src = videoUrl(a);
    visorMedio.append(v);
  } else {
    const au = document.createElement('audio');
    au.controls = true;
    au.preload = 'metadata';
    au.src = audioUrl(a);
    visorMedio.append(au);
  }
  visorPie.textContent = a.nombre ? `De ${a.nombre}` : '';
  btnAnt.hidden = indice <= 0;
  btnSig.hidden = indice >= lista.length - 1;
}

function cerrarVisor() {
  visorMedio.replaceChildren(); // corta cualquier video o audio en reproducción
  if (visor.open) visor.close();
}

elMosaico.addEventListener('click', (e) => {
  const boton = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
  if (!boton) return;
  const i = orden().findIndex((a) => a.id === boton.dataset.id);
  if (i < 0) return;
  mostrar(i);
  visor.showModal();
});
q('[data-visor-cerrar]').addEventListener('click', cerrarVisor);
visor.addEventListener('close', () => visorMedio.replaceChildren());
visor.addEventListener('click', (e) => {
  if (e.target === visor) cerrarVisor();
});
btnAnt.addEventListener('click', () => mostrar(actual - 1));
btnSig.addEventListener('click', () => mostrar(actual + 1));
visor.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') mostrar(actual - 1);
  if (e.key === 'ArrowRight') mostrar(actual + 1);
});

/* ── Subidas ───────────────────────────────────────────────────────── */

try {
  elNombre.value = localStorage.getItem('galeria:nombre') ?? '';
} catch { /* sin almacenamiento: no pasa nada */ }
elNombre.addEventListener('change', () => {
  try {
    localStorage.setItem('galeria:nombre', elNombre.value.trim());
  } catch { /* idem */ }
});

interface Tarea { archivo: File; el: HTMLElement; estado: HTMLElement; barra: HTMLElement }

const pendientes: Tarea[] = [];
let activas = 0;
const SIMULTANEAS = 2;

function fase(t: Tarea, f: 'espera' | 'subiendo' | 'listo' | 'error', texto: string) {
  t.el.dataset.fase = f;
  t.estado.textContent = texto;
  t.el.querySelector('.gv__reintentar')?.remove();
}

async function procesar(t: Tarea) {
  try {
    fase(t, 'subiendo', 'Preparando…');
    const p = await preparar(t.archivo);
    fase(t, 'subiendo', '0 %');
    await subir(p.tipo as Tipo, p.blob, p.nombreArchivo, elNombre.value.trim(), (f) => {
      t.barra.style.width = `${Math.round(f * 100)}%`;
      t.estado.textContent = f >= 1 ? 'Publicando…' : `${Math.round(f * 100)} %`;
    });
    fase(t, 'listo', '✓ Publicado');
    setTimeout(() => t.el.remove(), 6000);
  } catch (e) {
    fase(t, 'error', e instanceof ErrorUsuario ? e.message : 'No se pudo subir.');
    const reintentar = document.createElement('button');
    reintentar.type = 'button';
    reintentar.className = 'gv__reintentar';
    reintentar.textContent = 'Reintentar';
    reintentar.addEventListener('click', () => encolar(t));
    t.el.append(reintentar);
  }
}

function avanzar() {
  while (activas < SIMULTANEAS && pendientes.length) {
    const t = pendientes.shift()!;
    activas++;
    procesar(t).finally(() => {
      activas--;
      avanzar();
    });
  }
}

function encolar(t: Tarea) {
  t.barra.style.width = '0';
  fase(t, 'espera', 'En espera');
  pendientes.push(t);
  avanzar();
}

function agregar(archivo: File) {
  const el = document.createElement('li');
  el.className = 'gv__tarea';
  const fila = document.createElement('div');
  fila.className = 'gv__tarea-fila';
  const nombre = document.createElement('span');
  nombre.className = 'gv__tarea-nombre';
  nombre.textContent = archivo.name;
  const estado = document.createElement('span');
  estado.className = 'gv__tarea-estado';
  fila.append(nombre, estado);
  const pista = document.createElement('div');
  pista.className = 'gv__barra';
  const barra = document.createElement('span');
  pista.append(barra);
  el.append(fila, pista);
  elCola.append(el);
  encolar({ archivo, el, estado, barra });
}

for (const boton of document.querySelectorAll<HTMLButtonElement>('[data-elegir]')) {
  const entrada = q<HTMLInputElement>(`[data-entrada="${boton.dataset.elegir}"]`);
  boton.addEventListener('click', () => entrada.click());
  entrada.addEventListener('change', () => {
    Array.from(entrada.files ?? []).forEach(agregar);
    entrada.value = ''; // permite volver a elegir el mismo archivo
  });
}
