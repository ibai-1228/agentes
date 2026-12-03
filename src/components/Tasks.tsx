import { useEffect, useState } from 'react';
import { Markdown, plainText, section } from './Markdown';
import { actions, useStore } from '../data/store';
import { useAiPrefs } from '../ai/settings';
import { timeAgo, useTasks, useWorkers } from '../data/selectors';
import type { ID, Priority, Task, TaskStatus } from '../data/types';
import { useNow } from '../hooks/useNow';
import { ui } from '../ui';
import { Avatar, Empty } from './common';
import { Icon } from './Icon';

export function TaskComposer({ workerId = null, onDone }: { workerId?: ID | null; onDone?: () => void }) {
  const workers = useWorkers();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [worker, setWorker] = useState<ID | ''>(workerId ?? '');
  const [priority, setPriority] = useState<Priority>('normal');

  return (
    <form className="form" onSubmit={(e) => {
      e.preventDefault();
      if (!title.trim()) return;
      actions.createTask({ title, description, worker_id: worker || null, priority });
      ui.toast('Tarea creada · visible en todos tus dispositivos');
      setTitle(''); setDescription('');
      onDone?.();
    }}>
      <label>Título
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej.: Preparar informe de ventas" required maxLength={120} enterKeyHint="next" autoFocus />
      </label>
      <label>Detalles (opcional)
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={1000} />
      </label>
      <label>Trabajador
        <select value={worker} onChange={(e) => setWorker(e.target.value)}>
          <option value="">Asignación automática (el primero libre)</option>
          {workers.map((w) => <option key={w.id} value={w.id}>{w.name} — {w.role}</option>)}
        </select>
      </label>
      <fieldset className="segmented" aria-label="Prioridad">
        <legend>Prioridad</legend>
        {(['low', 'normal', 'high'] as Priority[]).map((p) => (
          <label key={p} className={priority === p ? 'on' : ''}>
            <input type="radio" name="prio" value={p} checked={priority === p} onChange={() => setPriority(p)} />
            {p === 'low' ? 'Baja' : p === 'normal' ? 'Normal' : 'Alta'}
          </label>
        ))}
      </fieldset>
      <button className="btn primary big" type="submit"><Icon name="plus" /> Crear tarea</button>
    </form>
  );
}

const STATUS_TEXT: Record<TaskStatus, string> = { pending: 'En cola', running: 'En curso', done: 'Completada', failed: 'Fallida' };

