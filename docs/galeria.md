# Galería de recuerdos (QR de las mesas)

`/galeria` es la página a la que lleva el QR. Los invitados suben fotos, videos
y audios del día; aparecen **en vivo** en todos los teléfonos. No pueden
editar ni borrar lo que envían; solo los novios.

## Cómo funciona

```
Teléfono ──1. pide firma──▶ Worker (Cloudflare) ──lee──▶ Firestore  config/galeria
   │                            │  (solo firma si está activa y dentro del rango)
   │◀────── firma ──────────────┘
   ├──2. sube el archivo firmado──▶ Cloudinary
   └──3. registra el archivo──────▶ Firestore  galeria/{id}   (las reglas
                                                             vuelven a comprobar el rango)
Todos los teléfonos escuchan Firestore y pintan lo nuevo al instante.
```

- **Los archivos** viven en Cloudinary, en la carpeta `galeria/<BODA_ID>/`.
- **El registro** (quién, qué tipo, cuándo) vive en Firestore y es lo que da la vista en vivo.
- **El secreto de Cloudinary** vive solo en el worker. El navegador nunca lo ve.
- **El rango y el interruptor** se guardan en `bodas/<BODA_ID>/config/galeria`:

  | Campo | Tipo | Qué hace |
  |---|---|---|
  | `activa` | booleano | Interruptor general. `false` cierra al instante. |
  | `desde` | fecha y hora | Desde cuándo se puede subir. |
  | `hasta` | fecha y hora | Hasta cuándo. |

  Sin este documento, o con `activa` en `false`, **todo queda cerrado**.

## Límites (acordados con los novios)

| Tipo | Límite | Dónde se aplica |
|---|---|---|
| Foto | 15 MB de origen; se reduce en el teléfono a 2.000 px y JPEG | Página |
| Video | 50 MB y 60 s | Página |
| Audio | 10 MB y 3 min | Página |
| Formatos | jpg, png, webp, heic · mp4, mov, webm, 3gp · mp3, m4a, wav, aac, ogg | Firma del worker (Cloudinary lo exige) |
| Registro en Firestore | hasta 60 MB, nombre de hasta 60 caracteres | Reglas de Firestore |

Los límites de tamaño y duración se comprueban **en la página**; un usuario
técnico podría saltárselos. El respaldo es el tope por archivo del plan de
Cloudinary y el borrado por los novios.

Se editan en [`src/galeria/config.ts`](../src/galeria/config.ts).

## Puesta en marcha

### 1. Cloudinary (plan gratuito)

1. Crea la cuenta en cloudinary.com. Anota **Cloud name**, **API Key** y **API Secret** (Dashboard › API Keys).
2. No hace falta crear ningún *upload preset*: las subidas van firmadas.
3. Confirma en la consola el tamaño máximo por archivo de tu plan.

### 2. Worker de Cloudflare (plan gratuito, sin tarjeta)

```bash
cd worker
# Edita wrangler.toml: FIREBASE_PROJECT_ID, FIREBASE_API_KEY, CLOUDINARY_CLOUD_NAME,
# CLOUDINARY_API_KEY y ALLOWED_ORIGINS (tu dominio real, y localhost si pruebas).
npx wrangler login
npx wrangler secret put CLOUDINARY_API_SECRET     # pega el secreto cuando lo pida
npx wrangler deploy                               # imprime la URL del worker
```

El secreto **nunca** va en `wrangler.toml` ni en el repositorio.

### 3. El sitio

En `.env`, con los valores de arriba:

```
PUBLIC_CLOUDINARY_CLOUD_NAME=...
PUBLIC_GALERIA_WORKER_URL=https://galeria-luis-minda.<subdominio>.workers.dev
```

Después, `npm run desplegar`. Esto también publica las reglas de Firestore nuevas.

### 4. Abrir la galería

Hasta que exista la sección del panel, se hace desde la consola de Firebase:
Firestore › `bodas` › `luis-minda` › `config` › documento **`galeria`**:
`activa` (boolean) = `true`, `desde` y `hasta` (timestamp).

> Los timestamps se muestran en tu hora local. Para la boda (30 de enero de
> 2027, 16:00 hora de Perú) sirve, por ejemplo, `desde` = 30 ene 2027 12:00 y
> `hasta` = 31 ene 2027 12:00.

### 5. El QR

Los novios lo descargan desde el panel: pestaña **Galería › Descargar PNG**
(1.200 × 1.200 px). El enlace sale del dominio desde el que se abre el panel;
se puede editar si hay un dominio propio.

Por línea de comandos, si hace falta también el SVG para imprenta:

```bash
npm run qr -- https://TU-DOMINIO/galeria
```

Genera `qr-galeria.svg` y `qr-galeria.png`. Prueba el QR con
tu propio teléfono antes de imprimir.

## Después de la boda

1. Cierra la galería: `activa` = `false`.
2. Descarga todo: Cloudinary › Media Library › carpeta `galeria` › seleccionar todo › Download.
3. Guarda la copia. La cuenta gratuita no es un archivo permanente.

## Pruebas

```bash
npm run probar-worker                      # lógica y firma del worker
npm run emulador && npm run probar-reglas  # reglas de Firestore (incluye la galería)
```

## Límites del plan gratuito a vigilar

- **Cloudinary:** 25 créditos al mes compartidos entre almacenamiento, ancho de
  banda y transformaciones. El ancho de banda de **video** es lo que más pesa
  si muchos ven los mismos videos. Las miniaturas usan un solo tamaño fijo para
  gastar pocas transformaciones.
- **Firestore:** 50.000 lecturas al día. La galería carga 40 archivos y luego
  solo escucha los nuevos. Pon una alerta de uso en la consola de Firebase.
- **Worker:** 100.000 peticiones al día; se usa una por archivo subido.

## Lo que todavía no hay

- Sección en el panel de administración para borrar archivos, ver el uso,
  encender o apagar las subidas y editar el rango sin tocar la consola.
- Descarga de todo en un ZIP desde el panel.
- Modo "presentación" para proyectar en el salón.
