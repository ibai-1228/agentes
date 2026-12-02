import { timeAgo, useActivity, useWorkers } from '../data/selectors';
import type { ActivityKind } from '../data/types';
import { useNow } from '../hooks/useNow';
import { ui } from '../ui';
import { Avatar, Empty } from './common';
import { Icon, type IconName } from './Icon';

const KIND_ICON: Record<ActivityKind, IconName> = {
  task_created: 'plus', task_started: 'tasks', task_done: 'check', task_failed: 'close', worker_hired: 'workers',
  worker_moved: 'rooms', automation_created: 'bolt', automation_run: 'bolt', automation_toggled: 'bolt', system: 'cloud',
};

export function ActivityFeed({ limit = 80 }: { limit?: number }) {
  const items = useActivity().slice(0, limit);
  const workers = useWorkers();
  const now = useNow(true, 30_000);
  if (!items.length) return <Empty>Sin actividad todavía.</Empty>;
  return (
    <ol className="feed" aria-live="polite">
      {items.map((a) => {
        const w = workers.find((x) => x.id === a.worker_id);
        return (
          <li key={a.id} className={`feed-item k-${a.kind}`}>
            {w ? <Avatar worker={w} size={32} /> : <span className="feed-ico"><Icon name={KIND_ICON[a.kind]} size={16} /></span>}
            <button className="feed-text" disabled={!a.task_id} onClick={() => a.task_id && ui.openSheet({ kind: 'task', id: a.task_id })}>
              <span>{a.message}</span>
              <time dateTime={a.created_at}>{timeAgo(a.created_at, now)}</time>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
