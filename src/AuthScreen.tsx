import { useState } from 'react';
import { Icon } from './components/Icon';
import { cloudConfigured, getSupabase } from './data/supabase';

export function AuthScreen({ onLocal }: { onLocal: () => void }) {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const sb = await getSupabase();
      const { data, error } = mode === 'in'
        ? await sb.auth.signInWithPassword({ email, password })
        : await sb.auth.signUp({ email, password });
      if (error) throw error;
      if (mode === 'up' && !data.session) setMsg({ ok: true, text: 'Cuenta creada. Revisa tu correo para confirmarla y luego inicia sesión.' });
    } catch (err) {
      const m = (err as Error).message;
      setMsg({ ok: false, text: /Invalid login/i.test(m) ? 'Correo o contraseña incorrectos.' : /fetch/i.test(m) ? 'Sin conexión con el servidor.' : m });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <div className="auth-card">
        <div className="brand big"><span className="logo" aria-hidden /> <span>PIXEL WORKERS</span></div>
        <p className="tagline">Tu oficina pixel art de trabajadores y automatizaciones. En el ordenador y en el móvil, siempre sincronizada.</p>
        {cloudConfigured ? (
          <form className="form" onSubmit={submit}>
            <div className="segmented tabs full" role="tablist">
              <button type="button" role="tab" aria-selected={mode === 'in'} className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')}>Entrar</button>
              <button type="button" role="tab" aria-selected={mode === 'up'} className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')}>Crear cuenta</button>
            </div>
            <label>Correo electrónico<input type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
            <label>Contraseña<input type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
            {msg && <p className={msg.ok ? 'note ok' : 'note err'} role="alert">{msg.text}</p>}
            <button className="btn primary big" disabled={busy}><Icon name="cloud" /> {busy ? 'Un momento…' : mode === 'in' ? 'Entrar y sincronizar' : 'Crear cuenta'}</button>
          </form>
        ) : (
          <p className="note">La sincronización en la nube no está configurada en esta instalación (faltan <code>VITE_SUPABASE_URL</code> y <code>VITE_SUPABASE_ANON_KEY</code>).</p>
        )}
        <button className="btn ghost big" onClick={onLocal}>Probar sin cuenta (solo este dispositivo)</button>
      </div>
    </div>
  );
}
