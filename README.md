# PIXEL WORKERS

Una única plataforma —**un solo código**— que funciona como web/PWA y como app instalable en
**Windows, macOS, Android, iPhone y tablets**, con los datos sincronizados entre todos tus dispositivos.

```
                 ┌───────────────────────── src/ (React + TypeScript) ─────────────────────────┐
                 │  Motor pixel art (Canvas 2D)  ·  Layout escritorio  ·  Layout móvil          │
                 │  Store (zustand) · caché IndexedDB · cola offline · Realtime                 │
                 └──────────────┬───────────────────┬───────────────────┬───────────────────────┘
                     vite build │                   │ vite build --mode app
              ┌─────────────────▼───┐   ┌───────────▼──────────┐   ┌────▼──────────────────┐
              │ PWA (navegador)     │   │ Capacitor            │   │ Tauri 2               │
              │ instalable en       │   │ Android (.apk/.aab)  │   │ Windows (.msi/.exe)   │
              │ Chrome/Edge/Safari  │   │ iOS (.ipa)           │   │ macOS (.dmg/.app)     │
              └─────────┬───────────┘   └──────────┬───────────┘   └──────────┬────────────┘
                        └──────────────── Supabase (Postgres + Auth + Realtime) ─┘
```

## Por qué esta arquitectura

| Decisión | Motivo |
|---|---|
| **React + Vite + TS, una sola app** | El 100 % de la interfaz y la lógica es compartido. Los «proyectos» nativos son solo envoltorios con configuración. |
| **PWA** | Instalación inmediata desde el navegador en ordenador, Android e iPhone, funciona sin conexión y se actualiza sola. |
| **Capacitor** (Android/iOS) | Usa el mismo `dist/` que la web. Da presencia en Google Play/App Store y acceso a APIs nativas cuando haga falta. |
| **Tauri 2** (Windows/macOS) | Ventana nativa ligera (~10 MB frente a ~150 MB de Electron) que usa el WebView del sistema. |
| **Supabase** | Postgres centralizado + autenticación + tiempo real, con seguridad por fila (cada usuario solo ve lo suyo). |
| **Canvas 2D propio** (sin motor de juegos) | Pixel art procedural: sin descargar imágenes, poca memoria y arranque instantáneo. |

## Experiencia por dispositivo

La app **no se limita a escalar**: monta un árbol de componentes distinto según el dispositivo (`src/hooks/useDevice.ts`).

**Ordenador / tablet en horizontal (≥ 1024 px)** — `src/layouts/DesktopLayout.tsx`
- Menú lateral (Mapa, Trabajadores, Tareas, Automatizaciones, Historial, Ajustes); se compacta a iconos por debajo de 1280 px.
- **Mapa central** con todas las habitaciones visibles a la vez; la cuadrícula se reorganiza para aprovechar la pantalla.
- Ratón: arrastrar para moverse, rueda/pellizco del trackpad para zoom centrado en el cursor, doble clic en una sala para acercarse, clic en un trabajador para abrir su ficha. Teclado: flechas, `+`, `−`, `0`, `Esc`.
- Panel de actividad a la derecha (tareas en curso + eventos) y dock de acceso rápido a los trabajadores.

**Móvil / tablet en vertical** — `src/layouts/MobileLayout.tsx`
- Barra inferior: **Inicio · Habitaciones · Actividad · Perfil**, con botones de ≥ 48 px y márgenes de *safe area* (notch, barra de gestos).
- **Habitaciones**: una sala a pantalla con carrusel deslizable con el dedo (una sala por gesto), pellizcar para hacer zoom, doble toque para acercar, chips de sala y **pantalla completa** (API Fullscreen en Android y escritorio, modo CSS en iPhone).
- Las fichas y formularios se abren como hojas inferiores que se cierran deslizando hacia abajo.
- Sin textos cortados: probado en iPhone SE (320 px), iPhone 13, iPad vertical/horizontal y 1180/1440 px, sin desbordamiento horizontal.

## Sincronización

Todas las entidades (trabajadores, habitaciones, tareas pendientes, resultados, automatizaciones, historial y ajustes) se guardan en Supabase.

