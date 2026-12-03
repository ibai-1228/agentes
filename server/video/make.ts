/**
 * PIXEL WORKERS · fábrica de vídeos.
 * Guion (VideoSpec) → voz con Gemini TTS → subtítulos palabra a palabra →
 * fotogramas dibujados en Chromium (renderer.js) → MP4 vertical 1080×1920 (ffmpeg).
 *
 * Uso manual:  npx tsx server/video/make.ts guion.json salida.mp4
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

export interface VideoElement { type: string; [k: string]: unknown }
export interface VideoScene { narration: string; background?: string; elements?: VideoElement[] }
export interface VideoSpec { title: string; caption?: string; hashtags?: string[]; voice?: string; scenes: VideoScene[] }

interface Word { text: string; start: number; end: number }
interface SceneTiming { start: number; end: number; words: Word[] }

const here = dirname(fileURLToPath(import.meta.url));
const require_ = createRequire(import.meta.url);
const RATE = 24000; // Gemini TTS: PCM 16 bits mono a 24 kHz
const FPS = 30;
const TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-2.5-flash-preview-tts', 'gemini-3.1-flash-tts-preview'];

const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

/* ----------------------------------------------------------------- voz */

/** Devuelve PCM 16 bits mono 24 kHz (quitando la cabecera WAV si la trae). */
function toPcm(b64: string, mime: string): Buffer {
  const buf = Buffer.from(b64, 'base64');
  if (/wav/i.test(mime) && buf.subarray(0, 4).toString() === 'RIFF') {
    let off = 12;
    while (off + 8 <= buf.length) {
      const id = buf.subarray(off, off + 4).toString(), size = buf.readUInt32LE(off + 4);
      if (id === 'data') return buf.subarray(off + 8, off + 8 + size);
      off += 8 + size;
    }
  }
  return buf;
}

async function tts(text: string, apiKey: string, voice: string): Promise<Buffer> {
  let last = '';
  for (const model of TTS_MODELS) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // Solo el texto: si se añaden instrucciones de estilo, la voz las lee en alto.
          contents: [{ parts: [{ text }] }],
          generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
        }),
      });
      const data = await res.json() as { error?: { message: string }; candidates?: { content?: { parts?: { inlineData?: { data: string; mimeType: string } }[] } }[] };
      const inline = data.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (res.ok && inline?.data) return toPcm(inline.data, inline.mimeType);
      last = `${model}: ${res.status} ${data.error?.message ?? 'sin audio'}`;
      if (res.status === 404 || res.status === 400) break; // probar el siguiente modelo
      // 429 = demasiadas peticiones seguidas (plan gratuito): esperar y reintentar
      await new Promise((r) => setTimeout(r, (res.status === 429 ? 20_000 : 3000) * (attempt + 1)));
    }
  }
  throw new Error(`No se pudo generar la voz (${last})`);
}

/* ------------------------------------------------- subtítulos sincronizados */

/** Reparte la duración de la frase entre sus palabras (por longitud y pausas de puntuación). */
function wordTimings(text: string, start: number, dur: number): Word[] {
  const words = text.split(/\s+/).filter(Boolean);
  const weights = words.map((w) => w.replace(/[^\p{L}\p{N}]/gu, '').length + 1.5 + (/[.!?…]$/.test(w) ? 4 : /[,;:]$/.test(w) ? 2 : 0));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const lead = Math.min(0.15, dur * 0.05), usable = dur - lead;
  let t = start + lead;
  return words.map((w, i) => {
    const d = (usable * weights[i]) / total;
    const out = { text: w.replace(/^[«"¡¿(]+|[»".,;:!?)…]+$/g, ''), start: t, end: t + d };
    t += d;
    return out;
  });
}

/* ------------------------------------------------------------- render */

function fontFace(weight: number) {
  const file = require_.resolve(`@fontsource/fredoka/files/fredoka-latin-${weight}-normal.woff2`);
  return `@font-face{font-family:Fredoka;font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(file).toString('base64')}) format('woff2');}`;
}

