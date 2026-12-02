/**
 * Clave PÚBLICA VAPID de las notificaciones push (no es secreta: va en la app).
 * Su pareja privada se guarda solo en GitHub → Settings → Secrets → VAPID_PRIVATE_KEY.
 * Si alguna vez la cambias, todos los dispositivos deben volver a activar los avisos.
 */
export const VAPID_PUBLIC_KEY = (import.meta.env?.VITE_VAPID_PUBLIC_KEY as string | undefined) || 'BE5krHOg7Qhc2uCey0WL0nS3o2dUia9-PB-t9_x2w_hBColpar72djWnPGuiaxoVMugKIE8fsq8trR7MYRQEG5M';
