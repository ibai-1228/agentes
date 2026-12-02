import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { useSettings, useStore } from '../data/store';
import { useRooms, useTasks, useWorkers } from '../data/selectors';
import type { ID } from '../data/types';
import { WorldEngine, type ViewMode } from '../engine/WorldEngine';
import { ui, useUI } from '../ui';

export interface WorldHandle { zoomIn(): void; zoomOut(): void; fit(): void; focusWorker(id: ID): void; focusRoom(id: ID): void }

interface Props {
  mode: ViewMode;
  roomId?: ID | null;
  onRoomChange?: (id: ID) => void;
  onSelectRoom?: (id: ID) => void;
  className?: string;
  label?: string;
}

/** Puente React ↔ motor: los datos se empujan al motor sin re-render del canvas. */
export const WorldCanvas = forwardRef<WorldHandle, Props>(function WorldCanvas({ mode, roomId, onRoomChange, onSelectRoom, className, label }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engine = useRef<WorldEngine | null>(null);
  const cbs = useRef({ onRoomChange, onSelectRoom });
  cbs.current = { onRoomChange, onSelectRoom };

  const rooms = useRooms();
  const workers = useWorkers();
  const tasks = useTasks();
  const settings = useSettings();
  const selected = useUI((s) => s.selectedWorkerId);
  const ready = useStore((s) => s.ready);

  useEffect(() => {
    const e = new WorldEngine(canvasRef.current!, {
      onSelectWorker: (id) => {
        ui.selectWorker(id);
        if (id) ui.openSheet({ kind: 'worker', id });
      },
      onRoomChange: (id) => cbs.current.onRoomChange?.(id),
      onSelectRoom: (id) => cbs.current.onSelectRoom?.(id),
    });
    engine.current = e;
    return () => e.destroy();
  }, []);

  useEffect(() => { engine.current?.setMode(mode, roomId ?? null); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { engine.current?.setData({ rooms }); }, [rooms]);
  const automations = useStore((s) => s.automations);
  useEffect(() => { engine.current?.setData({ workers, tasks, automations: Object.values(automations) }); }, [workers, tasks, automations]);
  useEffect(() => {
    engine.current?.setData({ quality: settings.quality, showNames: settings.show_names, showFps: settings.show_fps, reduceMotion: settings.reduce_motion });
  }, [settings.quality, settings.show_names, settings.show_fps, settings.reduce_motion]);
  useEffect(() => { engine.current?.setData({ selectedWorkerId: selected }); }, [selected]);
  useEffect(() => { if (mode === 'room' && roomId) engine.current?.focusRoom(roomId); }, [roomId, mode, ready]);

  useImperativeHandle(ref, () => ({
    zoomIn: () => engine.current?.zoomBy(1.5),
    zoomOut: () => engine.current?.zoomBy(1 / 1.5),
    fit: () => engine.current?.fit(),
    focusWorker: (id) => engine.current?.focusWorker(id),
    focusRoom: (id) => engine.current?.focusRoom(id),
  }), []);

  return (
    <canvas
      ref={canvasRef}
      className={`world-canvas ${className ?? ''}`}
      tabIndex={0}
      role="img"
      aria-label={label ?? 'Mundo pixel art de PIXEL WORKERS'}
    />
  );
});
