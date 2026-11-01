#!/usr/bin/env node
/**
 * Genera el QR de la galería en SVG (vectorial: se imprime nítido a cualquier
 * tamaño) y en PNG.
 *
 *   npm run qr -- https://luisyminda.web.app/galeria
 *
 * Deja qr-galeria.svg y qr-galeria.png en la carpeta actual. Se escanean bien
 * impresos desde ~3 cm de lado; para las mesas, 6–8 cm es cómodo.
 */
import { writeFile } from 'node:fs/promises';
import QRCode from 'qrcode';

const url = process.argv[2];
if (!url || !/^https:\/\/[^\s/]+\/galeria\/?$/.test(url)) {
  console.error('Uso: npm run qr -- https://TU-DOMINIO/galeria');
  process.exit(1);
}

// Corrección de errores alta (H): el QR sigue leyéndose con manchas o dobleces.
const opciones = { errorCorrectionLevel: 'H', margin: 4, color: { dark: '#0f1c3d', light: '#ffffff' } };

await writeFile('qr-galeria.svg', await QRCode.toString(url, { ...opciones, type: 'svg' }));
await QRCode.toFile('qr-galeria.png', url, { ...opciones, width: 1200 });
console.log(`QR listo para ${url}\n  qr-galeria.svg\n  qr-galeria.png`);
