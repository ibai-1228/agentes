import type { AgentKind, Schedule, Task } from '../data/types';
import type { IconName } from '../components/Icon';

export interface Field {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'select';
  placeholder?: string;
  options?: string[];
  required?: boolean;
  hint?: string;
}

export interface AgentContext {
  now: Date;
  userName: string;
  workerName: string;
  workerRole: string;
  pendingTasks: Pick<Task, 'title' | 'priority' | 'status'>[];
  /** Resultados anteriores de la misma automatización (para no repetirse). */
  previous: string[];
  /** Eventos reales de Google Calendar (si está conectado). */
  calendar?: { text: string; note: string } | null;
}

export interface AgentDef {
  kind: AgentKind;
  name: string;
  short: string;
  description: string;
  icon: IconName;
  role: string;
  fields: Field[];
  schedule: Schedule;
  effort: 'low' | 'medium' | 'high';
  webSearches: (c: Record<string, string>) => number;
  title: (c: Record<string, string>) => string;
  prompt: (c: Record<string, string>, ctx: AgentContext) => string;
}

const BASE_SYSTEM = `Eres un agente de PIXEL WORKERS, la oficina de trabajadores de IA del usuario.
Escribe siempre en español de España, claro y directo, con formato Markdown (títulos ##, listas, tablas cuando ayuden y **negritas** para lo importante).
Entrega el resultado final listo para usar: no expliques lo que vas a hacer ni hagas preguntas al final.
No tienes acceso a las cuentas del usuario (correo, calendario, redes): trabaja solo con la información que te da y, si procede, con búsquedas web.
Nunca inventes datos concretos (empresas, cifras, webs, contactos): si no puedes verificarlos, dilo.`;

export function systemPrompt(ctx: AgentContext) {
  return `${BASE_SYSTEM}\nTu nombre en la oficina es ${ctx.workerName} (${ctx.workerRole}). Trabajas para ${ctx.userName}.`;
}

const fecha = (d: Date) => d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const hora = (d: Date) => d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const v = (c: Record<string, string>, k: string, fallback = 'no indicado') => (c[k]?.trim() ? c[k].trim() : fallback);
const prev = (ctx: AgentContext, label: string) =>
  ctx.previous.length ? `\n\n${label}:\n${ctx.previous.map((p) => `---\n${p.slice(0, 1500)}`).join('\n')}` : '';

