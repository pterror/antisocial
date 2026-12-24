-- New sorts of things, facts, acts and rules, while it runs, by anyone.
--
-- Someone who makes them gets a Postgres role and a schema of their own, connects as that role, and
-- writes ordinary SQL: tables, constraints, triggers, functions. Registering a table (0004) is what the
-- tables in this schema do too, by the same functions. Their code reaches everyone else's things only
-- through what `maker` is granted here and in 0010: reading what the person it runs for may see, and the
-- acts, checked for that person.

do $$ begin create role maker nologin; exception when duplicate_object or unique_violation then null; end $$;
-- What the app's server logs in as (a member of). Not a superuser, and owner of nothing.
do $$ begin create role world_server nologin bypassrls; exception when duplicate_object or unique_violation then null; end $$;

create table maker_role (
  person bigint primary key references thing on delete cascade,
  role oid not null unique,
  schema name not null unique
);

create function add_maker(person_ bigint, schema_ name) returns name
language plpgsql security definer set search_path = public, pg_temp as $$
declare role_ name := format('maker_%s_%s', (select oid from pg_database where datname = current_database()), person_);
begin
  if schema_ !~ '^[a-z][a-z0-9_]*$' or schema_ ~ '^pg_' then perform refuse('AN403', 'not a name for a schema'); end if;
  execute format('create role %I login in role maker', role_);
  execute format('alter role %I set statement_timeout = ''10s''', role_);
  execute format('alter role %I set lock_timeout = ''2s''', role_);
  execute format('grant connect on database %I to %I', current_database(), role_);
  execute format('create schema %I authorization %I', schema_, role_);
  execute format('grant usage on schema %I to world_server', schema_);
  insert into maker_role values (person_, role_::regrole::oid, schema_);
  return role_;
end $$;
