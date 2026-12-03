-- PIXEL WORKERS · instalación completa en Supabase (pegar entero en SQL Editor → Run).
-- Se puede ejecutar varias veces sin problema.

-- ===== 0001_pixel_workers.sql =====
-- PIXEL WORKERS · esquema centralizado (Supabase / Postgres)
-- Cada fila pertenece a un usuario (auth.users). RLS garantiza que cada
-- persona solo ve y modifica sus propios datos desde cualquier dispositivo.
-- Los ids son texto generado en el cliente (UUID o deterministas para semillas
-- y ejecuciones de automatizaciones) → inserciones idempotentes entre dispositivos.

create table if not exists public.rooms (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  kind text not null check (kind in ('office','lab','server','library','lounge')),
  position int not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.workers (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  role text not null default '',
  room_id text not null references public.rooms(id) on delete cascade,
  look jsonb not null default '{"hair":0,"skin":0,"shirt":0,"pants":0}',
  level int not null default 1,
  tasks_done int not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.automations (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  task_title text not null,
  worker_id text references public.workers(id) on delete set null,
  interval_minutes int not null check (interval_minutes >= 1),
  enabled boolean not null default true,
  last_run_at timestamptz,
  next_run_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  description text not null default '',
  worker_id text references public.workers(id) on delete set null,
  status text not null default 'pending' check (status in ('pending','running','done','failed')),
  priority text not null default 'normal' check (priority in ('low','normal','high')),
  duration_ms int not null default 10000,
  result text,
  automation_id text references public.automations(id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.activity (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null,
  message text not null,
  worker_id text,
  task_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.settings (
  id text primary key, -- = user_id
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  display_name text not null default '',
  quality text not null default 'auto' check (quality in ('auto','high','low')),
  show_fps boolean not null default false,
  reduce_motion boolean not null default false,
  show_names boolean not null default true,
  updated_at timestamptz not null default now()
);

create index if not exists rooms_user_idx on public.rooms(user_id);
create index if not exists workers_user_idx on public.workers(user_id);
create index if not exists tasks_user_created_idx on public.tasks(user_id, created_at desc);
create index if not exists tasks_user_status_idx on public.tasks(user_id, status);
create index if not exists automations_user_idx on public.automations(user_id);
create index if not exists activity_user_created_idx on public.activity(user_id, created_at desc);

-- Seguridad a nivel de fila: cada usuario, solo lo suyo.
do $$
declare t text;
begin
  foreach t in array array['rooms','workers','tasks','automations','activity','settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format($p$create policy "own rows" on public.%I for all to authenticated
                     using (user_id = auth.uid()) with check (user_id = auth.uid())$p$, t);
  end loop;
end $$;

-- Tiempo real: emitir cambios de todas las tablas (filtrados por RLS + user_id).
do $$
declare t text;
begin
  foreach t in array array['rooms','workers','tasks','automations','activity','settings'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- Mantener el historial de actividad acotado (últimas 500 entradas por usuario).
create or replace function public.trim_activity() returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.activity a
   where a.user_id = new.user_id
     and a.id in (select id from public.activity where user_id = new.user_id order by created_at desc offset 500);
  return null;
end $$;
drop trigger if exists trim_activity on public.activity;
create trigger trim_activity after insert on public.activity for each row execute function public.trim_activity();

-- ===== 0002_ai_agents.sql =====
-- PIXEL WORKERS · agentes de IA: plantilla, configuración y horario por automatización,
-- y datos del agente en cada tarea. La clave de API NUNCA se guarda en la base de datos.
alter table public.automations add column if not exists kind text not null default 'simple';
alter table public.automations add column if not exists config jsonb not null default '{}';
alter table public.automations add column if not exists schedule jsonb;
alter table public.tasks add column if not exists payload jsonb;

-- ===== 0003_server_push.sql =====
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

-- ===== 0004_dispatch.sql =====
-- PIXEL WORKERS · arranque fiable del servidor.
-- GitHub no garantiza sus horarios programados (en repos nuevos tarda horas o se
-- los salta). Aquí Supabase comprueba cada minuto si hay trabajo y, si lo hay,
-- pide a GitHub que ejecute el servidor. Al crear una tarea lo pide al momento.
-- Necesita un token de GitHub guardado en el Vault con el nombre 'github_token'
-- (ver supabase/activar-servidor.sql).

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- Estado interno (sin acceso desde la app: RLS sin políticas).
create table if not exists public.pw_runner_state (
  id int primary key default 1,
  repo text not null default 'ibai-1228/agentes',
  last_dispatch timestamptz
);
insert into public.pw_runner_state (id) values (1) on conflict (id) do nothing;
alter table public.pw_runner_state enable row level security;

-- Pide a GitHub que lance el workflow del servidor (como mucho una vez cada 90 s).
create or replace function public.pw_dispatch() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  token text;
  st public.pw_runner_state;
begin
  select decrypted_secret into token from vault.decrypted_secrets where name = 'github_token' limit 1;
  if token is null or token = '' then return; end if;
  select * into st from public.pw_runner_state where id = 1 for update;
  if st.last_dispatch is not null and st.last_dispatch > now() - interval '90 seconds' then return; end if;
  update public.pw_runner_state set last_dispatch = now() where id = 1;
  perform net.http_post(
    url := 'https://api.github.com/repos/' || st.repo || '/actions/workflows/automations.yml/dispatches',
    body := '{"ref":"main"}'::jsonb,
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || token,
      'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'pixel-workers',
      'Content-Type', 'application/json'
    )
  );
end $$;

-- ¿Hay algo que hacer? (automatizaciones vencidas, tareas en cola, tareas abandonadas o avisos sin enviar)
create or replace function public.pw_has_work() returns boolean
language sql stable security definer set search_path = public as $$
  select
    exists (select 1 from automations where enabled and coalesce(kind, 'simple') <> 'simple' and next_run_at <= now() + interval '1 minute')
    or exists (
      select 1 from tasks
      where status = 'pending' and created_at > now() - interval '3 days'
        and not (automation_id is not null and payload is null)
        and coalesce((payload -> 'config' ->> '__retryAt')::timestamptz, '-infinity'::timestamptz) <= now()
    )
    or exists (select 1 from tasks where status = 'running' and payload ->> 'mode' = 'ai' and started_at < now() - interval '15 minutes')
    or exists (select 1 from tasks where notified = false and status in ('done', 'failed') and automation_id is not null and completed_at > now() - interval '36 hours');
$$;

create or replace function public.pw_tick() returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.pw_has_work() then perform public.pw_dispatch(); end if;
end $$;

-- Nueva tarea en cola → arrancar el servidor ya.
create or replace function public.pw_on_task() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'pending' then perform public.pw_dispatch(); end if;
  return null;
end $$;
drop trigger if exists pw_on_task on public.tasks;
create trigger pw_on_task after insert on public.tasks for each row execute function public.pw_on_task();

-- Nadie desde la app puede llamar a estas funciones directamente.
revoke all on function public.pw_dispatch() from public, anon, authenticated;
revoke all on function public.pw_tick() from public, anon, authenticated;
revoke all on function public.pw_has_work() from public, anon, authenticated;

-- Comprobación cada minuto.
select cron.unschedule(jobid) from cron.job where jobname = 'pixel-workers';
select cron.schedule('pixel-workers', '* * * * *', 'select public.pw_tick();');