- **Escrituras optimistas**: la interfaz cambia al instante. Si no hay red, la operación espera en una cola persistente (IndexedDB) y se envía en orden al volver la conexión.
- **Tiempo real**: suscripción `postgres_changes` filtrada por usuario. Al reconectar, o al volver de segundo plano en el móvil, se hace una recarga completa para no perder nada.
- **Conflictos**: gana la última escritura (`updated_at`).
- **Sin duplicados entre dispositivos**: si el ordenador y el móvil están abiertos a la vez, ambos ejecutan el motor de tareas, pero:
  - empezar o terminar una tarea es un *compare-and-set* atómico (`UPDATE … WHERE status = 'pending' RETURNING *`), así que solo gana un dispositivo;
  - las ejecuciones de automatizaciones y los datos iniciales usan ids deterministas con inserción idempotente.
- **Arranque instantáneo**: la última copia de los datos se guarda en IndexedDB y se muestra antes de contactar con el servidor.
- **Modo local** («Probar sin cuenta»): los datos solo se guardan en el dispositivo y se sincronizan entre pestañas por `BroadcastChannel`.

## Rendimiento del mundo pixel art (`src/engine/`)

- Cada habitación se pre-renderiza **una vez** a 1× (192×144 px). En cada fotograma solo se dibujan los personajes y los efectos.
- Personajes en atlas de 18 fotogramas generados por código (12×18 px); sin peticiones de red para gráficos.
- *Culling*: no se dibuja nada que esté fuera de la cámara.
- Resolución adaptativa: DPR limitado a 2×; en calidad «Automática» baja la resolución interna si los FPS caen de ~45. Modo «Ahorro de batería»: 1× a 30 fps.
- Escalas enteras al reposar la cámara para que los píxeles se vean nítidos y uniformes.
- El bucle se **detiene** con la pestaña oculta o el lienzo fuera de pantalla (0 % de CPU).
- Los cambios de datos se envían al motor sin volver a renderizar React. El texto se dibuja aparte, en coordenadas de pantalla, para que sea legible a cualquier zoom.
- Carga: JS inicial ≈ 75 KB gzip. `supabase-js` solo se descarga si hay nube configurada. Fuentes autoalojadas con subconjunto latino y precacheadas por el service worker.

## La forma más simple: abrir el enlace

La app se publica automáticamente en GitHub Pages en cada cambio:
**https://ibai-1228.github.io/agentes/**

Ábrela en el ordenador o en el móvil, pulsa «Probar sin cuenta» y, si quieres, instálala desde el navegador (Chrome/Edge: icono «Instalar»; iPhone: Compartir → «Añadir a pantalla de inicio»).
En modo local, los datos se guardan solo en cada dispositivo; nadie más los ve.

## Agentes de IA (automatizaciones reales)

Los trabajadores hacen el trabajo de verdad con IA, directamente desde tu dispositivo. Puedes elegir proveedor en Perfil → Inteligencia artificial:

