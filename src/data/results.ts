import type { Task } from './types';

/** Hash FNV-1a: determinista en todos los dispositivos. */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/**
 * Resultado simulado de una tarea. Es determinista (depende solo del id) para
 * que dos dispositivos que completen la misma tarea produzcan el mismo texto.
 * Aquí se conectaría el motor real de ejecución (IA, integraciones, etc.).
 */
export function generateResult(task: Task): string {
  const h = hash(task.id);
  const n = (k: number, m: number) => ((h >>> k) % m) + 1;
  const t = task.title.toLowerCase();
  if (/(informe|report|resumen)/.test(t))
    return `Informe listo: ${n(1, 12)} secciones, ${n(3, 40)} datos clave y ${n(5, 5)} recomendaciones.`;
  if (/(correo|email|mail|mensaje)/.test(t))
    return `${n(2, 30)} correos revisados, ${n(4, 8)} respondidos y ${n(6, 4)} marcados como importantes.`;
  if (/(dato|excel|hoja|csv|tabla)/.test(t))
    return `${n(1, 900) + 100} filas procesadas, ${n(3, 15)} duplicados eliminados.`;
  if (/(web|seo|página|pagina)/.test(t))
    return `${n(2, 20)} páginas analizadas; puntuación media ${60 + n(4, 39)}/100.`;
  if (/(copia|backup|respaldo)/.test(t))
    return `Copia de seguridad completada (${n(1, 900)} MB, verificada).`;
  return `Tarea completada con éxito en ${n(1, 5)} pasos.`;
}
