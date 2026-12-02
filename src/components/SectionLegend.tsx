import { useMemo, useState } from 'react';
import { useStore } from '../data/store';
import { useRooms, useTasks, useWorkers } from '../data/selectors';
import type { ID } from '../data/types';
import { ROOM_COLORS } from '../engine/sprites';

/** Panel «Secciones» del mapa: color de cada sala, quién trabaja y cuántos agentes tiene. */
export function SectionLegend({ onFocus }: { onFocus: (roomId: ID) => void }) {
  const rooms = useRooms();
  const workers = useWorkers();
  const tasks = useTasks();
  const automations = useStore((s) => s.automations);
  const [open, setOpen] = useState(true);

  const stats = useMemo(() => {
    const running = new Set(tasks.filter((t) => t.status === 'running').map((t) => t.worker_id));
    const autos = Object.values(automations);
    return rooms.map((r) => {
      const ws = workers.filter((w) => w.room_id === r.id);
      const ids = new Set(ws.map((w) => w.id));
      return {
        room: r,
        workers: ws.length,
        busy: ws.filter((w) => running.has(w.id)).length,
        agents: autos.filter((a) => a.worker_id && ids.has(a.worker_id)).length,
      };
    });
  }, [rooms, workers, tasks, automations]);

  const totalAgents = Object.keys(automations).length;
  return (
    <aside className={`legend ${open ? 'open' : ''}`} aria-label="Secciones">
      <button className="legend-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        Secciones <span aria-hidden>{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <>
          <ul>
            {stats.map(({ room, workers: n, busy, agents }) => (
              <li key={room.id}>
                <button onClick={() => onFocus(room.id)} title={`Ir a ${room.name}`}>
                  <i style={{ background: ROOM_COLORS[room.kind] }} />
                  <span className="lg-name">{room.name}</span>
                  <span className="lg-meta">{busy ? <b>{busy}⚙</b> : null} {n}👤{agents ? ` · ${agents}⚡` : ''}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="legend-foot">Trabajadores {workers.length} · Agentes {totalAgents}</p>
        </>
      )}
    </aside>
  );
}
