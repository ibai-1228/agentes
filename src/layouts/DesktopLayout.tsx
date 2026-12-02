import { useRef } from 'react';
import { ActivityFeed } from '../components/Activity';
import { CalendarBanner } from '../components/Calendar';
import { AutomationsPanel } from '../components/Automations';
import { Stat, SyncBadge } from '../components/common';
import { Icon, type IconName } from '../components/Icon';
import { SettingsPanel } from '../components/Settings';
import { SheetHost } from '../components/SheetHost';
import { SectionLegend } from '../components/SectionLegend';
import { HistoryPanel, TaskList, TasksPanel, isActive } from '../components/Tasks';
import { WorkerDock, WorkersPanel } from '../components/Workers';
import { WorldCanvas, type WorldHandle } from '../components/WorldCanvas';
import { useSettings } from '../data/store';
import { useStats } from '../data/selectors';
import type { ID } from '../data/types';
import { ui, useUI, type Section } from '../ui';

const NAV: { id: Section; label: string; icon: IconName }[] = [
  { id: 'map', label: 'Mapa', icon: 'map' },
  { id: 'workers', label: 'Trabajadores', icon: 'workers' },
  { id: 'tasks', label: 'Tareas', icon: 'tasks' },
  { id: 'automations', label: 'Automatizaciones', icon: 'bolt' },
  { id: 'history', label: 'Historial', icon: 'history' },
  { id: 'settings', label: 'Ajustes', icon: 'settings' },
];

/** Ordenador / tablet horizontal: menú lateral + mapa central + panel de actividad. */
export function DesktopLayout() {
  const section = useUI((s) => s.section);
  const world = useRef<WorldHandle>(null);
  const stats = useStats();
  const settings = useSettings();
  const locate = (id: ID) => { ui.selectWorker(id); world.current?.focusWorker(id); };

  return (
    <div className="desk">
      <aside className="sidebar">
        <div className="brand"><span className="logo" aria-hidden /> <span>PIXEL<br />WORKERS</span></div>
        <nav aria-label="Secciones">
          {NAV.map((n) => (
            <button key={n.id} className={section === n.id ? 'on' : ''} aria-current={section === n.id ? 'page' : undefined}
              onClick={() => ui.set({ section: section === n.id && n.id !== 'map' ? 'map' : n.id })}>
              <Icon name={n.icon} /> <span>{n.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <SyncBadge />
          <span className="who">{settings.display_name}</span>
        </div>
      </aside>

      <main className="stage">
        <header className="topbar">
          <div className="stats">
            <Stat label="trabajando" value={stats.running} tone="lime" />
            <Stat label="en cola" value={stats.pending} tone="yellow" />
            <Stat label="hechas hoy" value={stats.doneToday} tone="sky" />
          </div>
          <div className="row">
            <div className="zoom" role="group" aria-label="Zoom del mapa">
              <button className="icon-btn" onClick={() => world.current?.zoomOut()} aria-label="Alejar" title="Alejar (−)"><Icon name="minus" /></button>
              <button className="icon-btn" onClick={() => world.current?.fit()} aria-label="Ver todo" title="Ver todo (0)"><Icon name="fit" /></button>
              <button className="icon-btn" onClick={() => world.current?.zoomIn()} aria-label="Acercar" title="Acercar (+)"><Icon name="plus" /></button>
            </div>
            <button className="btn primary" onClick={() => ui.openSheet({ kind: 'new-task' })}><Icon name="plus" /> Nueva tarea</button>
          </div>
        </header>

        <div className="map-wrap">
          <WorldCanvas ref={world} mode="world" label="Mapa de la oficina: arrastra para moverte, rueda para hacer zoom, clic en un trabajador para abrirlo" />
          <SectionLegend onFocus={(id) => world.current?.focusRoom(id)} />
          <p className="map-hint">Arrastra para moverte · rueda para zoom · doble clic en una sala para acercarte</p>
          {section !== 'map' && (
            <section className="section-panel" aria-label={NAV.find((n) => n.id === section)?.label}>
              <header>
                <h2><Icon name={NAV.find((n) => n.id === section)!.icon} /> {NAV.find((n) => n.id === section)?.label}</h2>
                <button className="icon-btn" onClick={() => ui.set({ section: 'map' })} aria-label="Cerrar panel"><Icon name="close" /></button>
              </header>
              <div className="section-body">
                {section === 'workers' && <WorkersPanel onLocate={locate} />}
                {section === 'tasks' && <TasksPanel />}
                {section === 'automations' && <AutomationsPanel />}
                {section === 'history' && <HistoryPanel />}
                {section === 'settings' && <SettingsPanel />}
              </div>
            </section>
          )}
        </div>

        <footer className="dock-bar">
          <WorkerDock onPick={(id) => { locate(id); ui.openSheet({ kind: 'worker', id }); }} />
        </footer>
      </main>

      <aside className="activity-panel" aria-label="Actividad">
        <h2><Icon name="activity" /> Actividad</h2>
        <div className="ap-scroll">
          <CalendarBanner />
          <h3 className="h-sec">En curso y en cola</h3>
          <TaskList filter={isActive} limit={6} empty="Nada pendiente." />
          <h3 className="h-sec">Últimos eventos</h3>
          <ActivityFeed limit={60} />
        </div>
      </aside>

      <SheetHost onLocate={locate} />
    </div>
  );
}
