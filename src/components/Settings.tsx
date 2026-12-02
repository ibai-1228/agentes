import { useEffect, useState } from 'react';
import { actions, refresh, signOut, useSettings, useStore } from '../data/store';
import type { Quality } from '../data/types';
import { isIOS, isNative, isStandalone, platformName } from '../platform';
import { ui } from '../ui';
import { SyncBadge } from './common';
import { MODELS, aiPrefs, useAiPrefs, type ModelId } from '../ai/settings';
import { testConnection } from '../ai/claude';
import { CalendarCard } from './Calendar';
import { Icon } from './Icon';

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: BIPEvent | null = null;
const listeners = new Set<() => void>();
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as BIPEvent; listeners.forEach((f) => f()); });
window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((f) => f()); });

export function InstallCard() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  if (isNative || isStandalone()) {
    return <div className="card ok"><Icon name="check" /> App instalada ({platformName}).</div>;
  }
  return (
    <div className="card install">
      <h3><Icon name="download" /> Instalar PIXEL WORKERS</h3>
      {deferred ? (
        <>
          <p>Instálala como aplicación: se abre en su propia ventana, funciona sin conexión y arranca al instante.</p>
          <button className="btn primary big" onClick={async () => { await deferred!.prompt(); deferred = null; force((n) => n + 1); }}>Instalar app</button>
        </>
      ) : isIOS ? (
        <ol className="steps">
          <li>Pulsa el botón <b>Compartir</b> de Safari (cuadrado con flecha).</li>
          <li>Elige <b>«Añadir a pantalla de inicio»</b>.</li>
          <li>Abre PIXEL WORKERS desde su icono.</li>
        </ol>
      ) : (
        <p>Usa la opción <b>«Instalar aplicación»</b> del menú del navegador (Chrome, Edge o Safari en macOS). También hay apps nativas para Windows, macOS, Android e iOS generadas desde este mismo código.</p>
      )}
    </div>
  );
}

export function SettingsPanel() {
  const s = useSettings();
  const email = useStore((st) => st.email);
  const kind = useStore((st) => st.backendKind);
  const last = useStore((st) => st.lastSyncAt);
  const [name, setName] = useState(s.display_name);
  useEffect(() => setName(s.display_name), [s.display_name]);

  const toggle = (k: 'show_fps' | 'reduce_motion' | 'show_names', label: string, hint: string) => (
    <div className="setting">
      <span><b>{label}</b><small>{hint}</small></span>
      <button className={`switch ${s[k] ? 'on' : ''}`} role="switch" aria-checked={s[k]} aria-label={label} onClick={() => actions.updateSettings({ [k]: !s[k] })}><i /></button>
    </div>
  );

  return (
    <div className="stack">
      <section className="card">
        <h3>Perfil</h3>
        <form className="row wrap" onSubmit={(e) => { e.preventDefault(); actions.updateSettings({ display_name: name.trim() || s.display_name }); ui.toast('Perfil guardado'); }}>
          <label className="grow">Nombre visible<input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></label>
          <button className="btn" type="submit">Guardar</button>
        </form>
        <p className="muted">{kind === 'cloud' ? `Sesión: ${email}` : 'Modo local: los datos solo se guardan en este dispositivo.'}</p>
      </section>

      <AiCard />

      <CalendarCard />

      <section className="card">
        <h3>Sincronización</h3>
        <div className="row wrap between">
          <SyncBadge />
          <button className="btn" onClick={() => { void refresh(); ui.toast('Sincronizando…'); }}><Icon name="retry" /> Sincronizar ahora</button>
        </div>
        <p className="muted">
          {kind === 'cloud'
            ? `Trabajadores, tareas, automatizaciones, historial y ajustes se guardan en la nube y se actualizan en tiempo real en todos tus dispositivos.${last ? ` Última sincronización: ${new Date(last).toLocaleTimeString('es')}.` : ''}`
            : 'Inicia sesión con una cuenta para sincronizar entre ordenador y móvil.'}
        </p>
      </section>

      <section className="card">
        <h3>Mundo pixel art</h3>
        <div className="setting">
          <span><b>Calidad gráfica</b><small>«Automática» baja la resolución si el dispositivo va justo.</small></span>
          <select value={s.quality} onChange={(e) => actions.updateSettings({ quality: e.target.value as Quality })} aria-label="Calidad gráfica">
            <option value="auto">Automática</option><option value="high">Alta</option><option value="low">Ahorro de batería</option>
          </select>
        </div>
        {toggle('show_names', 'Nombres sobre los personajes', 'Muestra el nombre de cada trabajador en el mapa.')}
        {toggle('reduce_motion', 'Reducir movimiento', 'Sin paseos ni transiciones de cámara.')}
        {toggle('show_fps', 'Mostrar FPS', 'Contador de rendimiento en el mapa.')}
      </section>

      <InstallCard />

      <section className="card">
        <h3>Cuenta</h3>
        <p className="muted">Plataforma: {platformName}</p>
        <button className="btn danger" onClick={() => void signOut()}>{kind === 'cloud' ? 'Cerrar sesión' : 'Salir del modo local'}</button>
      </section>
    </div>
  );
}

