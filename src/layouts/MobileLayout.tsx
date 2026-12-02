import { useEffect, useRef, useState } from 'react';
import { ActivityFeed } from '../components/Activity';
import { CalendarBanner } from '../components/Calendar';
import { Stat, SyncBadge } from '../components/common';
import { Icon, type IconName } from '../components/Icon';
import { SettingsPanel } from '../components/Settings';
import { SheetHost } from '../components/SheetHost';
import { HistoryPanel, TaskList, TasksPanel, isActive } from '../components/Tasks';
import { WorkerDock } from '../components/Workers';
import { ROOM_COLORS } from '../engine/sprites';
import { WorldCanvas, type WorldHandle } from '../components/WorldCanvas';
import { useSettings } from '../data/store';
import { useRooms, useStats } from '../data/selectors';
import type { ID } from '../data/types';
import { useDevice } from '../hooks/useDevice';
import { ui, useUI, type MobileTab } from '../ui';

const TABS: { id: MobileTab; label: string; icon: IconName }[] = [
  { id: 'home', label: 'Inicio', icon: 'home' },
  { id: 'rooms', label: 'Habitaciones', icon: 'rooms' },
  { id: 'activity', label: 'Actividad', icon: 'activity' },
  { id: 'profile', label: 'Perfil', icon: 'profile' },
];

/** Móvil / tablet vertical: navegación inferior, contenido vertical, hojas inferiores. */
export function MobileLayout() {
  const tab = useUI((s) => s.tab);
  const fullscreen = useUI((s) => s.fullscreen);
  const go = (t: MobileTab) => { ui.set({ tab: t }); window.scrollTo(0, 0); };
  const locate = (id: ID) => ui.set({ tab: 'rooms', selectedWorkerId: id, pendingLocate: id });

  return (
    <div className={`mob ${fullscreen ? 'is-full' : ''}`}>
      {!fullscreen && (
        <header className="mob-top">
          <span className="brand sm"><span className="logo" aria-hidden /> {TABS.find((t) => t.id === tab)?.label}</span>
          <SyncBadge compact />
        </header>
      )}
      <main className={`mob-main tab-${tab}`}>
        {tab === 'home' && <HomeTab go={go} />}
        {tab === 'rooms' && <RoomsTab />}
        {tab === 'activity' && <ActivityTab />}
        {tab === 'profile' && <SettingsPanel />}
      </main>
      {tab === 'rooms' && !fullscreen && (
        <button className="fab" onClick={() => ui.openSheet({ kind: 'new-task' })} aria-label="Nueva tarea"><Icon name="plus" size={26} /></button>
      )}
      {!fullscreen && (
        <nav className="bottom-nav" aria-label="Navegación principal">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'on' : ''} aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)}>
              <Icon name={t.icon} size={24} /><span>{t.label}</span>
            </button>
          ))}
        </nav>
      )}
      <SheetHost onLocate={locate} />
    </div>
  );
}

function HomeTab({ go }: { go: (t: MobileTab) => void }) {
  const stats = useStats();
  const s = useSettings();
  const h = new Date().getHours();
  return (
    <div className="stack">
      <CalendarBanner />
      <h1 className="hello">{h < 13 ? 'Buenos días' : h < 21 ? 'Buenas tardes' : 'Buenas noches'}, {s.display_name}</h1>
      <div className="stats">
        <Stat label="trabajando" value={stats.running} tone="lime" />
        <Stat label="en cola" value={stats.pending} tone="yellow" />
        <Stat label="hechas hoy" value={stats.doneToday} tone="sky" />
      </div>
      <button className="mini-map" onClick={() => go('rooms')} aria-label="Abrir habitaciones">
        <WorldCanvas mode="world" label="Vista general de la oficina" />
        <span className="mini-map-cta">Explorar habitaciones <Icon name="right" size={14} /></span>
      </button>
      <div className="quick">
        <button onClick={() => ui.openSheet({ kind: 'new-task' })}><Icon name="plus" size={24} /><span>Nueva tarea</span></button>
        <button onClick={() => ui.openSheet({ kind: 'workers' })}><Icon name="workers" size={24} /><span>Trabajadores</span></button>
        <button onClick={() => ui.openSheet({ kind: 'automations' })}><Icon name="bolt" size={24} /><span>Automatizar</span></button>
        <button onClick={() => { ui.set({ tab: 'activity' }); }}><Icon name="history" size={24} /><span>Resultados</span></button>
      </div>
      <h2 className="h-sec">Tareas pendientes</h2>
      <TaskList filter={isActive} limit={8} empty="No hay tareas pendientes. Pulsa + para crear una." />
    </div>
  );
}

