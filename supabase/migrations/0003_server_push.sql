-- PIXEL WORKERS · servidor 24/7 y notificaciones push.
-- Zona horaria (las 08:00 del usuario, no del servidor) y eventos del calendario
-- para que el servidor pueda preparar el plan del día con todo cerrado.
alter table public.settings add column if not exists timezone text not null default 'Europe/Madrid';
alter table public.settings add column if not exists calendar_cache jsonb;
-- Clave PÚBLICA de avisos (la privada solo está en GitHub Secrets → VAPID_PRIVATE_KEY).
alter table public.settings add column if not exists vapid_public text;
-- Para enviar cada aviso una sola vez.
alter table public.tasks add column if not exists notified boolean not null default false;
create index if not exists tasks_notify_idx on public.tasks(notified, status) where notified = false;

-- Suscripciones Web Push de cada dispositivo (iPhone instalado en pantalla de inicio, Android, ordenador).
create table if not exists public.push_subscriptions (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  subscription jsonb not null,
  user_agent text not null default '',
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists "own rows" on public.push_subscriptions;
create policy "own rows" on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