export const AGENTS: AgentDef[] = [
  {
    kind: 'daily_assistant',
    name: 'Asistente personal diario',
    short: 'Tu plan del día cada mañana',
    description: 'Cada mañana prepara un resumen con tus tareas, horarios, eventos y prioridades del día.',
    icon: 'home',
    role: 'Asistente personal',
    schedule: { type: 'daily', time: '08:00' },
    effort: 'medium',
    fields: [
      { key: 'routine', label: 'Tu horario habitual', type: 'textarea', placeholder: 'Ej.: L-V clase de 9 a 14h, martes y jueves gimnasio 18h, trabajo en proyectos por la tarde…', required: true },
      { key: 'events', label: 'Eventos y citas próximas', type: 'textarea', placeholder: 'Ej.: 12/12 dentista 17:30 · viernes cena con amigos 21h', hint: 'Actualízalo cuando quieras desde la automatización.' },
      { key: 'goals', label: 'Prioridades y objetivos', type: 'textarea', placeholder: 'Ej.: conseguir 2 clientes este mes, aprobar el examen de enero…' },
      { key: 'city', label: 'Ciudad (para el tiempo)', type: 'text', placeholder: 'Ej.: Bilbao' },
      { key: 'calendar', label: 'Leer mis eventos de Google Calendar', type: 'select', options: ['Sí', 'No'], hint: 'Conéctalo en Perfil → Google Calendar.' },
      { key: 'calendarWrite', label: 'Poner el plan del día en mi Google Calendar (con aviso)', type: 'select', options: ['Sí', 'No'] },
    ],
    webSearches: (c) => (c.city?.trim() ? 2 : 0),
    title: () => 'Plan del día',
    prompt: (c, ctx) => `Prepara mi resumen para hoy, ${fecha(ctx.now)} (son las ${hora(ctx.now)}).

Mi horario habitual: ${v(c, 'routine')}
Eventos y citas próximas (anotados a mano): ${v(c, 'events', 'ninguno')}
${ctx.calendar ? `Eventos de mi Google Calendar (hoy y próximos 7 días):
${ctx.calendar.text}${ctx.calendar.note ? `
Nota: ${ctx.calendar.note}` : ''}` : ''}
Mis prioridades y objetivos: ${v(c, 'goals', 'no indicados')}
Tareas pendientes en mi oficina PIXEL WORKERS:
${ctx.pendingTasks.length ? ctx.pendingTasks.map((t) => `- ${t.title} (prioridad ${t.priority})`).join('\n') : '- (ninguna)'}
${c.city?.trim() ? `\nBusca la previsión del tiempo de hoy en ${c.city.trim()} e inclúyela en una línea.` : ''}

Estructura:
## Buenos días
Una frase de saludo y el tiempo (si lo tienes).
## Agenda de hoy
Tabla con Hora | Qué | Notas, combinando mi horario habitual de este día de la semana y TODOS los eventos que caen hoy (del calendario y anotados). Si dos cosas se solapan, avísame.
## Prioridades
Las 3 cosas más importantes de hoy, ordenadas, con el porqué en una línea.
## Próximos días
Eventos de los próximos 7 días que deba preparar.
## Consejo del día
Uno breve y práctico, relacionado con mis objetivos.`,
  },
  {
    kind: 'content_creator',
    name: 'Creador de contenido',
    short: 'Ideas y textos para redes',
    description: 'Genera ideas, textos y propuestas de publicaciones listas para tus redes sociales.',
    icon: 'bolt',
    role: 'Creador de contenido',
    schedule: { type: 'weekly', weekday: 1, time: '09:00' },
    effort: 'medium',
    fields: [
      { key: 'topic', label: 'Tema o nicho', type: 'text', placeholder: 'Ej.: automatización con IA para pequeños negocios', required: true },
      { key: 'networks', label: 'Redes', type: 'text', placeholder: 'Ej.: Instagram, TikTok, LinkedIn', required: true },
      { key: 'audience', label: 'Público objetivo', type: 'text', placeholder: 'Ej.: autónomos y pymes de España' },
      { key: 'tone', label: 'Tono', type: 'select', options: ['Cercano', 'Profesional', 'Divertido', 'Inspirador', 'Directo'] },
      { key: 'count', label: 'Número de publicaciones', type: 'select', options: ['3', '5', '7'] },
      { key: 'trends', label: 'Buscar tendencias actuales', type: 'select', options: ['Sí', 'No'] },
    ],
    webSearches: (c) => (c.trends === 'No' ? 0 : 3),
    title: (c) => `Contenido: ${v(c, 'topic', 'redes')}`.slice(0, 100),
    prompt: (c, ctx) => `Crea ${v(c, 'count', '5')} publicaciones para mis redes sociales.

Tema/nicho: ${v(c, 'topic')}
Redes: ${v(c, 'networks')}
Público: ${v(c, 'audience')}
Tono: ${v(c, 'tone', 'Cercano')}
Fecha: ${fecha(ctx.now)}
${c.trends === 'No' ? '' : 'Antes, busca en la web tendencias, noticias o datos recientes del tema y aprovecha 1 o 2 en las publicaciones (cita la fuente).'}

Para cada publicación:
### Publicación N — [red] · [formato: carrusel, reel, post, hilo…]
- **Gancho** (primera línea que detiene el scroll)
- **Texto completo** listo para copiar y pegar
- **Idea visual** (qué imagen, vídeo o diapositivas)
- **Hashtags** (5–10, específicos)
- **Mejor día/hora para publicarla**

Termina con un mini calendario semanal en tabla.${prev(ctx, 'Ya propusiste esto antes; no repitas ideas')}`,
  },
  {
    kind: 'lead_finder',
    name: 'Buscador de clientes potenciales',
    short: 'Empresas que podrían contratarte',
    description: 'Busca en internet empresas reales que podrían necesitar servicios de automatización y las organiza con el motivo y cómo contactarlas.',
    icon: 'workers',
    role: 'Investigador comercial',
    schedule: { type: 'weekly', weekday: 1, time: '10:00' },
    effort: 'high',
    fields: [
      { key: 'service', label: 'Qué ofreces', type: 'text', placeholder: 'Ej.: automatizaciones con IA (chatbots, emails, citas)', required: true },
      { key: 'sector', label: 'Sector', type: 'text', placeholder: 'Ej.: clínicas dentales, inmobiliarias, gimnasios', required: true },
      { key: 'area', label: 'Zona', type: 'text', placeholder: 'Ej.: Bizkaia', required: true },
      { key: 'size', label: 'Tamaño de empresa', type: 'select', options: ['Pequeña (1-10)', 'Mediana (10-50)', 'Cualquiera'] },
      { key: 'count', label: 'Empresas por búsqueda', type: 'select', options: ['5', '8', '10'] },
    ],
    webSearches: () => 10,
    title: (c) => `Clientes: ${v(c, 'sector', '')} en ${v(c, 'area', '')}`.slice(0, 100),
    prompt: (c, ctx) => `Busca en internet ${v(c, 'count', '8')} empresas REALES que podrían contratar mi servicio.

Mi servicio: ${v(c, 'service')}
Sector: ${v(c, 'sector')}
Zona: ${v(c, 'area')}
Tamaño: ${v(c, 'size', 'Cualquiera')}

Usa la búsqueda web para encontrarlas y comprobar que existen (web propia, ficha de Google, directorio…). Incluye solo datos que hayas visto en los resultados; si un dato no aparece, pon «—».

## Empresas encontradas
Tabla: Empresa | Web | Ubicación | Señal de que necesita automatización (algo concreto que viste: sin reserva online, sin chat, reseñas quejándose de no contestar al teléfono…) | Prioridad (Alta/Media/Baja)

## Cómo contactar
Para las 3 de prioridad más alta: canal recomendado y un primer mensaje personalizado de 3–4 líneas.

## Plantilla general
Un mensaje de presentación reutilizable para este sector.

Recuerda al final, en una línea, que el contacto comercial debe respetar el RGPD (contactar a la empresa por sus canales públicos y no enviar publicidad masiva).${prev(ctx, 'Empresas ya encontradas en búsquedas anteriores (NO las repitas)')}`,
  },
  {
    kind: 'video_creator',
    name: 'Generador de vídeos',
    short: 'Guiones y narración para TikTok/YouTube',
    description: 'Prepara guiones por escenas, la narración (que puedes escuchar), textos en pantalla y todo lo necesario para grabar y publicar.',
    icon: 'full',
    role: 'Productor de vídeo',
    schedule: { type: 'weekly', weekday: 3, time: '09:00' },
    effort: 'medium',
    fields: [
      { key: 'topic', label: 'Tema del vídeo', type: 'text', placeholder: 'Ej.: 3 tareas que puedes automatizar hoy con IA', required: true },
      { key: 'platform', label: 'Plataforma', type: 'select', options: ['TikTok', 'Instagram Reels', 'YouTube Shorts', 'YouTube (largo)'] },
      { key: 'duration', label: 'Duración', type: 'select', options: ['30 segundos', '60 segundos', '3 minutos', '8 minutos'] },
      { key: 'style', label: 'Estilo', type: 'select', options: ['Educativo', 'Storytelling', 'Humor', 'Tutorial paso a paso', 'Opinión'] },
      { key: 'audience', label: 'Público', type: 'text', placeholder: 'Ej.: emprendedores que empiezan' },
      { key: 'face', label: '¿Sales tú en cámara?', type: 'select', options: ['Sí', 'No, solo voz en off'] },
    ],
    webSearches: () => 2,
    title: (c) => `Vídeo: ${v(c, 'topic', '')}`.slice(0, 100),
    prompt: (c, ctx) => `Prepara un vídeo completo listo para grabar.

Tema: ${v(c, 'topic')}
Plataforma: ${v(c, 'platform', 'TikTok')}
Duración: ${v(c, 'duration', '60 segundos')}
Estilo: ${v(c, 'style', 'Educativo')}
Público: ${v(c, 'audience')}
Sale en cámara: ${v(c, 'face', 'Sí')}
Si el tema lo requiere, comprueba datos actuales con la búsqueda web.

Estructura OBLIGATORIA:
## Títulos
3 opciones.
## Gancho (primeros 3 segundos)
## Guion por escenas
Tabla: Tiempo | Plano / visual | Narración | Texto en pantalla
## Narración
La narración completa seguida, en un solo bloque de párrafos, sin acotaciones ni marcas de tiempo (se leerá en voz alta tal cual).
## Material necesario
Planos, b-roll, capturas, música y efectos de sonido sugeridos.
## Publicación
Descripción, hashtags y la mejor hora para publicar.
## Miniatura
Idea de portada con el texto exacto.${prev(ctx, 'Vídeos que ya preparaste (no repitas el enfoque)')}`,
  },
  {
    kind: 'training_planner',
    name: 'Organizador de entrenamientos',
    short: 'Tu plan semanal de ejercicio',
    description: 'Organiza tus sesiones, ejercicios y horarios de entrenamiento según tu objetivo, nivel y tiempo disponible.',
    icon: 'activity',
    role: 'Entrenador personal',
    schedule: { type: 'weekly', weekday: 0, time: '19:00' },
    effort: 'medium',
    fields: [
      { key: 'goal', label: 'Objetivo', type: 'select', options: ['Ganar músculo', 'Perder grasa', 'Mejorar resistencia', 'Fuerza', 'Salud general', 'Preparar una carrera'], required: true },
      { key: 'level', label: 'Nivel', type: 'select', options: ['Principiante', 'Intermedio', 'Avanzado'] },
      { key: 'days', label: 'Días por semana', type: 'select', options: ['2', '3', '4', '5', '6'] },
      { key: 'minutes', label: 'Minutos por sesión', type: 'select', options: ['30', '45', '60', '90'] },
      { key: 'schedule', label: 'Cuándo puedes entrenar', type: 'text', placeholder: 'Ej.: L, X y V a las 18h; sábados por la mañana' },
      { key: 'equipment', label: 'Material', type: 'text', placeholder: 'Ej.: gimnasio completo / mancuernas en casa / nada' },
      { key: 'limits', label: 'Lesiones o limitaciones', type: 'text', placeholder: 'Ej.: rodilla derecha delicada' },
    ],
    webSearches: () => 0,
    title: () => 'Plan de entrenamiento semanal',
    prompt: (c, ctx) => `Organiza mi plan de entrenamiento para la semana que empieza (hoy es ${fecha(ctx.now)}).

Objetivo: ${v(c, 'goal')}
Nivel: ${v(c, 'level', 'Principiante')}
Días por semana: ${v(c, 'days', '3')}
Minutos por sesión: ${v(c, 'minutes', '45')}
Cuándo puedo entrenar: ${v(c, 'schedule')}
Material: ${v(c, 'equipment')}
Lesiones/limitaciones: ${v(c, 'limits', 'ninguna')}

Estructura:
## Resumen de la semana
Tabla: Día | Hora | Sesión | Duración
## Sesiones
Para cada sesión: calentamiento, tabla Ejercicio | Series | Repeticiones/tiempo | Descanso | Nota técnica, y vuelta a la calma.
## Progresión
Cómo subir la dificultad respecto a la semana anterior.
## Consejos
Descanso, alimentación básica e hidratación (generales, sin dietas extremas).

Adapta los ejercicios a las lesiones indicadas y añade al final una línea recordando consultar a un profesional sanitario si hay dolor.${prev(ctx, 'Planes de semanas anteriores (progresa a partir de ellos)')}`,
  },
];