function RoomsTab() {
  const rooms = useRooms();
  const { portrait } = useDevice();
  const fullscreen = useUI((s) => s.fullscreen);
  const pendingLocate = useUI((s) => s.pendingLocate);
  const [roomId, setRoomId] = useState<ID | null>(null);
  const world = useRef<WorldHandle>(null);
  const shell = useRef<HTMLDivElement>(null);
  const chips = useRef<HTMLDivElement>(null);
  const current = rooms.find((r) => r.id === roomId) ?? rooms[0];
  const idx = current ? rooms.indexOf(current) : 0;

  useEffect(() => {
    if (!pendingLocate) return;
    ui.set({ pendingLocate: null });
    setTimeout(() => world.current?.focusWorker(pendingLocate), 50);
  }, [pendingLocate]);

  useEffect(() => {
    // mantener visible el chip activo
    chips.current?.querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [current?.id]);

  const goRoom = (i: number) => { const r = rooms[(i + rooms.length) % rooms.length]; if (r) setRoomId(r.id); };

  const toggleFull = async () => {
    const next = !fullscreen;
    ui.set({ fullscreen: next });
    try {
      // API nativa si existe (Android/escritorio); en iPhone, CSS a pantalla completa.
      if (next && shell.current?.requestFullscreen) await shell.current.requestFullscreen();
      else if (!next && document.fullscreenElement) await document.exitFullscreen();
    } catch { /* sin permiso: queda el modo CSS */ }
  };
  useEffect(() => {
    const f = () => { if (!document.fullscreenElement && useUI.getState().fullscreen) ui.set({ fullscreen: false }); };
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);

  if (!current) return null;
  return (
    <div className={`rooms-tab ${portrait ? 'portrait' : 'landscape'}`}>
      {!fullscreen && (
        <div className="room-chips" ref={chips} role="tablist" aria-label="Habitaciones">
          {rooms.map((r) => (
            <button key={r.id} role="tab" aria-selected={r.id === current.id} className={r.id === current.id ? 'on' : ''} onClick={() => setRoomId(r.id)}><i className="chip-dot" style={{ background: ROOM_COLORS[r.kind] }} />{r.name}</button>
          ))}
        </div>
      )}
      <div className={`room-stage ${fullscreen ? 'full' : ''}`} ref={shell}>
        <WorldCanvas ref={world} mode="room" roomId={current.id} onRoomChange={setRoomId}
          label={`Habitación ${current.name}. Desliza para cambiar de habitación, pellizca para hacer zoom.`} />
        <div className="room-overlay">
          <button className="icon-btn glass" onClick={() => goRoom(idx - 1)} aria-label="Habitación anterior"><Icon name="left" /></button>
          <span className="room-name">{current.name} <small>{idx + 1}/{rooms.length}</small></span>
          <button className="icon-btn glass" onClick={() => goRoom(idx + 1)} aria-label="Habitación siguiente"><Icon name="right" /></button>
        </div>
        <div className="room-tools">
          <button className="icon-btn glass" onClick={() => world.current?.zoomOut()} aria-label="Alejar"><Icon name="minus" /></button>
          <button className="icon-btn glass" onClick={() => world.current?.zoomIn()} aria-label="Acercar"><Icon name="plus" /></button>
          <button className="icon-btn glass" onClick={toggleFull} aria-label={fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}><Icon name={fullscreen ? 'close' : 'full'} /></button>
        </div>
        <div className="dots" aria-hidden>{rooms.map((r) => <i key={r.id} className={r.id === current.id ? 'on' : ''} />)}</div>
      </div>
      {!fullscreen && (
        <section className="room-people">
          <h2 className="h-sec">En {current.name}</h2>
          <WorkerDock roomId={current.id} onPick={(id) => { ui.selectWorker(id); ui.openSheet({ kind: 'worker', id }); }} />
        </section>
      )}
    </div>
  );
}

function ActivityTab() {
  const [tab, setTab] = useState<'feed' | 'tasks' | 'history'>('feed');
  return (
    <div className="stack">
      <div className="segmented tabs full" role="tablist">
        <button role="tab" aria-selected={tab === 'feed'} className={tab === 'feed' ? 'on' : ''} onClick={() => setTab('feed')}>Actividad</button>
        <button role="tab" aria-selected={tab === 'tasks'} className={tab === 'tasks' ? 'on' : ''} onClick={() => setTab('tasks')}>Tareas</button>
        <button role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'on' : ''} onClick={() => setTab('history')}>Historial</button>
      </div>
      {tab === 'feed' && <ActivityFeed />}
      {tab === 'tasks' && <TasksPanel />}
      {tab === 'history' && <HistoryPanel />}
    </div>
  );
}
