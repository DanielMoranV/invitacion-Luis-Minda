import { NUBE, type Tipo } from './config';

/**
 * Direcciones de entrega de Cloudinary. Se usan pocos tamaños fijos a propósito:
 * cada combinación distinta es una transformación que cuenta para la cuota.
 */

const base = (recurso: 'image' | 'video') => `https://res.cloudinary.com/${NUBE}/${recurso}/upload`;

export interface Archivo {
  id: string;
  publicId: string;
  tipo: Tipo;
  formato: string;
  nombre: string | null;
  creadoEn: number;
}

/** Miniatura cuadrada de la cuadrícula. */
export function miniatura(a: Archivo): string {
  if (a.tipo === 'foto') return `${base('image')}/f_auto,q_auto,c_fill,g_auto,w_360,h_360/${a.publicId}`;
  if (a.tipo === 'video') return `${base('video')}/so_0,f_jpg,q_auto,c_fill,g_auto,w_360,h_360/${a.publicId}.jpg`;
  return '';
}

/** Foto a pantalla grande en el visor. */
export const fotoGrande = (a: Archivo) => `${base('image')}/f_auto,q_auto,w_1600/${a.publicId}`;

export const videoUrl = (a: Archivo) => `${base('video')}/f_auto,q_auto/${a.publicId}`;

export const videoPoster = (a: Archivo) => `${base('video')}/so_0,f_jpg,q_auto,w_1000/${a.publicId}.jpg`;

/** Se pide siempre como mp3: lo reproduce cualquier navegador, venga lo que venga del teléfono. */
export const audioUrl = (a: Archivo) => `${base('video')}/${a.publicId}.mp3`;
