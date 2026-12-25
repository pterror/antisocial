-- Accounts that can't be signed in to for a time, or until somebody says otherwise. What their people said stays.
create table server.suspended (
  account uuid primary key references account on delete cascade,
  until timestamptz,
  why text,
  at timestamptz not null default now()
);
create function server.suspension(account_ uuid) returns table (until timestamptz, why text) language sql stable set search_path = public, pg_temp as $$
  select s.until, s.why from server.suspended s where s.account = account_ and (s.until is null or s.until > now())
$$;
-- What those who run the server did to it, in the same list as what's done anywhere else, as done to the world.
create function server.note(by_ uuid, person_ bigint, did_ text, about_ uuid, why_ text) returns void language sql set search_path = public, pg_temp as $$
  insert into deed (who, did, place, why, called)
    values (coalesce(person_, (select min(a.person) from acts_as a where a.account = by_)), did_, 1, why_,
      (select string_agg(coalesce(n.name, t.key::text), ', ' order by t.id) from acts_as a join thing t on t.id = a.person left join named n on n.thing = t.id where a.account = about_))
$$;
grant select, insert, update, delete on server.suspended to world_server;
grant execute on function server.suspension(uuid), server.note(uuid, bigint, text, uuid, text) to world_server;
