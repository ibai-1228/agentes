import { Component, type ReactNode } from 'react';

interface State { error: Error | null }

/** Si algo falla al pintar la app, muestra el error y cómo recuperarse (en vez de una pantalla en blanco). */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State { return { error }; }
  componentDidCatch(error: Error) { console.error('[PIXEL WORKERS]', error); }

  private async resetCache() {
    try {
      const regs = await navigator.serviceWorker?.getRegistrations();
      await Promise.all((regs ?? []).map((r) => r.unregister()));
      const keys = await caches?.keys();
      await Promise.all((keys ?? []).map((k) => caches.delete(k)));
    } catch { /* */ }
    location.reload();
  }

  render() {
    const e = this.state.error;
    if (!e) return this.props.children;
    return (
      <div className="auth">
        <div className="auth-card">
          <div className="brand big"><span className="logo" aria-hidden /> <span>PIXEL WORKERS</span></div>
          <p className="note err" role="alert">Algo ha fallado al abrir la app.</p>
          <pre className="err-detail">{`${e.name}: ${e.message}\n${(e.stack ?? '').split('\n').slice(1, 5).join('\n')}`}</pre>
          <button className="btn primary big" onClick={() => location.reload()}>Recargar</button>
          <button className="btn big" onClick={() => void this.resetCache()}>Borrar caché de la app y recargar</button>
          <p className="muted">Tus datos no se borran. Si el error sigue, haz una captura de esta pantalla.</p>
        </div>
      </div>
    );
  }
}
