import { useState } from 'react';
import { actions } from '../data/store';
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
  const p = task.status === 'running' && task.started_at ? Math.min(1, (now - Date.parse(task.started_at)) / task.duration_ms) : task.status === 'done' ? 1 : 0;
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
            <span>{w?.name ?? 'Sin asignar'} · {timeAgo(task.completed_at ?? task.created_at, now)}</span>
          </small>
          {task.status === 'running' && <span className="bar" role="progressbar" aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${p * 100}%` }} /></span>}
          {task.result && task.status !== 'running' && <span className="result">{task.result}</span>}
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
      {task.result && <div className="result-box"><h3>Resultado</h3><p>{task.result}</p></div>}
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
