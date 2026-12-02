import { useEffect, useState } from 'react';
import { actions, refresh, signOut, useSettings, useStore } from '../data/store';
import type { Quality } from '../data/types';
import { isIOS, isNative, isStandalone, platformName } from '../platform';
import { ui } from '../ui';
import { SyncBadge } from './common';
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
