import { useEffect, useState } from 'react';
import { actions, refresh, signOut, useSettings, useStore } from '../data/store';
import type { Quality } from '../data/types';
import { isIOS, isNative, isStandalone, platformName } from '../platform';
import { ui } from '../ui';
import { SyncBadge } from './common';
import { MODELS, aiPrefs, useAiPrefs, type ModelId, type Provider } from '../ai/settings';
import { testProvider } from '../ai/run';
import { CalendarCard } from './Calendar';
import { importLocalData, localDataSummary } from '../data/store';
import { cloudConfigured } from '../data/supabase';
import { disablePush, enablePush, testLocalNotification, usePushStatus } from '../integrations/push';
import { generateVapidKeys } from '../integrations/push-config';
import { APP_BUILT_AT, APP_VERSION, checkForUpdates, useUpdateStatus } from '../updates';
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

      {kind === 'cloud' && <PushCard />}
      {kind === 'cloud' && <ImportCard />}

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
        <UpdateRow />
        {kind === 'cloud' && <button className="btn danger" onClick={() => void signOut()}>Cerrar sesión</button>}
        {kind === 'local' && cloudConfigured && (
          <>
            <p className="muted">Inicia sesión para que tus automatizaciones funcionen 24/7 en el servidor, te lleguen avisos al móvil y se sincronicen tus dispositivos. Tus datos actuales se pueden importar después.</p>
            <button className="btn primary" onClick={() => void signOut()}>Iniciar sesión / crear cuenta</button>
          </>
        )}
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
  const gem = prefs.provider === 'gemini';
  const current = gem ? prefs.geminiKey : prefs.apiKey;
  const has = current.trim().length > 20;

  const test = async () => {
    setTesting(true); setMsg(null);
    try { await testProvider(); setMsg({ ok: true, text: '¡Conexión correcta! Tus trabajadores ya usan IA real.' }); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setTesting(false); }
  };
  const choose = (p: Provider) => { aiPrefs.setProvider(p); setKey(''); setMsg(null); };

  return (
    <section className="card" id="ai">
      <h3><Icon name="bolt" /> Inteligencia artificial</h3>
      <div className="provider-pick" role="radiogroup" aria-label="Proveedor de IA">
        <button role="radio" aria-checked={gem} className={gem ? 'on' : ''} onClick={() => choose('gemini')}>
          <b>Google Gemini</b><small>Gratis, con un límite de uso diario</small>
        </button>
        <button role="radio" aria-checked={!gem} className={!gem ? 'on' : ''} onClick={() => choose('anthropic')}>
          <b>Claude (Anthropic)</b><small>De pago por uso · máxima calidad</small>
        </button>
      </div>

      {has ? (
        <p className="note ok">{gem ? 'Gemini' : 'Claude'} activado en este dispositivo · clave …{current.slice(-4)}</p>
      ) : gem ? (
        <ol className="steps">
          <li>Entra en <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">aistudio.google.com/apikey</a> con tu cuenta de Google.</li>
          <li>Pulsa <b>«Create API key»</b> (o «Crear clave de API»). No hace falta tarjeta.</li>
          <li>Copia la clave y pégala aquí.</li>
        </ol>
      ) : (
        <ol className="steps">
          <li>Entra en <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener noreferrer">console.anthropic.com</a> y crea una cuenta.</li>
          <li>En <b>Billing</b>, añade saldo (desde 5 $; un uso normal cuesta unos pocos dólares al mes).</li>
          <li>En <b>API Keys</b>, pulsa «Create Key», cópiala y pégala aquí.</li>
        </ol>
      )}
      <form className="row wrap" onSubmit={(e) => {
        e.preventDefault();
        if (gem) aiPrefs.setGeminiKey(key); else aiPrefs.setKey(key);
        setKey(''); setMsg(null);
        if (key.trim()) void test();
      }}>
        <label className="grow">{has ? 'Cambiar clave' : gem ? 'Clave de API de Gemini' : 'Clave de API de Anthropic'}
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={gem ? 'AIza…' : 'sk-ant-…'} autoComplete="off" spellCheck={false} />
        </label>
        <button className="btn primary" type="submit" disabled={!key.trim()}>Guardar</button>
      </form>
      <p className="muted">La clave se guarda solo en este dispositivo y únicamente se envía a {gem ? 'Google' : 'Anthropic'}. Configúrala en cada dispositivo donde quieras que trabajen.</p>
      {gem && <p className="muted">En el plan gratuito, Google puede usar lo que envías para mejorar sus productos: no pongas datos muy sensibles en las automatizaciones.</p>}
      {has && (
        <>
          {gem ? (
            <>
            <div className="setting">
              <span><b>Modelo</b><small>Se elige automáticamente; si uno está saturado, se usa otro.</small></span>
              <code>{prefs.geminiModel}</code>
            </div>
            {prefs.geminiSearch === 'no' && (
              <p className="note">Tu clave gratuita no incluye la búsqueda de Google: los agentes trabajan sin internet (el buscador de clientes no podrá encontrar empresas reales). Para búsquedas, usa Claude o activa la facturación en Google AI Studio.</p>
            )}
            </>
          ) : (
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
            </>
          )}
          <div className="row wrap">
            <button className="btn" onClick={() => void test()} disabled={testing}>{testing ? 'Probando…' : 'Probar conexión'}</button>
            <button className="btn ghost" onClick={() => { if (gem) aiPrefs.setGeminiKey(''); else aiPrefs.setKey(''); setMsg(null); }}>Quitar clave</button>
          </div>
        </>
      )}
      {msg && <p className={msg.ok ? 'note ok' : 'note err'} role="alert">{msg.text}</p>}
      {useStore.getState().backendKind !== 'cloud' && <div className="setting">
        <span><b>Avisos</b><small>Notificación cuando un agente termine (con la app abierta o en segundo plano).</small></span>
        {perm === 'granted' ? <span className="pill done">Activados</span>
          : perm === 'denied' ? <small className="muted">Bloqueados en el navegador</small>
          : <button className="btn" onClick={async () => setPerm(await Notification.requestPermission())}>Activar avisos</button>}
      </div>}
    </section>
  );
}

