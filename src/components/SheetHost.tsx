import { useWorkers } from '../data/selectors';
import type { ID } from '../data/types';
import { ui, useUI } from '../ui';
import { AutomationsPanel } from './Automations';
import { Sheet } from './common';
import { TaskComposer, TaskDetail } from './Tasks';
import { HireForm, WorkerDetail, WorkersPanel } from './Workers';

export function SheetHost({ onLocate }: { onLocate?: (id: ID) => void }) {
  const sheet = useUI((s) => s.sheet);
  const workers = useWorkers();
  if (!sheet) return null;
  const close = () => { ui.closeSheet(); if (sheet.kind === 'worker') ui.selectWorker(null); };
  switch (sheet.kind) {
    case 'new-task': return <Sheet title="Nueva tarea" onClose={close}><TaskComposer workerId={sheet.workerId ?? null} onDone={close} /></Sheet>;
    case 'worker': {
      const w = workers.find((x) => x.id === sheet.id);
      return <Sheet title={w?.name ?? 'Trabajador'} onClose={close}><WorkerDetail id={sheet.id} onLocate={onLocate && ((id) => { onLocate(id); ui.closeSheet(); })} /></Sheet>;
    }
    case 'workers': return <Sheet title="Trabajadores" onClose={close} wide><WorkersPanel /></Sheet>;
    case 'automations': return <Sheet title="Automatizaciones" onClose={close} wide><AutomationsPanel /></Sheet>;
    case 'task': return <Sheet title="Tarea" onClose={close}><TaskDetail id={sheet.id} /></Sheet>;
    case 'hire': return <Sheet title="Contratar trabajador" onClose={close}><HireForm /></Sheet>;
  }
}
