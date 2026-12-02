-- PIXEL WORKERS · agentes de IA: plantilla, configuración y horario por automatización,
-- y datos del agente en cada tarea. La clave de API NUNCA se guarda en la base de datos.
alter table public.automations add column if not exists kind text not null default 'simple';
alter table public.automations add column if not exists config jsonb not null default '{}';
alter table public.automations add column if not exists schedule jsonb;
alter table public.tasks add column if not exists payload jsonb;