/** Enlace a «Nuevo secreto» del repositorio de GitHub donde está publicada la app. */
function githubSecretsUrl() {
  const owner = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '';
  const repo = location.pathname.split('/').filter(Boolean)[0] ?? '';
  return owner && repo ? `https://github.com/${owner}/${repo}/settings/secrets/actions/new` : 'https://github.com';
}

function VapidSetup({ onStart, onDone }: { onStart: () => void; onDone: () => void }) {
  const [priv, setPriv] = useState('');
  const create = async () => {
    const k = await generateVapidKeys();
    onStart(); // mantener el panel abierto hasta que confirmes que guardaste la clave
    setPriv(k.privateKey);
    actions.updateSettings({ vapid_public: k.publicKey });
  };
  if (!priv) {
    return (
      <div className="note">
        <b>Paso único:</b> crea las claves de tus avisos (solo una vez, desde cualquier dispositivo).
        <div className="row wrap" style={{ marginTop: 8 }}><button className="btn primary" onClick={() => void create()}>Crear claves de avisos</button></div>
      </div>
    );
  }
  return (
    <div className="note">
      <ol className="steps">
        <li>Copia esta <b>clave secreta</b> (no la compartas con nadie):
          <div className="row wrap" style={{ marginTop: 6 }}>
            <input readOnly value={priv} onFocus={(e) => e.currentTarget.select()} aria-label="Clave secreta de avisos" style={{ flex: '1 1 220px' }} />
            <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(priv); ui.toast('Copiada'); } catch { ui.toast('Selecciónala y cópiala a mano'); } }}>Copiar</button>
          </div>
        </li>
        <li>Abre <a href={githubSecretsUrl()} target="_blank" rel="noopener noreferrer">GitHub → nuevo secreto</a>. En <b>Name</b> escribe <code>VAPID_PRIVATE_KEY</code>, en <b>Secret</b> pega la clave y pulsa <b>Add secret</b>.</li>
        <li>Vuelve aquí y pulsa «Activar avisos en este dispositivo».</li>
      </ol>
      <button className="btn" onClick={() => { setPriv(''); onDone(); }}>Ya la he guardado en GitHub</button>
    </div>
  );
}

