import { idbGet, idbSet } from '../idb';
import { emptySnapshot, type AnyRow, type Change, type ID, type Snapshot, type TableName } from '../types';
import type { Backend, SyncState } from './backend';

/**
 * Backend local: los datos viven en IndexedDB de este dispositivo. Las pestañas
 * del mismo navegador se sincronizan por BroadcastChannel. Se usa cuando no hay
 * Supabase configurado o el usuario elige "probar sin cuenta".
 */
export class LocalBackend implements Backend {
  readonly kind = 'local' as const;
  readonly userId = 'local';
  private key = 'local-db';
  private chan = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('pixel-workers-local') : null;
  private data: Snapshot | null = null;

  private async db(): Promise<Snapshot> {
    if (!this.data) this.data = (await idbGet<Snapshot>(this.key)) ?? emptySnapshot();
    return this.data;
  }

  private async commit(changes: Change[]) {
    const db = await this.db();
    for (const c of changes) {
      const list = db[c.table] as AnyRow[];
      const id = c.type === 'upsert' ? c.row.id : c.id;
      const i = list.findIndex((r) => r.id === id);
      if (c.type === 'delete') { if (i >= 0) list.splice(i, 1); }
      else if (i >= 0) list[i] = c.row; else list.push(c.row);
    }
    if (db.activity.length > 300) {
      db.activity.sort((a, b) => b.created_at.localeCompare(a.created_at));
      db.activity.length = 300;
    }
    await idbSet(this.key, db);
    this.chan?.postMessage(changes);
  }

  async load() {
    this.data = null; // releer: otra pestaña pudo escribir
    return structuredClone(await this.db());
  }

  async upsert(table: TableName, rows: AnyRow[]) {
    await this.commit(rows.map((row) => ({ table, type: 'upsert', row })));
  }

  async insertIfAbsent(table: TableName, rows: AnyRow[]) {
    const db = await this.db();
    const ids = new Set((db[table] as AnyRow[]).map((r) => r.id));
    const fresh = rows.filter((r) => !ids.has(r.id));
    if (fresh.length) await this.upsert(table, fresh);
  }

  async remove(table: TableName, id: ID) {
    await this.commit([{ table, type: 'delete', id }]);
  }

  async transitionTask(id: ID, from: string, patch: Record<string, unknown>) {
    // Web Locks garantiza exclusión entre pestañas del mismo navegador.
    const run = async () => {
      this.data = null;
      const db = await this.db();
      const t = db.tasks.find((x) => x.id === id);
      if (!t || t.status !== from) return null;
      const row = { ...t, ...patch } as AnyRow;
      await this.commit([{ table: 'tasks', type: 'upsert', row }]);
      return row;
    };
    return navigator.locks ? navigator.locks.request('pw-claim', run) : run();
  }

  subscribe(onChange: (c: Change) => void, onState: (s: SyncState) => void) {
    onState('local');
    const handler = (e: MessageEvent<Change[]>) => {
      this.data = null;
      e.data.forEach(onChange);
    };
    this.chan?.addEventListener('message', handler);
    return () => this.chan?.removeEventListener('message', handler);
  }

  pendingOps() { return 0; }
  async signOut() {}
}
