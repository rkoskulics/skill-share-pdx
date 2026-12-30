-- Skill Share PDX: tables, privacy rules and the invite check.
-- Run once in the Supabase SQL editor of a new project, then add yourself:
--   insert into public.invites (email, is_admin) values ('you@example.com', true);
begin;

create schema if not exists private;
revoke all on schema private from public;

-- Which links each chat app may use. js/shared.js has the same rules.
create function private.chat_link_ok(app text, link text) returns boolean
language sql immutable set search_path = '' as $$
  select length(link) <= 300 and case app
    when 'signal'    then link ~ '^https://signal\.me/#(eu|p)/[A-Za-z0-9_+=.%-]+$'
    when 'whatsapp'  then link ~ '^https://wa\.me/[A-Za-z0-9/]+$'
    when 'telegram'  then link ~ '^https://t\.me/[A-Za-z0-9_+/]+$'
    when 'discord'   then link ~ '^https://discord\.com/users/[0-9]+$'
    when 'messenger' then link ~ '^https://m\.me/[A-Za-z0-9.]+$'
    when 'other'     then link ~ '^https://[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+(/[^[:space:]"<>]*)?$'
    else false end
$$;

-- The invite list is the only thing that grants access.
create table public.invites (
  email      text primary key check (email = lower(btrim(email)) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and length(email) <= 254),
  note       text not null default '' check (length(note) <= 80),
  is_admin   boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.members (
  id           uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  name         text not null check (length(btrim(name)) between 1 and 60),
  area         text not null check (length(area) between 1 and 40),
  neighborhood text not null default '' check (length(neighborhood) <= 60),
  chat_app     text not null,
  chat_link    text not null,
  created_at   timestamptz not null default now(),
  constraint chat_link_matches_app check (private.chat_link_ok(chat_app, chat_link))
);

create table public.skills (
  id         uuid primary key default gen_random_uuid(),
  member_id  uuid not null default auth.uid() references public.members (id) on delete cascade,
  title      text not null check (length(btrim(title)) between 2 and 80),
  details    text not null default '' check (length(details) <= 600),
  created_at timestamptz not null default now()
);
create index skills_member_id on public.skills (member_id);

-- 'admin', 'member' or 'none' for whoever is calling. It reads the invite list
-- each time, so removing an invite cuts access at once. The address must be
-- confirmed, and the login must have come from an email, never a password:
-- otherwise a stranger could register an invited person's address first.
create function private.access() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when i.is_admin then 'admin' else 'member' end
    from auth.users u join public.invites i on i.email = lower(u.email)
    where u.id = auth.uid()
      and u.email_confirmed_at is not null
      and exists (select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]')) m
                  where m ->> 'method' in ('otp', 'magiclink', 'email/signup'))
      and not exists (select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]')) m
                  where m ->> 'method' = 'password')
  ), 'none')
$$;

create function public.my_access() returns text
language sql stable set search_path = '' as $$ select private.access() $$;

-- Admin screen: the invite list, with the name of everyone who has joined.
create function public.people()
returns table (email text, note text, is_admin boolean, created_at timestamptz, name text)
language sql stable security definer set search_path = '' as $$
  select i.email, i.note, i.is_admin, i.created_at, m.name
  from public.invites i
  left join auth.users u on lower(u.email) = i.email
  left join public.members m on m.id = u.id
  where private.access() = 'admin'
  order by i.is_admin desc, i.created_at desc
$$;

-- Removing an invite also removes that person's profile and skills.
create function private.forget_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.members
  where id in (select id from auth.users where lower(email) = old.email);
  return old;
end $$;
create trigger forget_member after delete on public.invites
  for each row execute function private.forget_member();

-- Row rules.
alter table public.invites enable row level security;
alter table public.members enable row level security;
alter table public.skills  enable row level security;

create policy "admins read invites" on public.invites for select to authenticated
  using ((select private.access()) = 'admin');
create policy "admins invite members" on public.invites for insert to authenticated
  with check ((select private.access()) = 'admin' and not is_admin);
create policy "admins remove members" on public.invites for delete to authenticated
  using ((select private.access()) = 'admin' and not is_admin);

create policy "members read profiles" on public.members for select to authenticated
  using ((select private.access()) <> 'none');
create policy "members add own profile" on public.members for insert to authenticated
  with check (id = (select auth.uid()) and (select private.access()) <> 'none');
create policy "members edit own profile" on public.members for update to authenticated
  using (id = (select auth.uid()) and (select private.access()) <> 'none')
  with check (id = (select auth.uid()));

create policy "members read skills" on public.skills for select to authenticated
  using ((select private.access()) <> 'none');
create policy "members add own skills" on public.skills for insert to authenticated
  with check (member_id = (select auth.uid()) and (select private.access()) <> 'none');
create policy "members edit own skills" on public.skills for update to authenticated
  using (member_id = (select auth.uid()) and (select private.access()) <> 'none')
  with check (member_id = (select auth.uid()));
create policy "members delete own skills" on public.skills for delete to authenticated
  using (member_id = (select auth.uid()) and (select private.access()) <> 'none');

-- Visitors who are not logged in get nothing at all.
revoke all on public.invites, public.members, public.skills from anon, authenticated;
grant select, insert, delete         on public.invites to authenticated;
grant select, insert, update         on public.members to authenticated;
grant select, insert, update, delete on public.skills  to authenticated;
revoke all on function public.my_access(), public.people() from public, anon;
grant execute on function public.my_access(), public.people() to authenticated;
grant usage on schema private to authenticated;
revoke all on all functions in schema private from public;
grant execute on function private.access(), private.chat_link_ok(text, text) to authenticated;

-- Before User Created hook: stops accounts and emails for uninvited addresses.
-- Turn it on under Authentication > Hooks. The row rules hold without it.
create function public.only_invited(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (select 1 from public.invites where email = lower(event -> 'user' ->> 'email')) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'not_invited'));
end $$;
revoke all on function public.only_invited(jsonb) from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.only_invited(jsonb) to supabase_auth_admin;

commit;