AGENTS.push({
  kind: 'tiktok_factory',
  name: 'Fábrica de vídeos TikTok',
  short: 'Ideas → vídeo → aviso para subirlo',
  description: 'Cadena de tres trabajadores: el de contenido busca la idea, el de vídeo escribe el guion y el publicador monta un vídeo animado con voz y subtítulos. Te avisa para subirlo a TikTok con un toque. (Necesita cuenta y el servidor activo.)',
  icon: 'full',
  role: 'Asistente',
  schedule: { type: 'weekly', weekday: 2, time: '10:00' },
  effort: 'medium',
  fields: [
    { key: 'topic', label: 'Tema del canal', type: 'text', placeholder: 'Ej.: economía cotidiana, curiosidades de tiendas y precios', required: true },
    { key: 'audience', label: 'Público', type: 'text', placeholder: 'Ej.: jóvenes de España que quieren entender el dinero' },
    { key: 'duration', label: 'Duración', type: 'select', options: ['60 segundos', '45 segundos', '90 segundos', '30 segundos'] },
    { key: 'voice', label: 'Voz', type: 'select', options: ['Puck', 'Charon', 'Kore', 'Fenrir', 'Aoede'], hint: 'Voces de Google (gratis con tu clave de Gemini).' },
  ],
  webSearches: () => 0,
  title: (c) => `Vídeo TikTok: ${v(c, 'topic', '')}`.slice(0, 100),
  prompt: () => '',
});