- **Google Gemini — gratis.** Clave en [aistudio.google.com/apikey](https://aistudio.google.com/apikey), sin tarjeta. Tiene límites de uso diario; si se agotan, las tareas esperan y se reintentan más tarde. La app elige sola el mejor modelo «flash» de tu clave y usa la búsqueda de Google. En el plan gratuito Google puede usar los datos enviados para mejorar sus productos.
- **Claude (Anthropic) — de pago por uso**, máxima calidad (detalles abajo).

| Agente | Qué hace | Horario por defecto | Búsqueda web |
|---|---|---|---|
| Asistente personal diario | Plan del día: agenda, prioridades, próximos eventos y el tiempo | Cada día 08:00 | Sí (tiempo) |
| Creador de contenido | Publicaciones listas para copiar: gancho, texto, idea visual, hashtags y calendario | Lunes 09:00 | Sí (tendencias) |
| Buscador de clientes potenciales | Empresas reales del sector y zona, con señales de que necesitan automatización y un primer mensaje | Lunes 10:00 | Sí (hasta 10) |
| Generador de vídeos | Títulos, gancho, guion por escenas, narración (se puede escuchar), material y publicación | Miércoles 09:00 | Sí |
| Organizador de entrenamientos | Plan semanal por días con ejercicios, series, descansos y progresión | Domingo 19:00 | No |

Las tareas que crees a mano también las resuelve la IA. Cada agente recuerda sus últimos resultados para no repetirse.

**Activar Claude:** Perfil → Inteligencia artificial → Claude → pega tu clave de API de [console.anthropic.com](https://console.anthropic.com/settings/keys) (hace falta añadir saldo; desde 5 $).
- La clave se guarda **solo en ese dispositivo** (nunca en la base de datos ni en GitHub) y solo se envía a `api.anthropic.com`.
- Modelo por defecto: Claude Opus 5.5 (se puede cambiar a Sonnet 5.5 o Haiku 5.5). Cada resultado muestra su coste aproximado. Con los horarios por defecto, el uso típico es de unos pocos dólares al mes.
- Sin clave, los agentes no inventan nada: la tarea se marca como fallida con el aviso de activar la IA.

**Google Calendar (asistente diario):** Perfil → Google Calendar. El asistente lee tus eventos de hoy y de los próximos 7 días y pone el plan del día en tu calendario como evento con aviso (un evento por día, sin duplicados entre dispositivos). Requiere crear una vez un «ID de cliente» gratuito en Google Cloud (los pasos están en la propia app). El permiso de Google dura 1 hora: si ha caducado a la hora del plan, se usan los últimos eventos leídos y el plan espera a que toques «Actualizar calendario». Funciona en el navegador y en la PWA instalada; en las apps Tauri/Capacitor el inicio de sesión de Google necesitaría configuración adicional.

**Limitaciones actuales:**
- Las automatizaciones se ejecutan mientras la app esté abierta en algún dispositivo (o en segundo plano). Si estaba cerrada a su hora, se ejecutan una vez al abrirla.
- Los agentes no acceden a tu correo, calendario ni redes sociales: trabajan con lo que les cuentas en el formulario y con búsquedas web.
- El generador de vídeos prepara todo para grabar y lee la narración con la voz del sistema, pero no monta el vídeo final.

## Fábrica de vídeos TikTok (cadena de trabajadores)

Automatización «Fábrica de vídeos TikTok»: **ideas → guion → vídeo → aviso**.
1. El trabajador de contenido propone una idea (pregunta gancho + puntos clave), sin repetir las anteriores.
2. El de vídeo escribe el guion con **Claude** (si hay `ANTHROPIC_API_KEY` en GitHub; si no, Gemini): 8-14 escenas compuestas con la biblioteca de ilustraciones de `server/video/renderer.js` (personaje con expresiones, tienda, estanterías, etiquetas, gráficas, caja, monedas, barco, fábrica, lista…).
3. El servidor monta el MP4 vertical 1080×1920 (`server/video/make.ts`): voz con Gemini TTS (gratis, una sola petición por vídeo), subtítulos palabra a palabra, animación en Chromium y codificación con ffmpeg. Se guarda en Supabase Storage (bucket `videos`, enlace firmado 30 días).
4. Aviso push «🎬 ¡Tu vídeo está listo!» → en la app: reproductor y botón **«Subir a TikTok»** (hoja de compartir del móvil con el vídeo; el texto con hashtags se copia al portapapeles).

La publicación totalmente automática requiere que TikTok apruebe una app de desarrollador; mientras tanto se sube con un toque.

## Servidor 24/7 y avisos en el móvil

Con todo cerrado, un pequeño servidor gratuito ejecuta las automatizaciones a su hora y envía una **notificación push** al móvil (iPhone con la app instalada en la pantalla de inicio, iOS 16.4+; Android; ordenador).

- **Supabase** (gratis): base de datos con tus automatizaciones, resultados y dispositivos para avisos. Instalación: pega `supabase/setup.sql` en *SQL Editor → Run*.
- **GitHub Actions** (`.github/workflows/automations.yml`, gratis en repos públicos): cada ~15 min ejecuta `server/runner.ts`, que lanza las automatizaciones vencidas (a la hora del usuario), las hace con IA y envía los avisos (Web Push con VAPID). Usa las mismas transiciones atómicas que la app: nunca duplica tareas.
- Configuración en GitHub → *Settings → Secrets and variables → Actions*:
  - Variables: `SUPABASE_URL`, `SUPABASE_ANON_KEY` (públicas; la app se compila con ellas).
  - Secrets: `SUPABASE_SERVICE_KEY`, `GEMINI_API_KEY` (o `ANTHROPIC_API_KEY` + variable `AI_PROVIDER=anthropic`), `VAPID_PRIVATE_KEY`.
- La clave pública VAPID está en `src/integrations/push-config.ts`.
- GitHub puede retrasar unos minutos las ejecuciones programadas y las desactiva si el repositorio pasa 60 días sin cambios (se reactivan en la pestaña *Actions*).
- El plan del día hecho por el servidor se añade a Google Calendar la próxima vez que abras la app (Google no permite escribir en tu calendario sin ti).

## Puesta en marcha (desarrollo)

```bash
npm install
cp .env.example .env      # rellena VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY (opcional)
npm run dev               # http://localhost:5173 (también accesible desde el móvil en la misma red)
```

### Base de datos (Supabase)
1. Crea un proyecto en supabase.com.
2. Ejecuta `supabase/migrations/0001_pixel_workers.sql` en el editor SQL (o `supabase db push`).
3. En *Authentication → Providers* deja activado «Email». Para pruebas, puedes desactivar «Confirm email».
4. Copia la URL y la *anon key* en `.env`.

La migración se puede volver a ejecutar sin problemas, activa RLS en todas las tablas, las añade a `supabase_realtime` y limita el historial a 500 entradas por usuario.

### Web / PWA
```bash
npm run build             # dist/ + service worker + manifest
```
Despliega `dist/` en cualquier hosting estático con HTTPS (Vercel, Netlify, Cloudflare Pages…).
Para instalarla:
- **Chrome/Edge** (ordenador y Android): botón «Instalar».
- **iPhone**: Safari → Compartir → «Añadir a pantalla de inicio».
- **macOS Safari**: Archivo → «Añadir al Dock».

La pantalla **Perfil/Ajustes** guía la instalación en cada caso.

### Android e iOS (Capacitor)
```bash
npx cap add android       # una vez (requiere Android Studio para compilar)
npx cap add ios           # una vez (requiere macOS + Xcode)
npm run cap:android       # compila la web y abre Android Studio
npm run cap:ios           # compila la web y abre Xcode
```

### Windows y macOS (Tauri)
Requiere Rust (`rustup`) y, en Windows, WebView2 (ya incluido en Windows 10/11).
```bash
npm run desktop:dev       # ventana nativa con recarga en caliente
npm run desktop:build     # instaladores en src-tauri/target/release/bundle/
```
Los instaladores se generan en cada sistema: `.msi`/`.exe` en Windows y `.dmg`/`.app` en macOS (también se puede automatizar con GitHub Actions y `tauri-action`).

### Iconos
`npm run icons` regenera los PNG de la PWA desde `public/favicon.svg`. `npx tauri icon public/icons/icon-1024.png -o src-tauri/icons` regenera los de escritorio.

## Estructura

```
src/
  engine/        motor pixel art: sprites procedurales, cámara, entrada, bucle
  data/          tipos, store, backends (local / cloud), seed, resultados
  layouts/       DesktopLayout y MobileLayout (experiencias distintas)
  components/    piezas compartidas: tareas, trabajadores, automatizaciones, actividad, ajustes
  hooks/         useDevice (decide la experiencia), useNow
supabase/        esquema SQL + RLS + realtime
src-tauri/       contenedor de escritorio (Windows/macOS)
capacitor.config.ts  contenedor móvil (Android/iOS)
```

## Pendiente / siguientes pasos
- **Motor de ejecución real**: los resultados de las tareas son simulados (`src/data/results.ts`). Para ejecutar trabajo real (IA, integraciones) con la app cerrada, mover el *runner* a una Supabase Edge Function con `pg_cron`. El esquema y las transiciones atómicas ya están preparados para ello.
- Notificaciones push (Web Push / `@capacitor/push-notifications`) al completar tareas.
