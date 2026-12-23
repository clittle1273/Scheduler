create table public.prh_members(
 pid text primary key check(pid in ('CL','JL','BB','CD','BF','DK','DC','JK','SM','TR')),
 email text unique not null check(email=lower(trim(email)) and length(email) between 5 and 254),
 feed text unique not null default replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),
 added timestamptz not null default clock_timestamp()
);
create table public.prh_sessions(
 fingerprint text primary key,
 pid text not null references public.prh_members(pid) on delete cascade,
 expires timestamptz not null default now()+interval '12 hours'
);
create table public.prh_limits(bucket text primary key,hits integer not null,expires timestamptz not null);
alter table public.prh_members enable row level security;
alter table public.prh_sessions enable row level security;
alter table public.prh_limits enable row level security;
revoke all on public.prh_members,public.prh_sessions,public.prh_limits from public,anon,authenticated;
grant select,insert,delete,update(feed) on public.prh_members to service_role;
grant select,insert,delete on public.prh_sessions to service_role;
grant select,insert,update on public.prh_limits to service_role;
create function public.prh_attempt(k text) returns int language sql security invoker set search_path='' as $$
 insert into public.prh_limits as t values(k,1,now()+interval '10 minutes')
 on conflict(bucket) do update set hits=case when t.expires<=now() then 1 else t.hits+1 end,
 expires=case when t.expires<=now() then excluded.expires else t.expires end returning hits
$$;
revoke all on function public.prh_attempt(text) from public,anon,authenticated;
grant execute on function public.prh_attempt(text) to service_role;
