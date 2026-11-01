/** Límites y direcciones de la galería. Los tamaños están acordados con los novios. */

export type Tipo = 'foto' | 'video' | 'audio';

export const MB = 1024 * 1024;

export const LIMITES = {
  /** La foto se reduce en el teléfono antes de subirla; esto es solo lo que se acepta de origen. */
  foto: { origenBytes: 15 * MB, ladoMax: 2000, calidad: 0.82 },
  video: { bytes: 50 * MB, segundos: 60 },
  audio: { bytes: 10 * MB, segundos: 180 },
} as const;

export const BODA_ID: string = import.meta.env.PUBLIC_BODA_ID ?? 'luis-minda';

/** URL del worker que firma las subidas (ver worker/ y docs/galeria.md). */
export const URL_WORKER: string = (import.meta.env.PUBLIC_GALERIA_WORKER_URL ?? '').replace(/\/$/, '');

export const NUBE: string = import.meta.env.PUBLIC_CLOUDINARY_CLOUD_NAME ?? '';

/** Archivos que se piden de golpe al abrir la galería y en cada "ver más". */
export const PAGINA = 40;

/** Intentos por archivo antes de rendirse y ofrecer "Reintentar". */
export const INTENTOS = 3;
