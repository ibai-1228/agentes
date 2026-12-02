import { useState } from 'react';
import { AGENTS, NEVER, WEEKDAYS, agentByKind, describeSchedule, type AgentDef } from '../ai/agents';
import { useAiPrefs } from '../ai/settings';
import { gcal } from '../integrations/gcal';
import { actions, useStore } from '../data/store';
import { timeAgo, useTasks, useWorkers } from '../data/selectors';
import type { Automation, ID, Schedule } from '../data/types';
import { useNow } from '../hooks/useNow';
import { ui } from '../ui';
import { Empty } from './common';
import { Icon } from './Icon';

function until(iso: string, now: number) {
  if (iso === NEVER) return 'manual';
  const s = Math.round((Date.parse(iso) - now) / 1000);
  if (s <= 0) return 'ahora';
  if (s < 60) return `en ${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `en ${m} min`;
  const h = Math.round(m / 60);
  if (h < 36) return `en ${h} h`;
  return new Date(iso).toLocaleString('es-ES', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function AiBanner() {
  const prefs = useAiPrefs();
  if ((prefs.provider === 'gemini' ? prefs.geminiKey : prefs.apiKey).trim().length > 20) return null;
  return (
    <div className="card warn">
      <h3><Icon name="bolt" /> Activa la IA para que trabajen de verdad</h3>
      <p>Tus agentes escriben, investigan en internet y planifican con IA. Puedes usar <b>Google Gemini gratis</b> (solo necesitas una clave de tu cuenta de Google) o Claude de pago.</p>
      <button className="btn primary" onClick={() => { ui.closeSheet(); ui.set({ section: 'settings', tab: 'profile' }); }}>Configurar la IA</button>
    </div>
  );
}

export function AutomationsPanel() {
  const autos = Object.values(useStore((s) => s.automations)).sort((a, b) => a.name.localeCompare(b.name));
  const [editing, setEditing] = useState<{ agent: AgentDef; existing?: Automation } | null>(null);

  if (editing) return <AutomationForm agent={editing.agent} existing={editing.existing} onDone={() => setEditing(null)} />;

  return (
    <div className="stack">
      <AiBanner />
      <h3 className="h-sec">Crear un agente</h3>
      <ul className="agent-grid">
        {AGENTS.map((a) => (
          <li key={a.kind}>
            <button className="agent-card" onClick={() => setEditing({ agent: a })}>
              <span className="agent-ico"><Icon name={a.icon} size={22} /></span>
              <span><b>{a.name}</b><small>{a.short}</small></span>
            </button>
          </li>
        ))}
      </ul>
      <h3 className="h-sec">Tus automatizaciones</h3>
      {!autos.length ? <Empty>Aún no tienes ninguna. Elige un agente arriba para empezar.</Empty> : (
        <ul className="auto-list">{autos.map((a) => <AutomationRow key={a.id} a={a} onEdit={(agent) => setEditing({ agent, existing: a })} />)}</ul>
      )}
    </div>
  );
}

function AutomationRow({ a, onEdit }: { a: Automation; onEdit: (agent: AgentDef) => void }) {
  const workers = useWorkers();
  const tasks = useTasks();
  const now = useNow(true, 15_000);
  const [confirm, setConfirm] = useState(false);
  const agent = agentByKind(a.kind);
  const last = tasks.find((t) => t.automation_id === a.id);
  return (
    <li className={a.enabled ? 'on' : 'off'}>
      <div className="auto-text">
        <b><Icon name={agent?.icon ?? 'bolt'} size={14} /> {a.name}</b>
        <small>{agent ? agent.name : 'Automatización simulada'} · {workers.find((w) => w.id === a.worker_id)?.name ?? 'primer libre'} · {describeSchedule(a.schedule, a.interval_minutes)}</small>
        <small className="muted">
          {a.enabled ? `Próxima: ${until(a.next_run_at, now)}` : 'En pausa'}
          {last && <> · última {timeAgo(last.created_at, now)} ({last.status === 'done' ? 'lista' : last.status === 'failed' ? 'falló' : last.status === 'running' ? 'trabajando…' : 'en cola'})</>}
        </small>
      </div>
      <div className="row wrap">
        <button className="btn small" onClick={() => {
          const run = () => { actions.runAutomationNow(a.id); ui.toast(`«${a.name}» en marcha`); };
          // El clic es un gesto del usuario: aprovecharlo para renovar el permiso de Google si hace falta.
          if (a.kind === 'daily_assistant' && gcal.get().connected && !gcal.tokenValid()) gcal.connect().catch(() => {}).finally(run);
          else run();
        }}><Icon name="right" size={14} /> Ejecutar ahora</button>
        {last?.status === 'done' && <button className="btn small" onClick={() => ui.openSheet({ kind: 'task', id: last.id })}>Ver resultado</button>}
        {agent && <button className="icon-btn" aria-label={`Editar ${a.name}`} onClick={() => onEdit(agent)}><Icon name="settings" /></button>}
        <button className={`switch ${a.enabled ? 'on' : ''}`} role="switch" aria-checked={a.enabled} aria-label={`Activar ${a.name}`} onClick={() => actions.toggleAutomation(a.id)}><i /></button>
        {confirm
          ? <button className="btn small danger" onClick={() => { actions.deleteAutomation(a.id); ui.toast('Automatización eliminada'); }}>¿Eliminar?</button>
          : <button className="icon-btn" aria-label={`Eliminar ${a.name}`} onClick={() => setConfirm(true)}><Icon name="trash" /></button>}
      </div>
    </li>
  );
}

function AutomationForm({ agent, existing, onDone }: { agent: AgentDef; existing?: Automation; onDone: () => void }) {
  const workers = useWorkers();
  const defaultWorker = workers.find((w) => w.role.toLowerCase().includes(agent.role.toLowerCase().split(' ')[0]))?.id ?? workers[0]?.id ?? '';
  const [name, setName] = useState(existing?.name ?? agent.name);
  const [config, setConfig] = useState<Record<string, string>>(() => {
    const base: Record<string, string> = {};
    for (const f of agent.fields) base[f.key] = f.type === 'select' ? f.options![0] : '';
    return { ...base, ...(existing?.config ?? {}) };
  });
  const [worker, setWorker] = useState<ID | ''>(existing ? existing.worker_id ?? '' : defaultWorker);
  const [schedule, setSchedule] = useState<Schedule>(existing?.schedule ?? agent.schedule);
  const [runNow, setRunNow] = useState(!existing);

  const setType = (type: Schedule['type']) => {
    const time = 'time' in schedule ? schedule.time : '08:00';
    setSchedule(type === 'daily' ? { type, time } : type === 'weekly' ? { type, time, weekday: 1 } : type === 'interval' ? { type, minutes: 360 } : { type });
  };

  return (
    <form className="form" onSubmit={(e) => {
      e.preventDefault();
      if (existing) {
        actions.updateAutomation(existing.id, { name, config, schedule, worker_id: worker || null });
        if (runNow) actions.runAutomationNow(existing.id);
        ui.toast('Automatización guardada');
      } else {
        const a = actions.createAutomation({ name, kind: agent.kind, config, schedule, worker_id: worker || null });
        if (runNow) actions.runAutomationNow(a.id);
        ui.toast(runNow ? `«${a.name}» creada y en marcha` : `«${a.name}» creada`);
      }
      onDone();
    }}>
      <button type="button" className="btn ghost small back" onClick={onDone}><Icon name="left" size={14} /> Volver</button>
      <div className="agent-head">
        <span className="agent-ico big"><Icon name={agent.icon} size={28} /></span>
        <div><h3>{agent.name}</h3><p className="muted">{agent.description}</p></div>
      </div>
      <AiBanner />
      <label>Nombre<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required /></label>
      {agent.fields.map((f) => (
        <label key={f.key}>{f.label}{f.required ? ' *' : ''}
          {f.type === 'textarea'
            ? <textarea value={config[f.key] ?? ''} onChange={(e) => setConfig({ ...config, [f.key]: e.target.value })} placeholder={f.placeholder} required={f.required} rows={3} maxLength={2000} />
            : f.type === 'select'
              ? <select value={config[f.key]} onChange={(e) => setConfig({ ...config, [f.key]: e.target.value })}>{f.options!.map((o) => <option key={o}>{o}</option>)}</select>
              : <input value={config[f.key] ?? ''} onChange={(e) => setConfig({ ...config, [f.key]: e.target.value })} placeholder={f.placeholder} required={f.required} maxLength={200} />}
          {f.hint && <small className="muted">{f.hint}</small>}
        </label>
      ))}
      <label>Trabajador que lo hará
        <select value={worker} onChange={(e) => setWorker(e.target.value)}>
          <option value="">El primero que esté libre</option>
          {workers.map((w) => <option key={w.id} value={w.id}>{w.name} — {w.role}</option>)}
        </select>
      </label>
      <fieldset className="card schedule">
        <legend>¿Cuándo?</legend>
        <div className="grid2">
          <label>Frecuencia
            <select value={schedule.type} onChange={(e) => setType(e.target.value as Schedule['type'])}>
              <option value="daily">Cada día</option><option value="weekly">Cada semana</option>
              <option value="interval">Cada pocas horas</option><option value="manual">Solo cuando yo lo pida</option>
            </select>
          </label>
          {schedule.type === 'weekly' && (
            <label>Día
              <select value={schedule.weekday} onChange={(e) => setSchedule({ ...schedule, weekday: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{WEEKDAYS[d]}</option>)}
              </select>
            </label>
          )}
          {(schedule.type === 'daily' || schedule.type === 'weekly') && (
            <label>Hora<input type="time" value={schedule.time} onChange={(e) => setSchedule({ ...schedule, time: e.target.value || '08:00' })} required /></label>
          )}
          {schedule.type === 'interval' && (
            <label>Cada
              <select value={schedule.minutes} onChange={(e) => setSchedule({ type: 'interval', minutes: Number(e.target.value) })}>
                {[60, 180, 360, 720].map((m) => <option key={m} value={m}>{m / 60} h</option>)}
              </select>
            </label>
          )}
        </div>
        <small className="muted">Se ejecuta mientras PIXEL WORKERS esté abierto en algún dispositivo. Si estaba cerrado a esa hora, se ejecuta al abrirlo.</small>
      </fieldset>
      <label className="check"><input type="checkbox" checked={runNow} onChange={(e) => setRunNow(e.target.checked)} /> Ejecutarlo ahora también</label>
      <button className="btn primary big" type="submit"><Icon name="bolt" /> {existing ? 'Guardar cambios' : 'Crear automatización'}</button>
    </form>
  );
}
