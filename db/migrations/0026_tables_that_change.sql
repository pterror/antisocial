-- What a server knows of the tables there are comes also from Postgres's own, which no log has. So each transaction that
-- changes any of them, or what's registered, says so in a row, which is in the log among the rows around it.
create table shaped (
  xid xid8 not null,
  -- The table that is now another; 0 if it's not known which, or if it's something else, such as a function.
  tbl oid not null,
  at timestamptz not null default now(),
  primary key (xid, tbl)
);
create function shape(tables oid[]) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into shaped (xid, tbl) select distinct pg_current_xact_id(), t from unnest(tables) t on conflict do nothing;
  -- Whoever read the tables before these has long read them again.
  delete from shaped where (xid, tbl) in (select s.xid, s.tbl from shaped s where s.at < now() - interval '1 day' for update skip locked);
end $$;

create function shaped_by_ddl() returns event_trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare tables oid[];
begin
  if tg_event = 'sql_drop' then
    tables := array(select 0::oid from pg_event_trigger_dropped_objects() d where not d.is_temporary limit 1);
  else
    -- Creating a trigger or a policy, or granting something, rewrites nothing that a table is.
    tables := array(select case when c.classid = 'pg_class'::regclass and c.object_type in ('table', 'table column') then c.objid else 0 end
      from pg_event_trigger_ddl_commands() c where c.schema_name is distinct from 'pg_temp');
  end if;
  if tables <> '{}' then perform shape(tables); end if;
end $$;
create event trigger shaped_by_ddl on ddl_command_end execute function shaped_by_ddl();
create event trigger shaped_by_drop on sql_drop execute function shaped_by_ddl();

create function shaped_by_row() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin perform shape('{0}'); return null; end $$;
do $$ declare t text; begin
  foreach t in array '{kind,mark,standing,act,reading,implies,travels,points_at}'::text[] loop
    execute format('create trigger shaped after insert or update or delete on %I for each statement execute function shaped_by_row()', t);
  end loop;
end $$;

grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;
