import { useEffect, useRef, useState } from 'preact/hooks';
import QRCode from 'qrcode';

/**
 * Sección "Galería" del panel. Por ahora: el QR de las mesas.
 * El enlace sale del dominio desde el que se abre el panel; se puede cambiar
 * si la invitación vive en otro (un dominio propio, por ejemplo).
 */

const urlPorDefecto = () => `${window.location.origin}/galeria`;

/** Misma regla que scripts/generar-qr.mjs: https y termina en /galeria. */
const urlValida = (u: string) => /^https?:\/\/[^\s/]+\/galeria\/?$/.test(u.trim());

export function Galeria() {
  const [url, setUrl] = useState(urlPorDefecto);
  const [copiado, setCopiado] = useState(false);
  const lienzo = useRef<HTMLCanvasElement>(null);
  const valida = urlValida(url);

  useEffect(() => {
    if (!valida || !lienzo.current) return;
    // Vista previa pequeña; la descarga se genera aparte a 1.200 px.
    QRCode.toCanvas(lienzo.current, url.trim(), {
      errorCorrectionLevel: 'H', margin: 4, width: 240,
      color: { dark: '#0f1c3d', light: '#ffffff' },
    });
  }, [url, valida]);

  const descargar = async () => {
    const png = await QRCode.toDataURL(url.trim(), {
      errorCorrectionLevel: 'H', margin: 4, width: 1200, type: 'image/png',
      color: { dark: '#0f1c3d', light: '#ffffff' },
    });
    const a = document.createElement('a');
    a.href = png;
    a.download = 'qr-galeria-luis-minda.png';
    a.click();
  };

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(url.trim());
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch { /* sin permiso de portapapeles: el enlace sigue visible */ }
  };

  return (
    <section class="tarjeta galeria-qr">
      <h2 class="galeria-qr__titulo">QR de la galería</h2>
      <p class="galeria-qr__nota">
        Imprímelo en las mesas. Lleva a la página donde los invitados suben fotos, videos y audios.
      </p>

      <label class="campo">
        <span class="campo__etiqueta">Enlace de la galería</span>
        <input
          class="campo__control"
          type="url"
          value={url}
          onInput={(e) => setUrl((e.target as HTMLInputElement).value)}
          spellcheck={false}
        />
        {!valida && (
          <span class="campo__error">Debe empezar con https:// y terminar en /galeria</span>
        )}
      </label>

      <div class="galeria-qr__vista">
        {valida
          ? <canvas ref={lienzo} class="galeria-qr__canvas" aria-label="Código QR de la galería" />
          : <div class="galeria-qr__vacio">Escribe un enlace válido</div>}
      </div>

      <div class="galeria-qr__acciones">
        <button class="btn btn--principal" disabled={!valida} onClick={descargar}>
          Descargar PNG
        </button>
        <button class="btn" disabled={!valida} onClick={copiar}>
          {copiado ? 'Copiado' : 'Copiar enlace'}
        </button>
      </div>
      <p class="galeria-qr__nota galeria-qr__nota--pie">
        El PNG sale de 1.200 × 1.200 px, nítido hasta unos 10 cm impresos. Prueba el QR con tu
        teléfono antes de mandarlo a imprimir.
      </p>
    </section>
  );
}
