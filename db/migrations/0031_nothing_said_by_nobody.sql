-- What was removed and only keeps its place isn't put anywhere else, and nothing is said in its name (README, "Removing").

-- After the foreign keys (these go by name), whose locks wait for whoever is emptying it.
create function not_empty() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if is_empty(new.thing) then perform refuse('AN409', 'it was removed'); end if;
  return null;
end $$;
create trigger stays_empty after insert on placed for each row execute function not_empty();
create trigger stays_empty after insert on is_a for each row execute function not_empty();

CREATE OR REPLACE FUNCTION public.empty_out(thing_ bigint, own_ boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare t record;
begin
  -- Whoever is putting it somewhere, or saying more in it, is waited for, and the next find it empty.
  perform 1 from thing where id = thing_ for update;
  if is_empty(thing_) then return; end if;
  perform note_gone(thing_, (select author from thing where id = thing_), own_);
  update placed set until = '-infinity', actor = null where thing = thing_ and shares and (until is null or until > now());
  delete from placed where thing = thing_ and not shares;
  delete from refers where thing = thing_ and how not in (select how from keeps_place);
  for t in select k.tbl, 'thing'::name as about from kind k join is_a i on i.kind = k.id where i.thing = thing_
      -- What people did with it, like a vote, has a `person` and stays theirs. Rules go on holding for what's in it.
      union all select x.tbl, x.about from travels x where x.tbl <> 'may'::regclass and not exists (select 1 from kind k where k.tbl = x.tbl)
        and not exists (select 1 from pg_attribute a where a.attrelid = x.tbl and a.attname = 'person' and not a.attisdropped) loop
    execute format('delete from %s where %I = $1', t.tbl, t.about) using thing_;
  end loop;
  delete from copied where thing = thing_;
  delete from sealed where thing = thing_;
  delete from said_edit where thing = thing_;
  delete from published where thing = thing_;
  delete from pinned where thing = thing_;
  delete from handle where thing = thing_;
  -- Nobody's, so that nothing says whose it was; `gone` knows.
  update thing set author = null where id = thing_;
end $function$

;
CREATE OR REPLACE FUNCTION public.copy_thing(thing_ bigint, place_ bigint DEFAULT NULL::bigint, name_ text DEFAULT NULL::text, rank_ text DEFAULT NULL::text, key_ uuid DEFAULT uuidv7(), pick_ jsonb DEFAULT NULL::jsonb, ask_ boolean DEFAULT false)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare me bigint := need('see', thing_); job_ bigint; root_ bigint; pick jsonb := read_pick(pick_);
begin
  if thing_ = 1 or not is_copied(thing_) then perform refuse('AN400', 'this is not copied'); end if;
  if is_empty(thing_) then perform refuse('AN409', 'it was removed'); end if;
  if exists (select 1 from role where thing = thing_) then perform refuse('AN400', 'a role belongs to one place'); end if;
  if place_ is not null and not can(me, 'add', place_) then perform need('suggest', place_); end if;
  delete from copying where key = key_ and actor = me and at = 'asked';
  if exists (select 1 from thing where key = key_) then perform refuse('AN409', 'this was already made'); end if;
  insert into copying (key, actor, what, into_place, place, name, rank, pick, only_ask) values (key_, me, thing_, place_ is not null, place_, name_, rank_, pick, ask_)
    on conflict (key) do nothing returning id into job_;
  if job_ is null then perform refuse('AN409', 'this was already made'); end if;
  if not ask_ then
    insert into thing (key, author, dated) select key_, me, dated from thing where id = thing_ returning id into root_;
    update copying set root = root_ where id = job_;
    update acting set given = given || root_ where pid = pg_backend_pid() and only_ is not null;
  end if;
  insert into copying_of (job, old, new, inner_, picks) select job_, thing_, root_, k.inner_, k.picks from picked(pick, thing_, '{}') k;
  perform go_on_copying(job_, portion());
  return root_;
end $function$

;

-- Removing anything looks for what goes with it in these tables too, and a trigger for each statement runs also when there
-- was nothing: so every removal said that the tables were others now.
do $$ declare t text; begin
  foreach t in array '{kind,mark,standing,act,reading,implies,travels,points_at}'::text[] loop
    execute format('drop trigger shaped on %I', t);
    execute format('create trigger shaped after insert or update or delete on %I for each row execute function shaped_by_row()', t);
  end loop;
end $$;

grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;
