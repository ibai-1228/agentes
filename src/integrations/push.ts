// Notificaciones push (Web Push): el servidor avisa al móvil aunque la app esté cerrada.
// En iPhone solo funciona con la app INSTALADA en la pantalla de inicio (iOS 16.4+).
import { useEffect, useState } from 'react';
import { getSupabase } from '../data/supabase';
import { hash } from '../data/results';
import { isIOS, isStandalone } from '../platform';

export type PushStatus = 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on' | 'loading';

const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function keyBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function registration() {
  const reg = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((r) => setTimeout(() => r(null), 4000)),
  ]);
  return reg;
}

export async function pushStatus(): Promise<PushStatus> {
  if (isIOS && !isStandalone()) return 'needs-install';
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await registration();
  if (!reg) return 'unsupported';
  return (await reg.pushManager.getSubscription()) ? 'on' : 'off';
}

/** Pide permiso y registra este dispositivo. Llamar desde un toque del usuario. */
export async function enablePush(userId: string, vapidPublic: string): Promise<void> {
  if (isIOS && !isStandalone()) throw new Error('En iPhone, primero instala la app: Safari → Compartir → «Añadir a pantalla de inicio», y ábrela desde su icono.');
  if (!supported()) throw new Error('Este navegador no admite notificaciones push.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Has denegado las notificaciones. Actívalas en los ajustes del móvil para esta app.');
  const reg = await registration();
  if (!reg) throw new Error('La app aún se está preparando. Recarga la página e inténtalo otra vez.');
  let sub = await reg.pushManager.getSubscription();
  // Si la suscripción se hizo con otra clave (claves regeneradas), rehacerla.
  if (sub && sub.options.applicationServerKey) {
    const cur = new Uint8Array(sub.options.applicationServerKey);
    const want = keyBytes(vapidPublic);
    if (cur.length !== want.length || cur.some((v, i) => v !== want[i])) { await sub.unsubscribe(); sub = null; }
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidPublic) });
  const sb = await getSupabase();
  const { error } = await sb.from('push_subscriptions').upsert({
    id: `sub-${hash(sub.endpoint).toString(36)}-${hash(sub.endpoint + '·').toString(36)}`,
    user_id: userId, subscription: sub.toJSON(), user_agent: navigator.userAgent.slice(0, 200),
  });
  if (error) throw new Error(`No se pudo guardar el aviso en el servidor: ${error.message}`);
}

export async function disablePush(): Promise<void> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  const sb = await getSupabase();
  await sb.from('push_subscriptions').delete().eq('id', `sub-${hash(sub.endpoint).toString(36)}-${hash(sub.endpoint + '·').toString(36)}`);
  await sub.unsubscribe();
}

/** Notificación de prueba local (comprueba permisos y cómo se ve en este dispositivo). */
export async function testLocalNotification() {
  const reg = await registration();
  const opts = { body: 'Así te llegarán los avisos cuando termine una automatización.', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png' };
  if (reg) await reg.showNotification('✅ PIXEL WORKERS', opts);
  else new Notification('✅ PIXEL WORKERS', opts);
}

export function usePushStatus(): [PushStatus, () => void] {
  const [s, setS] = useState<PushStatus>('loading');
  const refresh = () => { void pushStatus().then(setS).catch(() => setS('unsupported')); };
  useEffect(refresh, []);
  return [s, refresh];
}
