import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { idbGet, idbSet } from '../idb';
import { TABLES, emptySnapshot, type AnyRow, type Change, type ID, type Snapshot, type TableName } from '../types';
import type { Backend, SyncState } from './backend';

type Op =
  | { op: 'upsert'; table: TableName; rows: AnyRow[] }
  | { op: 'insert'; table: TableName; rows: AnyRow[] }
  | { op: 'delete'; table: TableName; id: ID };

/**
 * Backend en la nube (Supabase: Postgres + Auth + Realtime).
 *  - Escrituras optimistas: la UI se actualiza al momento y la operación se
 *    envía al servidor. Si no hay red, se guarda en una cola persistente
 *    (IndexedDB) que se vacía en orden al recuperar la conexión.
 *  - Lecturas en tiempo real: suscripción a postgres_changes filtrada por
 *    usuario. Al reconectar se hace una recarga completa para no perder nada.
 */
export class CloudBackend implements Backend {
  readonly kind = 'cloud' as const;
  private outbox: Op[] = [];
  private flushing = false;
  private outboxKey: string;
  private channel: RealtimeChannel | null = null;
  private stateCb: (s: SyncState) => void = () => {};

  constructor(private sb: SupabaseClient, readonly userId: string) {
    this.outboxKey = `outbox:${userId}`;
  }

  async init() {
    this.outbox = (await idbGet<Op[]>(this.outboxKey)) ?? [];
  }

  async load(): Promise<Snapshot> {
    await this.flush(); // primero subir lo pendiente, luego leer
    const snap = emptySnapshot();
    const results = await Promise.all(
      TABLES.map((t) => {
        let q = this.sb.from(t).select('*').eq('user_id', this.userId);
        if (t === 'activity') q = q.order('created_at', { ascending: false }).limit(200);
        if (t === 'tasks') q = q.order('created_at', { ascending: false }).limit(500);
        return q;
      }),
    );
    results.forEach((r, i) => {
      if (r.error) throw r.error;
      (snap[TABLES[i]] as AnyRow[]) = r.data as AnyRow[];
    });
    return snap;
  }

  pendingOps() { return this.outbox.length; }

  private async enqueue(op: Op) {
    this.outbox.push(op);
    await idbSet(this.outboxKey, this.outbox);
    void this.flush();
  }

  private async exec(op: Op) {
    switch (op.op) {
      case 'upsert': return this.sb.from(op.table).upsert(op.rows);
      case 'insert': return this.sb.from(op.table).upsert(op.rows, { ignoreDuplicates: true });
      case 'delete': return this.sb.from(op.table).delete().eq('id', op.id);
    }
  }

  async flush() {
    if (this.flushing || !this.outbox.length) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) { this.stateCb('offline'); return; }
    this.flushing = true;
    try {
      while (this.outbox.length) {
        const { error } = await this.exec(this.outbox[0]);
        // Error de red (sin código SQL): reintentar más tarde sin perder la operación.
        if (error && !error.code) { this.stateCb('offline'); return; }
        if (error) console.warn('[sync] operación descartada', error);
        this.outbox.shift();
        await idbSet(this.outboxKey, this.outbox);
      }
      this.stateCb('synced');
    } finally {
      this.flushing = false;
    }
  }

  upsert(table: TableName, rows: AnyRow[]) { return this.enqueue({ op: 'upsert', table, rows }); }
  insertIfAbsent(table: TableName, rows: AnyRow[]) { return this.enqueue({ op: 'insert', table, rows }); }
  remove(table: TableName, id: ID) { return this.enqueue({ op: 'delete', table, id }); }

  async transitionTask(id: ID, from: string, patch: Record<string, unknown>) {
    if (!navigator.onLine) return null;
    // UPDATE ... WHERE id = $1 AND status = $from RETURNING * → atómico en Postgres.
    const { data, error } = await this.sb.from('tasks').update(patch).eq('id', id).eq('status', from).select();
    if (error || !data?.length) return null;
    return data[0] as AnyRow;
  }

  subscribe(onChange: (c: Change) => void, onState: (s: SyncState) => void, onResync: () => void) {
    this.stateCb = onState;
    onState('connecting');
    let wasDown = false;
    let ch = this.sb.channel(`pw-${this.userId}`);
    for (const table of TABLES) {
      ch = ch.on(
        'postgres_changes',
        { event: '*', schema: 'public', table, filter: `user_id=eq.${this.userId}` },
        (p) => {
          if (p.eventType === 'DELETE') onChange({ table, type: 'delete', id: (p.old as { id: ID }).id });
          else onChange({ table, type: 'upsert', row: p.new as AnyRow });
        },
      );
    }
    this.channel = ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        onState(this.outbox.length ? 'connecting' : 'synced');
        if (wasDown) onResync();
        wasDown = false;
        void this.flush();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        wasDown = true;
        onState('offline');
      }
    });

    let hiddenAt = 0;
    const onOnline = () => { void this.flush(); onResync(); };
    const onOffline = () => onState('offline');
    const onVis = () => {
      // Los móviles congelan los sockets en segundo plano: al volver, resincronizar.
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 15_000) onResync();
    };
    const retry = setInterval(() => void this.flush(), 15_000);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(retry);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVis);
      if (this.channel) void this.sb.removeChannel(this.channel);
    };
  }

  async signOut() { await this.sb.auth.signOut(); }
}