export function TaskItem({ task }: { task: Task }) {
  const workers = useWorkers();
  const now = useNow(task.status === 'running', 250);
  const w = workers.find((x) => x.id === task.worker_id);
  const p = task.status === 'running' && task.started_at ? Math.min(0.95, (now - Date.parse(task.started_at)) / task.duration_ms) : task.status === 'done' ? 1 : 0;
  const ai = task.payload?.mode === 'ai';
  const cloud = useStore((st) => st.backendKind === 'cloud');
  const prefs = useAiPrefs();
  const aiOn = (prefs.provider === 'gemini' ? prefs.geminiKey : prefs.apiKey).trim().length > 20;
  return (
    <li className={`task-item ${task.status} prio-${task.priority}`}>
      <button className="task-main" onClick={() => ui.openSheet({ kind: 'task', id: task.id })}>
        {w ? <Avatar worker={w} size={36} /> : <span className="avatar empty" style={{ width: 36, height: 36 }}>?</span>}
        <span className="task-text">
          <b>{task.title}</b>
          <small>
            <span className={`pill ${task.status}`}>{STATUS_TEXT[task.status]}</span>
            {task.priority === 'high' && <span className="pill high">Alta</span>}
            {task.automation_id && <span className="pill auto"><Icon name="bolt" size={10} /> Auto</span>}
            {ai && <span className="pill ai">IA</span>}
            <span>{w?.name ?? 'Sin asignar'} · {timeAgo(task.completed_at ?? task.created_at, now)}</span>
          </small>
          {task.status === 'running' && <span className="bar" role="progressbar" aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${p * 100}%` }} /></span>}
          {task.status === 'running' && ai && <span className="result muted">Trabajando con IA… puede tardar un par de minutos.</span>}
          {task.status === 'pending' && cloud && !aiOn && <span className="result muted">En cola: la hará el servidor en los próximos minutos.</span>}
          {task.result && task.status !== 'running' && <span className="result clamp">{plainText(task.result).slice(0, 220)}</span>}
        </span>
      </button>
    </li>
  );
}

export function TaskList({ filter, limit, empty }: { filter: (t: Task) => boolean; limit?: number; empty?: string }) {
  const tasks = useTasks().filter(filter);
  const shown = limit ? tasks.slice(0, limit) : tasks;
  if (!shown.length) return <Empty>{empty ?? 'No hay tareas.'}</Empty>;
  return <ul className="task-list">{shown.map((t) => <TaskItem key={t.id} task={t} />)}</ul>;
}

export const isActive = (t: Task) => t.status === 'pending' || t.status === 'running';
export const isFinished = (t: Task) => t.status === 'done' || t.status === 'failed';

export function TaskDetail({ id }: { id: ID }) {
  const task = useTasks().find((t) => t.id === id);
  const workers = useWorkers();
  if (!task) return <Empty>La tarea ya no existe (quizá se eliminó desde otro dispositivo).</Empty>;
  const w = workers.find((x) => x.id === task.worker_id);
  return (
    <div className="stack">
      <ul className="task-list"><TaskItem task={task} /></ul>
      {task.description && <p className="prose">{task.description}</p>}
      <dl className="kv">
        <dt>Estado</dt><dd>{STATUS_TEXT[task.status]}</dd>
        <dt>Trabajador</dt><dd>{w?.name ?? 'Asignación automática'}</dd>
        <dt>Creada</dt><dd>{new Date(task.created_at).toLocaleString('es')}</dd>
        {task.completed_at && <><dt>Terminada</dt><dd>{new Date(task.completed_at).toLocaleString('es')}</dd></>}
      </dl>
      {task.result && <ResultBox task={task} />}
      <div className="row wrap">
        {task.status === 'failed' && <button className="btn primary" onClick={() => actions.retryTask(task.id)}><Icon name="retry" /> Reintentar</button>}
        {task.status !== 'running' && (
          <button className="btn danger" onClick={() => { actions.deleteTask(task.id); ui.closeSheet(); ui.toast('Tarea eliminada'); }}>
            <Icon name="trash" /> Eliminar
          </button>
        )}
      </div>
    </div>
  );
}

export function TasksPanel() {
  const [tab, setTab] = useState<'active' | 'done'>('active');
  return (
    <div className="stack">
      <div className="row wrap between">
        <div className="segmented tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'active'} className={tab === 'active' ? 'on' : ''} onClick={() => setTab('active')}>Pendientes</button>
          <button role="tab" aria-selected={tab === 'done'} className={tab === 'done' ? 'on' : ''} onClick={() => setTab('done')}>Resultados</button>
        </div>
        <button className="btn primary" onClick={() => ui.openSheet({ kind: 'new-task' })}><Icon name="plus" /> Nueva tarea</button>
      </div>
      {tab === 'active'
        ? <TaskList filter={isActive} empty="No hay tareas pendientes. ¡Crea una!" />
        : <TaskList filter={isFinished} empty="Aún no hay resultados." />}
    </div>
  );
}

export function HistoryPanel() {
  const tasks = useTasks().filter(isFinished);
  return (
    <div className="stack">
      <div className="row wrap between">
        <p className="muted">{tasks.length} tareas terminadas</p>
        {tasks.some((t) => t.status === 'done') && <button className="btn" onClick={() => { actions.clearDone(); ui.toast('Historial limpiado'); }}>Limpiar completadas</button>}
      </div>
      <TaskList filter={isFinished} empty="El historial está vacío." />
    </div>
  );
}

function ResultBox({ task }: { task: Task }) {
  const [speaking, setSpeaking] = useState(false);
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const narration = section(task.result ?? '', 'Narraci[oó]n');
  useEffect(() => () => { if (canSpeak) speechSynthesis.cancel(); }, [canSpeak]);

  const speak = () => {
    if (speaking) { speechSynthesis.cancel(); setSpeaking(false); return; }
    const u = new SpeechSynthesisUtterance(plainText(narration || task.result || ''));
    u.lang = 'es-ES';
    const voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith('es'));
    if (voice) u.voice = voice;
    u.rate = 1.02;
    u.onend = u.onerror = () => setSpeaking(false);
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
    setSpeaking(true);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(task.result ?? ''); ui.toast('Copiado'); } catch { ui.toast('No se pudo copiar'); }
  };
  const download = () => {
    const blob = new Blob([`# ${task.title}\n\n${task.result ?? ''}`], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${task.title.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 60)}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className={`result-box ${task.status}`}>
      <div className="row wrap between">
        <h3>{task.status === 'failed' ? 'Motivo' : 'Resultado'}</h3>
        {task.status === 'done' && (
          <div className="row wrap">
            {canSpeak && (narration || task.payload?.kind === 'video_creator') && (
              <button className="btn small" onClick={speak}><Icon name={speaking ? 'close' : 'activity'} size={14} /> {speaking ? 'Parar' : 'Escuchar narración'}</button>
            )}
            <button className="btn small" onClick={copy}>Copiar</button>
            <button className="btn small" onClick={download}><Icon name="download" size={14} /> Descargar</button>
          </div>
        )}
      </div>
      {task.payload?.kind === 'chain_render' && task.payload.config?.videoUrl && <VideoShare task={task} />}
      <Markdown text={task.result ?? ''} />
    </div>
  );
}

/** Vídeo terminado: verlo, subirlo a TikTok con un toque (hoja de compartir del móvil) o guardarlo. */
function VideoShare({ task }: { task: Task }) {
  const url = task.payload!.config.videoUrl;
  const caption = task.payload!.config.caption || task.title;
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  // Se descarga antes de pulsar: así el botón comparte al instante (iOS exige que sea al tocar).
  useEffect(() => {
    let alive = true;
    fetch(url).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
      .then((b) => { if (alive) { setFile(new File([b], 'pixel-workers.mp4', { type: 'video/mp4' })); setState('ready'); } })
      .catch(() => alive && setState('error'));
    return () => { alive = false; };
  }, [url]);
  const canShareFile = !!file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });

  const share = async () => {
    try { await navigator.clipboard.writeText(caption); } catch { /* */ }
    try {
      await navigator.share({ files: [file!], text: caption });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') ui.toast('No se pudo abrir la hoja de compartir');
    }
  };
  return (
    <div className="video-share">
      <video src={url} controls playsInline preload="metadata" />
      <div className="row wrap">
        {canShareFile
          ? <button className="btn primary big" onClick={() => void share()}>🎵 Subir a TikTok</button>
          : <a className="btn primary big" href={url} target="_blank" rel="noopener noreferrer">⬇️ Descargar vídeo</a>}
        <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(caption); ui.toast('Texto copiado'); } catch { ui.toast('No se pudo copiar'); } }}>Copiar texto</button>
      </div>
      <small className="muted">
        {state === 'loading' ? 'Preparando el vídeo…' : state === 'error' ? 'No se pudo descargar el vídeo (¿enlace caducado?).'
          : canShareFile ? 'Al pulsar, el texto se copia y se abre el menú de compartir: elige TikTok, pega el texto y publica.' : 'Descárgalo y súbelo desde la app de TikTok.'}
      </small>
    </div>
  );
}