export async function makeVideo(spec: VideoSpec, out: string, apiKey: string): Promise<{ duration: number }> {
  if (!spec.scenes?.length) throw new Error('El guion no tiene escenas');
  const voice = spec.voice || 'Puck';
  const work = mkdtempSync(join(tmpdir(), 'pwvideo-'));

  // 1) Voz: UNA sola petición con toda la narración (el plan gratuito limita las peticiones).
  log(`voz (${spec.scenes.length} escenas)`);
  const full = spec.scenes.map((s) => s.narration.trim().replace(/([^.!?…])$/, '$1.')).join('\n\n');
  const voicePcm = await tts(full, apiKey, voice);
  const total = voicePcm.length / 2 / RATE;
  // Reparto del tiempo entre escenas según lo que se tarda en decir cada una.
  const weight = (txt: string) => txt.split(/\s+/).filter(Boolean).reduce((a, w) => a + w.replace(/[^\p{L}\p{N}]/gu, '').length + 1.5 + (/[.!?…]$/.test(w) ? 4 : /[,;:]$/.test(w) ? 2 : 0), 0) + 5;
  const weights = spec.scenes.map((s) => weight(s.narration));
  const sum = weights.reduce((a, b) => a + b, 0);
  const timeline: { scenes: SceneTiming[] } = { scenes: [] };
  let t = 0;
  spec.scenes.forEach((sc, i) => {
    const dur = (total * weights[i]) / sum;
    timeline.scenes.push({ start: t, end: t + dur, words: wordTimings(sc.narration, t, dur * 0.94) });
    t += dur;
  });
  const duration = t + 0.5;
  const audioPath = join(work, 'voz.pcm');
  writeFileSync(audioPath, Buffer.concat([voicePcm, Buffer.alloc(Math.round(0.5 * RATE) * 2)]));

  // 2) Fotogramas con Chromium → ffmpeg (sin pasar por disco).
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html><head><style>${fontFace(600)}${fontFace(700)}html,body{margin:0;background:#000}svg{display:block}</style></head>
    <body><svg id="v" xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920"></svg></body></html>`);
  await page.addScriptTag({ content: readFileSync(join(here, 'renderer.js'), 'utf8') });
  await page.evaluate(([s, tl]) => (window as unknown as { setupVideo: (a: unknown, b: unknown) => void }).setupVideo(s, tl), [spec, timeline] as const);
  await page.evaluate(() => document.fonts.ready);

  const ff = spawn('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
    '-f', 's16le', '-ar', String(RATE), '-ac', '1', '-i', audioPath,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-shortest', '-movflags', '+faststart', out,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise<void>((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg terminó con código ${c}`)))));

  const frames = Math.ceil(duration * FPS);
  log(`dibujando ${frames} fotogramas (${duration.toFixed(1)} s)`);
  for (let f = 0; f < frames; f++) {
    await page.evaluate((sec) => (window as unknown as { renderAt: (x: number) => void }).renderAt(sec), f / FPS);
    const jpg = await page.screenshot({ type: 'jpeg', quality: 90 });
    if (!ff.stdin.write(jpg)) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % (FPS * 10) === 0) log(`  ${Math.round((f / frames) * 100)} %`);
  }
  ff.stdin.end();
  await done;
  await browser.close();
  log('vídeo listo:', out);
  return { duration };
}

// Ejecución directa: npx tsx server/video/make.ts guion.json salida.mp4
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [specPath, out = 'video.mp4'] = process.argv.slice(2);
  const key = process.env.GEMINI_API_KEY ?? '';
  if (!specPath || !key) { console.log('Uso: GEMINI_API_KEY=… npx tsx server/video/make.ts guion.json salida.mp4'); process.exit(1); }
  makeVideo(JSON.parse(readFileSync(specPath, 'utf8')) as VideoSpec, out, key).catch((e) => { console.error(e); process.exit(1); });
}
