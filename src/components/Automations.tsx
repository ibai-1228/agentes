import { useState } from 'react';
import { actions, useStore } from '../data/store';
import { timeAgo, useWorkers } from '../data/selectors';
import type { ID } from '../data/types';
import { useNow } from '../hooks/useNow';
import { ui } from '../ui';
import { Empty } from './common';
import { Icon } from './Icon';

function until(iso: string, now: number) {
  const s = Math.round((Date.parse(iso) - now) / 1000);
  if (s <= 0) return 'ahora';
  if (s < 60) return `en ${s} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `en ${m} min` : `en ${Math.round(m / 60)} h`;
}

export function AutomationsPanel() {
  const autos = Object.values(useStore((s) => s.automations)).sort((a, b) => a.name.localeCompare(b.name));
  const workers = useWorkers();
  const now = useNow(true, 1000);
  const [adding, setAdding] = useState(false);
  return (
    <div className="stack">
      <div className="row wrap between">
        <p className="muted">Tareas que se crean solas cada cierto tiempo. Se sincronizan entre dispositivos y nunca se duplican.</p>
        <button className="btn primary" onClick={() => setAdding((v) => !v)}><Icon name={adding ? 'close' : 'plus'} /> {adding ? 'Cancelar' : 'Nueva'}</button>
      </div>
      {adding && <AutomationForm onDone={() => setAdding(false)} />}
      {!autos.length && !adding && <Empty>No tienes automatizaciones.</Empty>}
      <ul className="auto-list">
        {autos.map((a) => (
          <li key={a.id} className={a.enabled ? 'on' : 'off'}>
            <div className="auto-text">
              <b><Icon name="bolt" size={14} /> {a.name}</b>
              <small>«{a.task_title}» → {workers.find((w) => w.id === a.worker_id)?.name ?? 'primer libre'} · cada {a.interval_minutes} min</small>
              <small className="muted">{a.enabled ? `Próxima ${until(a.next_run_at, now)}` : 'En pausa'}{a.last_run_at ? ` · última ${timeAgo(a.last_run_at, now)}` : ''}</small>
            </div>
            <div className="row">
              <button className={`switch ${a.enabled ? 'on' : ''}`} role="switch" aria-checked={a.enabled} aria-label={`Activar ${a.name}`} onClick={() => actions.toggleAutomation(a.id)}><i /></button>
              <button className="icon-btn" aria-label={`Eliminar ${a.name}`} onClick={() => { actions.deleteAutomation(a.id); ui.toast('Automatización eliminada'); }}><Icon name="trash" /></button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AutomationForm({ onDone }: { onDone: () => void }) {
  const workers = useWorkers();
  const [name, setName] = useState('');
  const [task, setTask] = useState('');
  const [worker, setWorker] = useState<ID | ''>('');
  const [mins, setMins] = useState(60);
  return (
    <form className="form card" onSubmit={(e) => {
      e.preventDefault();
      if (!name.trim() || !task.trim()) return;
      actions.createAutomation({ name: name.trim(), task_title: task.trim(), worker_id: worker || null, interval_minutes: mins });
      ui.toast('Automatización creada');
      onDone();
    }}>
      <label>Nombre<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Revisión de correo" required maxLength={60} autoFocus /></label>
      <label>Tarea a crear<input value={task} onChange={(e) => setTask(e.target.value)} placeholder="Ej.: Responder correos pendientes" required maxLength={120} /></label>
      <div className="grid2">
        <label>Trabajador
          <select value={worker} onChange={(e) => setWorker(e.target.value)}>
            <option value="">Primero libre</option>
            {workers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </label>
        <label>Cada
          <select value={mins} onChange={(e) => setMins(Number(e.target.value))}>
            {[1, 5, 15, 30, 60, 180, 720, 1440].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`}</option>)}
          </select>
        </label>
      </div>
      <button className="btn primary big" type="submit"><Icon name="bolt" /> Crear automatización</button>
    </form>
  );
}
