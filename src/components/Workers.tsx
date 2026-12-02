import { useState } from 'react';
import { actions } from '../data/store';
import { useRooms, useTasks, useWorkers, workerStatus } from '../data/selectors';
import type { ID } from '../data/types';
import { ui } from '../ui';
import { Avatar, Empty } from './common';
import { Icon } from './Icon';
import { TaskList, isActive } from './Tasks';

const STATUS = { working: 'Trabajando', queued: 'Con tareas en cola', idle: 'Libre' } as const;

export function WorkersPanel({ onLocate }: { onLocate?: (id: ID) => void }) {
  const workers = useWorkers();
  const tasks = useTasks();
  const rooms = useRooms();
  return (
    <div className="stack">
      <div className="row wrap between">
        <p className="muted">{workers.length} trabajadores en {rooms.length} habitaciones</p>
        <button className="btn primary" onClick={() => ui.openSheet({ kind: 'hire' })}><Icon name="plus" /> Contratar</button>
      </div>
      <ul className="worker-grid">
        {workers.map((w) => {
          const st = workerStatus(w, tasks);
          return (
            <li key={w.id}>
              <button className="worker-card" onClick={() => { ui.selectWorker(w.id); onLocate?.(w.id); ui.openSheet({ kind: 'worker', id: w.id }); }}>
                <Avatar worker={w} size={52} status={st} />
                <span className="wc-text">
                  <b>{w.name}</b>
                  <small>{w.role}</small>
                  <small className="muted">{rooms.find((r) => r.id === w.room_id)?.name} · Nv. {w.level} · {STATUS[st]}</small>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function WorkerDetail({ id, onLocate }: { id: ID; onLocate?: (id: ID) => void }) {
  const w = useWorkers().find((x) => x.id === id);
  const tasks = useTasks();
  const rooms = useRooms();
  const [confirm, setConfirm] = useState(false);
  if (!w) return <Empty>Este trabajador ya no está en el equipo.</Empty>;
  const st = workerStatus(w, tasks);
  return (
    <div className="stack">
      <div className="worker-hero">
        <Avatar worker={w} size={84} status={st} />
        <div>
          <h3>{w.name}</h3>
          <p>{w.role}</p>
          <p className="muted">Nivel {w.level} · {w.tasks_done} tareas completadas · {STATUS[st]}</p>
          <span className="xp" aria-label={`Progreso al siguiente nivel: ${w.tasks_done % 5} de 5`}><i style={{ width: `${(w.tasks_done % 5) * 20}%` }} /></span>
        </div>
      </div>
      <div className="row wrap">
        <button className="btn primary" onClick={() => ui.openSheet({ kind: 'new-task', workerId: w.id })}><Icon name="plus" /> Asignar tarea</button>
        {onLocate && <button className="btn" onClick={() => onLocate(w.id)}><Icon name="pin" /> Ver en el mapa</button>}
      </div>
      <label>Habitación
        <select value={w.room_id} onChange={(e) => { actions.moveWorker(w.id, e.target.value); ui.toast(`${w.name} se ha trasladado`); }}>
          {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </label>
      <h3 className="h-sec">Tareas de {w.name}</h3>
      <TaskList filter={(t) => t.worker_id === w.id && isActive(t)} empty="Sin tareas pendientes." />
      <h3 className="h-sec">Últimos resultados</h3>
      <TaskList filter={(t) => t.worker_id === w.id && !isActive(t)} limit={5} empty="Todavía no hay resultados." />
      <div className="danger-zone">
        {confirm
          ? <div className="row wrap"><span>¿Seguro?</span><button className="btn danger" onClick={() => { actions.fireWorker(w.id); ui.closeSheet(); }}>Sí, despedir</button><button className="btn" onClick={() => setConfirm(false)}>Cancelar</button></div>
          : <button className="btn ghost" onClick={() => setConfirm(true)}><Icon name="trash" /> Despedir a {w.name}</button>}
      </div>
    </div>
  );
}

export function HireForm() {
  const rooms = useRooms();
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [room, setRoom] = useState(rooms[0]?.id ?? '');
  return (
    <form className="form" onSubmit={(e) => {
      e.preventDefault();
      if (!name.trim() || !room) return;
      actions.hireWorker({ name, role, room_id: room });
      ui.toast(`¡${name} contratado/a!`);
      ui.closeSheet();
    }}>
      <label>Nombre<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={24} autoFocus /></label>
      <label>Rol<input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Ej.: Analista, Redactor…" maxLength={40} /></label>
      <label>Habitación
        <select value={room} onChange={(e) => setRoom(e.target.value)}>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
      </label>
      <button className="btn primary big" type="submit"><Icon name="plus" /> Contratar</button>
    </form>
  );
}

/** Acceso rápido a trabajadores (dock de escritorio / carrusel móvil). */
export function WorkerDock({ onPick, roomId }: { onPick: (id: ID) => void; roomId?: ID | null }) {
  const workers = useWorkers().filter((w) => !roomId || w.room_id === roomId);
  const tasks = useTasks();
  if (!workers.length) return <Empty>No hay nadie en esta habitación.</Empty>;
  return (
    <ul className="worker-dock" aria-label="Acceso rápido a trabajadores">
      {workers.map((w) => {
        const st = workerStatus(w, tasks);
        return (
          <li key={w.id}>
            <button onClick={() => onPick(w.id)} title={`${w.name} — ${STATUS[st]}`}>
              <Avatar worker={w} size={44} status={st} />
              <span>{w.name}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
