-- Privacy rules, checked as each kind of visitor. Any failure stops the run.
\set ON_ERROR_STOP 1
insert into public.invites (email, is_admin) values ('admin@x.test', true), ('ann@x.test', false), ('bob@x.test', false);
insert into auth.users (id, email, email_confirmed_at) values
 ('00000000-0000-0000-0000-000000000001', 'admin@x.test', now()), ('00000000-0000-0000-0000-000000000002', 'Ann@x.test', now()),
 ('00000000-0000-0000-0000-000000000003', 'bob@x.test', null),    ('00000000-0000-0000-0000-000000000004', 'stranger@x.test', now());

create schema t; grant usage on schema t to public;
create function t.be(n int, method text default 'otp') returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-0000-0000-00000000000' || n, 'amr', jsonb_build_array(jsonb_build_object('method', method)))::text, false); end $$;
create function t.is(got anyelement, want anyelement, what text) returns void language plpgsql as $$ begin
  if got is distinct from want then raise exception 'FAIL %: got %, wanted %', what, got, want; end if; raise notice 'ok %', what; end $$;
create function t.refused(q text, what text) returns void language plpgsql as $$ begin
  begin execute q; exception when insufficient_privilege or check_violation then raise notice 'ok %', what; return; end;
  raise exception 'FAIL %: was allowed', what; end $$;

set role anon;
select t.refused('select * from public.members', 'visitor cannot read members');
select t.refused('select * from public.skills', 'visitor cannot read skills');
select t.refused('select * from public.people()', 'visitor cannot list people');
set role authenticated;
select t.be(2); select t.is(public.my_access(), 'member', 'invited person is a member, whatever the letter case');
insert into public.members (name, area, chat_app, chat_link) values ('Ann', 'North', 'signal', 'https://signal.me/#eu/abc');
insert into public.skills (title) values ('Bread');
select t.is((select count(*) from public.invites), 0::bigint, 'member cannot see invites');
select t.is((select count(*) from public.people()), 0::bigint, 'member cannot list people');
select t.refused($$insert into public.invites (email) values ('pal@x.test')$$, 'member cannot invite');
select t.refused($$update public.members set chat_link = 'javascript:alert(1)'$$, 'script link refused');
select t.refused($$update public.members set chat_link = 'https://evil.test/'$$, 'link must match the chat app');
select t.be(2, 'password'); select t.is(public.my_access(), 'none', 'password login gives no access');
select t.be(3); select t.is(public.my_access(), 'none', 'unconfirmed address gives no access');
select t.be(4); select t.is(public.my_access(), 'none', 'uninvited account has no access');
select t.is((select count(*) from public.members), 0::bigint, 'uninvited account sees no members');
select t.is((select count(*) from public.skills), 0::bigint, 'uninvited account sees no skills');
select t.refused($$insert into public.members (name, area, chat_app, chat_link) values ('S', 'North', 'signal', 'https://signal.me/#eu/abc')$$, 'uninvited account cannot join');
select t.be(1); select t.is(public.my_access(), 'admin', 'admin is recognized');
insert into public.members (name, area, chat_app, chat_link) values ('Admin', 'North', 'other', 'https://chat.example.com/a?b=1');
with u as (update public.skills set title = 'Hacked' returning 1) select t.is(count(*), 0::bigint, 'nobody edits another person''s skill') from u;
select t.refused($$insert into public.skills (member_id, title) values ('00000000-0000-0000-0000-000000000002', 'Fake')$$, 'nobody posts as another person');
select t.refused($$insert into public.invites (email, is_admin) values ('boss@x.test', true)$$, 'app cannot create admins');
insert into public.invites (email) values ('new@x.test');
delete from public.invites where email in ('ann@x.test', 'admin@x.test');
select t.is((select count(*) from public.people()), 3::bigint, 'admin row survives, Ann removed, new invite added');
select t.is((select count(*) from public.skills), 0::bigint, 'removing an invite removes the skills');
select t.be(2); select t.is(public.my_access(), 'none', 'removed person loses access at once');
reset role; set role supabase_auth_admin;
select t.is(public.only_invited('{"user":{"email":"New@x.test"}}'), '{}'::jsonb, 'hook lets invited address in');
select t.is(public.only_invited('{"user":{"email":"no@x.test"}}') #>> '{error,http_code}', '403', 'hook stops uninvited address');
reset role;
