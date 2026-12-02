import type { AnyRow, Change, ID, Snapshot, TableName } from '../types';

export type SyncState = 'local' | 'connecting' | 'synced' | 'offline' | 'error';

export interface Backend {
  readonly kind: 'local' | 'cloud';
  readonly userId: string;
  /** Carga completa desde la fuente de verdad. */
  load(): Promise<Snapshot>;
  upsert(table: TableName, rows: AnyRow[]): Promise<void>;
  /** Inserta solo si no existe (idempotente entre dispositivos). */
  insertIfAbsent(table: TableName, rows: AnyRow[]): Promise<void>;
  remove(table: TableName, id: ID): Promise<void>;
  /**
   * Cambia el estado de una tarea de forma atómica (compare-and-set sobre
   * `status`): si varios dispositivos lo intentan a la vez, solo uno gana.
   * Devuelve la fila actualizada o null si otro dispositivo se adelantó.
   */
  transitionTask(id: ID, from: string, patch: Record<string, unknown>): Promise<AnyRow | null>;
  /** Cambios hechos desde OTROS dispositivos / pestañas. */
  subscribe(onChange: (c: Change) => void, onState: (s: SyncState) => void, onResync: () => void): () => void;
  pendingOps(): number;
  signOut(): Promise<void>;
}
