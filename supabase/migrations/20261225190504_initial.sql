-- Slug's tables. The browser uses Supabase for login only: every table has RLS on and no policies,
-- and only the API's secret key (the service_role) is granted access.

create table public.profiles (
  user_id uuid primary key references auth.users on delete cascade,
  prompts_left int not null default 0 check (prompts_left >= 0),
  blocked boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  sandbox_id text,
  current_version_id uuid,
  deleting_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.projects (user_id, created_at desc);

create table public.turns (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  kind text not null check (kind in ('chat', 'restore', 'publish')),
  status text not null default 'running' check (status in ('running', 'done', 'stopped', 'failed', 'interrupted')),
  prompts_used int not null default 0,
  error_code text,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);
-- One running turn per project. This also covers restore and publish.
create unique index one_running_turn on public.turns (project_id) where status = 'running';
create index on public.turns (project_id, created_at desc);
create index on public.turns (created_at) where prompts_used > 0;

create table public.messages (
  id bigint primary key generated always as identity,
  project_id uuid not null references public.projects on delete cascade,
  turn_id uuid not null references public.turns on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content jsonb not null,
  created_at timestamptz not null default now()
);
create index on public.messages (project_id, id);
create index on public.messages (turn_id);

create table public.versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  number int not null,
  turn_id uuid references public.turns on delete set null,
  restored_from int,
  label text not null,
  snapshot_path text not null,
  size_bytes int not null,
  checks_passed boolean not null default false,
  created_at timestamptz not null default now(),
  unique (project_id, number)
);
create index on public.versions (turn_id);

alter table public.projects
  add foreign key (current_version_id) references public.versions on delete set null;
create index on public.projects (current_version_id);

-- No cascade here: a project can't disappear while its app is still live.
create table public.publications (
  project_id uuid primary key references public.projects on delete restrict,
  worker_name text not null unique,
  version_id uuid not null references public.versions,
  url text not null,
  created_at timestamptz not null default now()
);
create index on public.publications (version_id);

create table public.usage_events (
  id bigint primary key generated always as identity,
  user_id uuid references public.profiles on delete set null,
  turn_id uuid references public.turns on delete set null,
  model text not null,
  input_tokens int not null default 0,
  cached_tokens int not null default 0,
  thought_tokens int not null default 0,
  output_tokens int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.usage_events (user_id);
create index on public.usage_events (turn_id);

-- Creates a project unless the user already has the most they may have.
create function public.create_project(p_user uuid, p_name text, p_max int)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  new_id uuid;
begin
  -- Locking the user's row makes two simultaneous requests count one after the other.
  perform 1 from public.profiles where user_id = p_user for update;
  if (select count(*) from public.projects where user_id = p_user) >= p_max then
    return null;
  end if;
  insert into public.projects (user_id, name) values (p_user, p_name) returning id into new_id;
  return new_id;
end $$;

-- Starts a turn, or says why it can't: not_found, blocked, busy, slots, daily_limit, no_prompts.
-- Nothing is changed unless a turn starts.
create function public.start_turn(p_user uuid, p_project uuid, p_kind text, p_daily_cap int, p_max_running int)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  is_blocked boolean;
  balance int;
  cost int := case when p_kind = 'chat' then 1 else 0 end;
  new_id uuid;
begin
  -- One start at a time across all users, so nobody can slip past the shared limits.
  perform pg_advisory_xact_lock(7584);

  select p.blocked, p.prompts_left into is_blocked, balance
  from public.projects j join public.profiles p on p.user_id = j.user_id
  where j.id = p_project and j.user_id = p_user and j.deleting_at is null
  for update of p;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if is_blocked then return jsonb_build_object('error', 'blocked'); end if;
  if exists (select 1 from public.turns where project_id = p_project and status = 'running') then
    return jsonb_build_object('error', 'busy');
  end if;
  if (select count(*) from public.turns where status = 'running') >= p_max_running then
    return jsonb_build_object('error', 'slots');
  end if;
  if cost > 0 then
    -- Midnight in California, when Gemini's daily quota resets.
    if (select coalesce(sum(prompts_used), 0) from public.turns
        where prompts_used > 0
          and created_at >= date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles') >= p_daily_cap then
      return jsonb_build_object('error', 'daily_limit');
    end if;
    if balance < cost then return jsonb_build_object('error', 'no_prompts'); end if;
    update public.profiles set prompts_left = prompts_left - cost where user_id = p_user;
  end if;

  insert into public.turns (project_id, kind, prompts_used) values (p_project, p_kind, cost) returning id into new_id;
  return jsonb_build_object('turn_id', new_id);
end $$;

-- Ends a running turn. Calling it again changes nothing, so a prompt can't be given back twice.
create function public.finish_turn(p_turn uuid, p_status text, p_error text, p_refund boolean)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  t public.turns;
begin
  select * into t from public.turns where id = p_turn and status = 'running' for update;
  if not found then return false; end if;
  if p_refund and t.prompts_used > 0 then
    update public.profiles set prompts_left = prompts_left + t.prompts_used
    where user_id = (select user_id from public.projects where id = t.project_id);
  end if;
  update public.turns
  set status = p_status, error_code = p_error, finished_at = now(),
      prompts_used = case when p_refund then 0 else prompts_used end
  where id = p_turn;
  return true;
end $$;

-- Records a saved snapshot as the project's newest, current version.
create function public.add_version(p_project uuid, p_turn uuid, p_label text, p_path text, p_size int, p_passed boolean, p_restored_from int)
returns public.versions language plpgsql security invoker set search_path = '' as $$
declare
  v public.versions;
begin
  perform 1 from public.projects where id = p_project for update;
  insert into public.versions (project_id, number, turn_id, label, snapshot_path, size_bytes, checks_passed, restored_from)
  values (p_project, (select coalesce(max(number), 0) + 1 from public.versions where project_id = p_project),
          p_turn, p_label, p_path, p_size, p_passed, p_restored_from)
  returning * into v;
  update public.projects set current_version_id = v.id where id = p_project;
  return v;
end $$;

alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.turns enable row level security;
alter table public.messages enable row level security;
alter table public.versions enable row level security;
alter table public.publications enable row level security;
alter table public.usage_events enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Source files of every version. Private: only the API reads or writes it.
insert into storage.buckets (id, name, public, file_size_limit)
values ('snapshots', 'snapshots', false, 10485760)
on conflict (id) do nothing;