function PushCard() {
  const userId = useStore((st) => st.userId);
  const settings = useSettings();
  const [showKeys, setShowKeys] = useState(false);
  const [status, refresh] = usePushStatus();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (f: () => Promise<void>, ok: string) => {
    setBusy(true); setMsg(null);
    try { await f(); setMsg({ ok: true, text: ok }); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); refresh(); }
  };
  return (
    <section className="card" id="push">
      <h3><Icon name="activity" /> Avisos en el móvil</h3>
      <p className="muted">Cuando termine una automatización te llega una notificación de PIXEL WORKERS, aunque tengas la app cerrada. Actívalo en cada dispositivo donde quieras recibirlas.</p>
      {status === 'needs-install' && (
        <div className="note">
          <b>En iPhone, primero instala la app:</b>
          <ol className="steps">
            <li>Abre esta web en <b>Safari</b>.</li>
            <li>Pulsa <b>Compartir</b> (cuadrado con flecha) → <b>«Añadir a pantalla de inicio»</b>.</li>
            <li>Abre PIXEL WORKERS <b>desde el icono</b> e inicia sesión.</li>
            <li>Vuelve aquí (Perfil) y pulsa «Activar avisos».</li>
          </ol>
          <small>Necesitas iOS 16.4 o posterior.</small>
        </div>
      )}
      {status === 'unsupported' && <p className="note">Este navegador no admite notificaciones push. En iPhone usa Safari con la app instalada; en Android, Chrome.</p>}
      {status === 'denied' && <p className="note err">Las notificaciones están bloqueadas. Actívalas en Ajustes del móvil → Notificaciones → PIXEL WORKERS.</p>}
      {(!settings.vapid_public || showKeys) && <VapidSetup onStart={() => setShowKeys(true)} onDone={() => setShowKeys(false)} />}
      {status === 'on' && <p className="note ok">Avisos activados en este dispositivo.</p>}
      <div className="row wrap">
        {(status === 'off' || status === 'denied') && (
          <button className="btn primary big" disabled={busy || !userId || !settings.vapid_public || showKeys} onClick={() => void run(() => enablePush(userId!, settings.vapid_public!), '¡Listo! Te avisaremos aquí cuando terminen tus automatizaciones.')}>
            {busy ? 'Activando…' : 'Activar avisos en este dispositivo'}
          </button>
        )}
        {status === 'on' && (
          <>
            <button className="btn" disabled={busy} onClick={() => void run(testLocalNotification, 'Notificación de prueba enviada.')}>Probar aviso</button>
            <button className="btn ghost" disabled={busy} onClick={() => void run(disablePush, 'Avisos desactivados en este dispositivo.')}>Desactivar</button>
            <button className="btn ghost" onClick={() => { if (confirm('¿Crear claves nuevas? Tendrás que actualizar el secreto en GitHub y volver a activar los avisos en cada dispositivo.')) { actions.updateSettings({ vapid_public: null }); } }}>Claves nuevas</button>
          </>
        )}
      </div>
      {msg && <p className={msg.ok ? 'note ok' : 'note err'} role="alert">{msg.text}</p>}
    </section>
  );
}

function ImportCard() {
  const userId = useStore((st) => st.userId);
  const [summary, setSummary] = useState<{ automations: number; tasks: number } | null>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    let imported = '';
    try { imported = localStorage.getItem('pw-imported') ?? ''; } catch { /* */ }
    if (imported !== userId) void localDataSummary().then(setSummary);
  }, [userId]);
  if (!summary || done) return null;
  return (
    <section className="card warn">
      <h3>Tienes datos de antes en este dispositivo</h3>
      <p>{summary.automations} automatizaciones y {summary.tasks} resultados creados sin cuenta. ¿Los subimos a tu cuenta para que el servidor los ejecute?</p>
      <div className="row wrap">
        <button className="btn primary" onClick={async () => { const n = await importLocalData(); setDone(true); ui.toast(`${n} elementos importados`); }}>Importar a mi cuenta</button>
        <button className="btn ghost" onClick={() => { try { localStorage.setItem('pw-imported', userId ?? ''); } catch { /* */ } setDone(true); }}>No, gracias</button>
      </div>
    </section>
  );
}

function UpdateRow() {
  const st = useUpdateStatus();
  const built = APP_BUILT_AT ? new Date(APP_BUILT_AT).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <div className="setting">
      <span><b>Versión {APP_VERSION}</b><small>{built ? `Publicada el ${built}. ` : ''}Se actualiza sola: al abrir la app, al volver a ella y cada 15 minutos.</small></span>
      <button className="btn" disabled={st === 'checking' || st === 'updating'} onClick={() => void checkForUpdates()}>
        {st === 'checking' ? 'Buscando…' : st === 'updating' ? 'Actualizando…' : st === 'latest' ? 'Ya tienes la última ✓' : 'Buscar actualizaciones'}
      </button>
    </div>
  );
}
