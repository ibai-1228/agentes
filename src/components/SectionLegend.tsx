import { useMemo, useState } from 'react';
import { useStore } from '../data/store';
import { useRooms, useTasks, useWorkers } from '../data/selectors';
import type { ID } from '../data/types';
import { ROOM_COLORS } from '../engine/sprites';
import { AGENT_ROOM_KIND } from '../engine/WorldEngine';
import type { AgentKind } from '../data/types';

/** Panel «Secciones» del mapa: color de cada sala, quién trabaja y cuántos agentes tiene. */
export function SectionLegend({ onFocus }: { onFocus: (roomId: ID) => void }) {
  const rooms = useRooms();
  const workers = useWorkers();
  const tasks = useTasks();
  const automations = useStore((s) => s.automations);
  const [open, setOpen] = useState(true);

  const stats = useMemo(() => {
    const autos = Object.values(automations);
    const firstOfKind = new Map<string, ID>();
    for (const r of rooms) if (!firstOfKind.has(r.kind)) firstOfKind.set(r.kind, r.id);
    // Sala donde trabaja cada automatización: la de su sección (o la del trabajador).
    const sectionOf = (autoId: ID | null, workerId: ID | null): ID | undefined => {
      const au = autoId ? automations[autoId] : undefined;
      const k = au ? AGENT_ROOM_KIND[au.kind as AgentKind] : undefined;
      return (k && firstOfKind.get(k)) || workers.find((w) => w.id === (au?.worker_id ?? workerId))?.room_id;
    };
    const busyIn = new Map<ID, number>();
    for (const t of tasks) if (t.status === 'running') { const r = sectionOf(t.automation_id, t.worker_id); if (r) busyIn.set(r, (busyIn.get(r) ?? 0) + 1); }
    return rooms.map((r) => ({
      room: r,
      workers: workers.filter((w) => w.room_id === r.id).length,
      busy: busyIn.get(r.id) ?? 0,
      agents: autos.filter((a) => sectionOf(a.id, a.worker_id) === r.id).length,
    }));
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