function AiCard() {
  const prefs = useAiPrefs();
  const [key, setKey] = useState('');
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'denied');
  const has = prefs.apiKey.trim().length > 20;

  const test = async () => {
    setTesting(true); setMsg(null);
    try { await testConnection(); setMsg({ ok: true, text: '¡Conexión correcta! Tus trabajadores ya usan IA real.' }); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setTesting(false); }
  };

  return (
    <section className="card" id="ai">
      <h3><Icon name="bolt" /> Inteligencia artificial</h3>
      {has ? (
        <p className="note ok">IA activada en este dispositivo · clave …{prefs.apiKey.slice(-4)}</p>
      ) : (
        <ol className="steps">
          <li>Entra en <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener noreferrer">console.anthropic.com</a> y crea una cuenta.</li>
          <li>En <b>Billing</b>, añade saldo (desde 5 $; un uso normal cuesta unos pocos dólares al mes).</li>
          <li>En <b>API Keys</b>, pulsa «Create Key», cópiala y pégala aquí.</li>
        </ol>
      )}
      <form className="row wrap" onSubmit={(e) => { e.preventDefault(); aiPrefs.setKey(key); setKey(''); setMsg(null); if (key.trim()) void test(); }}>
        <label className="grow">{has ? 'Cambiar clave de API' : 'Clave de API de Anthropic'}
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" autoComplete="off" spellCheck={false} />
        </label>
        <button className="btn primary" type="submit" disabled={!key.trim()}>Guardar</button>
      </form>
      <p className="muted">La clave se guarda solo en este dispositivo y únicamente se envía a Anthropic. Configúrala en cada dispositivo donde quieras que trabajen.</p>
      {has && (
        <>
          <div className="setting">
            <span><b>Modelo</b><small>{MODELS.find((m) => m.id === prefs.model)?.hint}</small></span>
            <select value={prefs.model} onChange={(e) => aiPrefs.setModel(e.target.value as ModelId)} aria-label="Modelo de IA">
              {MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </div>
          <div className="setting">
            <span><b>Gasto este mes (este dispositivo)</b><small>Estimación. El gasto real lo ves en console.anthropic.com.</small></span>
            <b>{prefs.spentUsd.toLocaleString('es-ES', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })}</b>
          </div>
          <div className="row wrap">
            <button className="btn" onClick={() => void test()} disabled={testing}>{testing ? 'Probando…' : 'Probar conexión'}</button>
            <button className="btn ghost" onClick={() => { aiPrefs.setKey(''); setMsg(null); }}>Quitar clave</button>
          </div>
        </>
      )}
      {msg && <p className={msg.ok ? 'note ok' : 'note err'} role="alert">{msg.text}</p>}
      <div className="setting">
        <span><b>Avisos</b><small>Notificación cuando un agente termine (con la app abierta o en segundo plano).</small></span>
        {perm === 'granted' ? <span className="pill done">Activados</span>
          : perm === 'denied' ? <small className="muted">Bloqueados en el navegador</small>
          : <button className="btn" onClick={async () => setPerm(await Notification.requestPermission())}>Activar avisos</button>}
      </div>
    </section>
  );
}
