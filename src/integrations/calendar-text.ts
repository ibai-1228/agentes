export interface CalEvent { summary: string; start: string; end: string; allDay: boolean; location?: string }

/** Texto de eventos para el prompt del asistente (app y servidor). */
export function eventsToText(events: CalEvent[]) {
  if (!events.length) return '(ningún evento en los próximos 7 días)';
  const fmtDay = (d: Date) => d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' });
  const fmtH = (d: Date) => d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  return events.map((e) => {
    const s = new Date(e.allDay ? `${e.start}T00:00:00` : e.start);
    const t = e.allDay ? 'todo el día' : `${fmtH(s)}–${fmtH(new Date(e.end))}`;
    return `- ${fmtDay(s)}, ${t}: ${e.summary}${e.location ? ` (${e.location})` : ''}`;
  }).join('\n');
}

/** Solo eventos de hoy en adelante y una nota si la información es antigua. */
export function calendarForPrompt(cache: { fetchedAt: number; events: CalEvent[] } | null | undefined, now = Date.now()) {
  if (!cache) return null;
  const startToday = new Date(now); startToday.setHours(0, 0, 0, 0);
  const events = cache.events.filter((e) => new Date(e.allDay ? `${e.end}T00:00:00` : e.end).getTime() > startToday.getTime());
  const h = Math.round((now - cache.fetchedAt) / 3_600_000);
  return { text: eventsToText(events), note: h >= 1 ? `Eventos del calendario leídos hace ${h} h; puede haber cambios recientes.` : '' };
}
