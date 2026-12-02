/**
 * Claves de notificaciones push (VAPID): se generan en TU dispositivo desde
 * Perfil → Avisos en el móvil. La pública se guarda en tu cuenta (settings.vapid_public)
 * y la privada solo en GitHub → Settings → Secrets → VAPID_PRIVATE_KEY.
 */
const b64u = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));

/** Genera un par de claves VAPID (P-256) con WebCrypto, en formato web-push (base64url). */
export async function generateVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  const pub = new Uint8Array(65);
  pub[0] = 4;
  pub.set(fromB64u(jwk.x!), 1);
  pub.set(fromB64u(jwk.y!), 33);
  return { publicKey: b64u(pub), privateKey: jwk.d! };
}
