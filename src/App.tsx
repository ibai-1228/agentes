import { useEffect, useState } from 'react';
import { AuthScreen } from './AuthScreen';
import { Toast } from './components/common';
import { CloudBackend } from './data/backends/cloud';
import { LocalBackend } from './data/backends/local';
import { startSession, useStore } from './data/store';
import { cloudConfigured, getSupabase } from './data/supabase';
import { useDevice } from './hooks/useDevice';
import { gcal } from './integrations/gcal';
import { DesktopLayout } from './layouts/DesktopLayout';
import { MobileLayout } from './layouts/MobileLayout';

const MODE_KEY = 'pw-mode';
const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* */ } };

export function App() {
  const [phase, setPhase] = useState<'boot' | 'auth' | 'app'>('boot');
  const backendKind = useStore((s) => s.backendKind);
  const { layout } = useDevice();

  const startLocal = (chosen = false) => {
    if (chosen) lsSet(MODE_KEY, 'local-chosen');
    void startSession(new LocalBackend(), null);
    setPhase('app');
  };

  useEffect(() => {
    let unsub: (() => void) | undefined;
    (async () => {
      // Sin nube configurada (uso personal): directamente a la app, datos en este dispositivo.
      if (!cloudConfigured || lsGet(MODE_KEY) === 'local-chosen') return startLocal();
      const sb = await getSupabase();
      const startCloud = async (userId: string, email: string | null) => {
        const b = new CloudBackend(sb, userId);
        await b.init();
        void startSession(b, email);
        setPhase('app');
      };
      const { data } = await sb.auth.getSession();
      if (data.session) await startCloud(data.session.user.id, data.session.user.email ?? null);
      else setPhase('auth');
      const sub = sb.auth.onAuthStateChange((ev, session) => {
        if (ev === 'SIGNED_IN' && session && useStore.getState().userId !== session.user.id) void startCloud(session.user.id, session.user.email ?? null);
        if (ev === 'SIGNED_OUT') setPhase('auth');
      });
      unsub = () => sub.data.subscription.unsubscribe();
    })().catch((e) => { console.error(e); setPhase('auth'); });
    return () => unsub?.();
  }, []);

  // Cerrar sesión / salir del modo local
  useEffect(() => {
    if (phase === 'app' && backendKind === null) {
      lsSet(MODE_KEY, null);
      if (cloudConfigured) setPhase('auth'); else startLocal();
    }
  }, [phase, backendKind]);

  useEffect(() => { if (phase === 'app') gcal.preload(); }, [phase]);

  if (phase === 'boot') return <div className="boot" aria-busy="true"><span className="logo big" /></div>;
  if (phase === 'auth') return <><AuthScreen onLocal={() => startLocal(true)} /><Toast /></>;
  return (
    <>
      {layout === 'desktop' ? <DesktopLayout /> : <MobileLayout />}
      <Toast />
    </>
  );
}