export const agentByKind = (k: string) => AGENTS.find((a) => a.kind === k);

/** Tarea libre (creada a mano): el trabajador hace lo que se le pide. */
export function generalPrompt(task: Pick<Task, 'title' | 'description'>, ctx: AgentContext) {
  return `Tarea: ${task.title}
${task.description ? `Detalles: ${task.description}\n` : ''}Fecha: ${fecha(ctx.now)}

Hazla lo mejor posible y entrega directamente el resultado. Si la tarea requiere acceder a algo que no puedes (por ejemplo, el correo del usuario), di qué no puedes hacer y entrega lo más útil posible en su lugar (borradores, plantillas, pasos).`;
}

/* --------------------------------------------------------------- horarios */

export const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const NEVER = '9999-12-31T00:00:00.000Z';

export function describeSchedule(s: Schedule | null, intervalMinutes?: number): string {
  if (!s) return intervalMinutes ? `cada ${intervalMinutes} min` : 'manual';
  switch (s.type) {
    case 'daily': return `cada día a las ${s.time}`;
    case 'weekly': return `cada ${WEEKDAYS[s.weekday]} a las ${s.time}`;
    case 'interval': return s.minutes < 60 ? `cada ${s.minutes} min` : `cada ${s.minutes / 60} h`;
    case 'manual': return 'solo cuando lo ejecutes';
  }
}

/** Próxima ejecución estrictamente posterior a `from`. */
export function nextRun(s: Schedule | null, from: Date, intervalMinutes = 60): string {
  if (!s) return new Date(from.getTime() + intervalMinutes * 60_000).toISOString();
  if (s.type === 'manual') return NEVER;
  if (s.type === 'interval') return new Date(from.getTime() + s.minutes * 60_000).toISOString();
  const [h, m] = s.time.split(':').map(Number);
  const d = new Date(from);
  d.setHours(h || 0, m || 0, 0, 0);
  if (s.type === 'daily') {
    if (d <= from) d.setDate(d.getDate() + 1);
  } else {
    let add = (s.weekday - d.getDay() + 7) % 7;
    if (add === 0 && d <= from) add = 7;
    d.setDate(d.getDate() + add);
  }
  return d.toISOString();
}
