-- PIXEL WORKERS · ACTIVAR EL SERVIDOR (pegar entero en Supabase → SQL Editor → Run)
--
-- PASO ÚNICO: sustituye PEGA_AQUI_TU_TOKEN (línea de abajo) por tu token de GitHub
-- (empieza por github_pat_…). Se guarda cifrado en el Vault de Supabase.
do $$
declare
  t text := 'PEGA_AQUI_TU_TOKEN';
  sid uuid;
begin
  if t = 'PEGA_AQUI_TU_TOKEN' or t = '' then raise exception 'Falta pegar tu token de GitHub en la línea 7'; end if;
  select id into sid from vault.secrets where name = 'github_token';
  if sid is null then perform vault.create_secret(t, 'github_token');
  else perform vault.update_secret(sid, t);
  end if;
end $$;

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

-- Comprobación: arranca el servidor ahora mismo (si todo va bien, en 1-2 minutos verás
-- una ejecución nueva en GitHub → Actions → «Automatizaciones (servidor)»).
update public.pw_runner_state set last_dispatch = null where id = 1;
select public.pw_dispatch();
