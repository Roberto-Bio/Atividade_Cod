-- Apply to the Supabase project configured in cloud-config.js.
begin;

create table public.provaqr_projects (
  user_id uuid not null references auth.users(id) on delete cascade,
  exam_id text collate "C" not null,
  created_at timestamptz not null,
  project jsonb not null,
  primary key (user_id, exam_id)
);

alter table public.provaqr_projects enable row level security;
revoke all on public.provaqr_projects from public, anon, authenticated;

create function public.provaqr_sync_projects(expected_owner uuid, incoming jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null or expected_owner is distinct from owner_id then
    raise exception 'Conta da avaliação inválida' using errcode = '42501';
  end if;
  if jsonb_typeof(incoming) is distinct from 'array' then
    raise exception 'Envio de avaliações inválido' using errcode = '22023';
  end if;
  if jsonb_array_length(incoming) > 3 or pg_column_size(incoming) > 24000000 then
    raise exception 'Envio de avaliações excede o limite' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(incoming) as item
    where jsonb_typeof(item->'project') is distinct from 'object'
       or coalesce(item->'project'->>'id', '') !~ '^[A-Za-z0-9_-]{1,100}$'
       or jsonb_typeof(item->'project'->'versions') is distinct from 'array'
       or item->>'created_at' is null
  ) then
    raise exception 'Projeto privado inválido' using errcode = '22023';
  end if;

  -- Serialize whole batches per account so the retention limit is atomic.
  perform pg_advisory_xact_lock(hashtextextended('provaqr_projects:' || owner_id::text, 0));

  insert into public.provaqr_projects (user_id, exam_id, created_at, project)
    select owner_id, item->'project'->>'id',
           least((item->>'created_at')::timestamptz, statement_timestamp()),
           item->'project'
    from jsonb_array_elements(incoming) as item
    on conflict (user_id, exam_id) do update set project = excluded.project;

  delete from public.provaqr_projects
  where user_id = owner_id and exam_id in (
    select exam_id from public.provaqr_projects where user_id = owner_id
    order by created_at desc, exam_id desc offset 3
  );

  return (
    select coalesce(jsonb_agg(jsonb_build_object('project', project, 'created_at', created_at)
                              order by created_at desc, exam_id desc), '[]'::jsonb)
    from public.provaqr_projects where user_id = owner_id
  );
end;
$$;

revoke all on function public.provaqr_sync_projects(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.provaqr_sync_projects(uuid, jsonb) to authenticated;

commit;
