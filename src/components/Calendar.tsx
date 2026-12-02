import { useState } from 'react';
import { gcal, needsRefresh, useGcal } from '../integrations/gcal';
import { ui } from '../ui';
import { Icon } from './Icon';

/** Aviso para renovar el permiso de Google con un toque (Google exige un gesto del usuario). */
export function CalendarBanner() {
  const s = useGcal();
  if (!needsRefresh(s)) return null;
  return (
    <div className="card cal-banner">
      <span><Icon name="history" /> {s.pending.length ? 'Tu plan del día está listo para tu Google Calendar.' : 'Actualiza tu Google Calendar para que el asistente vea tus eventos.'}</span>
      <button className="btn primary small" disabled={s.busy}
        onClick={() => { gcal.connect().then(() => ui.toast('Google Calendar actualizado')).catch((e: Error) => ui.toast(e.message)); }}>
        {s.busy ? 'Conectando…' : 'Actualizar calendario'}
      </button>
    </div>
  );
}

export function CalendarCard() {
  const s = useGcal();
  const [id, setId] = useState('');
  const origin = location.origin;

  return (
    <section className="card" id="gcal">
      <h3><Icon name="history" /> Google Calendar</h3>
      <p className="muted">El «Asistente personal diario» lee tus eventos de hoy y de los próximos 7 días, y pone el plan del día en tu calendario con un aviso a su hora.</p>

      {s.connected ? (
        <>
          <p className="note ok">
            Conectado{s.cache ? ` · ${s.cache.events.length} eventos leídos ${new Date(s.cache.fetchedAt).toLocaleString('es-ES', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}
            {s.pending.length ? ` · ${s.pending.length} plan(es) esperando` : ''}
          </p>
          <div className="row wrap">
            <button className="btn primary" disabled={s.busy} onClick={() => { gcal.connect().then(() => ui.toast('Calendario actualizado')).catch(() => {}); }}>
              {s.busy ? 'Conectando…' : 'Actualizar ahora'}
            </button>
            <button className="btn ghost" onClick={() => gcal.disconnect()}>Desconectar</button>
          </div>
          <small className="muted">Por seguridad, Google da permiso durante 1 hora. Si ha caducado cuando le toca al asistente, usa los últimos eventos leídos y te pedirá un toque para enviar el plan.</small>
        </>
      ) : gcal.hasClientId() ? (
        <button className="btn primary big" disabled={s.busy} onClick={() => { gcal.connect().then(() => ui.toast('¡Google Calendar conectado!')).catch(() => {}); }}>
          {s.busy ? 'Conectando…' : 'Conectar Google Calendar'}
        </button>
      ) : null}

      {s.error && <p className="note err" role="alert">{s.error}</p>}

      {!gcal.builtInClientId() && (
        <details className="setup" open={!gcal.hasClientId()}>
          <summary>{gcal.hasClientId() ? 'Cambiar el ID de cliente de Google' : 'Configuración inicial (una vez, ~10 min)'}</summary>
          <ol className="steps">
            <li>Entra en <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener noreferrer">console.cloud.google.com</a> y crea un proyecto llamado «Pixel Workers».</li>
            <li>Activa la <a href="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com" target="_blank" rel="noopener noreferrer">Google Calendar API</a> (botón «Habilitar»).</li>
            <li>Ve a <a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noopener noreferrer">Google Auth Platform</a> → «Comenzar»: nombre «Pixel Workers», tu correo, público <b>Externo</b>.</li>
            <li>En <b>Público</b> («Audience») → «Usuarios de prueba», añade tu propio correo de Gmail.</li>
            <li>En <b>Clientes</b> → «Crear cliente» → tipo <b>Aplicación web</b>. En «Orígenes de JavaScript autorizados» añade: <code>{origin}</code></li>
            <li>Copia el <b>ID de cliente</b> (termina en <code>.apps.googleusercontent.com</code>) y pégalo aquí:</li>
          </ol>
          <form className="row wrap" onSubmit={(e) => { e.preventDefault(); gcal.setClientId(id); setId(''); ui.toast('ID guardado. Ahora pulsa «Conectar Google Calendar».'); }}>
            <label className="grow">ID de cliente de Google
              <input value={id} onChange={(e) => setId(e.target.value)} placeholder="123456-abc.apps.googleusercontent.com" spellCheck={false} autoComplete="off" />
            </label>
            <button className="btn" type="submit" disabled={!/\.apps\.googleusercontent\.com$/.test(id.trim())}>Guardar</button>
          </form>
          <small className="muted">Al conectar, Google dirá que la app «no está verificada»: es normal en apps personales. Pulsa «Continuar».</small>
        </details>
      )}
    </section>
  );
}
