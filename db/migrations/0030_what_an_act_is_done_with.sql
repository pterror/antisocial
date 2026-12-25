-- 1. What an act is done with can be ruled out: this reaction, votes against, polls with more than ten answers, not here.
-- `may` says who may do an act at all, and these say what it may not be done with (README, "Rules").
create table may_with (
  thing bigint not null references thing on delete cascade,
  act text collate "C" not null references act on delete cascade,
  -- A condition on the act's arguments, a jsonpath: `$.value < 0`.
  given text collate "C" not null,
  stand text collate "C" not null,
  who bigint not null default 1 references thing on delete cascade,
  reach text not null default 'both' check (reach in ('both', 'itself', 'inside')),
  -- Yes spares someone what another row for the same place refuses.
  yes boolean not null default false,
  until timestamptz,
  weight int not null default 0,
  primary key (thing, act, given, stand, who, reach)
);
create index may_with_act on may_with (act);
create index may_with_who on may_with (who);
create index may_with_until on may_with (until) where until is not null;
alter table may_with replica identity full;
select guarded('may_with', 'thing'), remembers('may_with', 'thing');
insert into travels select 'may_with'::regclass, 'thing', shown, copied, needs, inside from travels where tbl = 'may'::regclass;

-- Whether that act done with these arguments is refused to someone there. Each place says it for itself and all in it, and
-- nothing nearer loosens it. What's in several places is refused if it is in all of them.
create function ruled_out(person_ bigint, act_ text, args_ jsonb, thing_ bigint, passed_ bigint[] default '{}') returns boolean language plpgsql stable set search_path = public, pg_temp as $$
declare yes_ boolean; up_ bigint[]; mine boolean := cardinality(passed_) = 0 and exists (select 1 from thing where id = thing_ and author = person_) and still_theirs(person_, thing_);
begin
  select m.yes into yes_ from may_with m where m.thing = thing_ and m.act = act_ and (m.until is null or m.until > now())
      and m.reach <> case when passed_ = '{}' then 'inside' else 'itself' end and coalesce(args_ @@ m.given::jsonpath, false)
      and case m.stand when 'anyone' then true when 'self' then m.who = person_ when 'author' then mine
        else stands(m.stand, m.who, person_) or (m.stand = 'member' and belongs(person_, m.who)) end
    order by m.stand = 'self' desc, m.weight desc, m.yes desc limit 1;
  if not yes_ then return true; end if;
  if thing_ = 1 then return false; end if;
  select coalesce(array_agg(p.place), '{1}') into up_ from placed p where p.thing = thing_ and p.shares;
  return coalesce((select bool_and(ruled_out(person_, act_, args_, x, passed_ || thing_)) from unnest(up_) x where x <> all (passed_ || thing_)), false);
end $$;

create function check_condition(given_ text) returns void language plpgsql immutable set search_path = public, pg_temp as $$
begin
  if not coalesce(pg_input_is_valid(given_, 'jsonpath'), false) then perform refuse('AN400', 'a condition is written as a jsonpath, like $.value < 0'); end if;
end $$;
create function allow_with(thing_ bigint, act_ text, given_ text, stand_ text default 'anyone', who_ bigint default 1, yes_ boolean default false, reach_ text default 'both',
  until_ timestamptz default null, weight_ int default 0) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('rule', thing_);
  perform mine_to_say(thing_, stand_, who_);
  perform check_condition(given_);
  if not exists (select 1 from act where name = act_ and fn is not null) then perform refuse('AN404', 'nobody knows how to do that'); end if;
  if act_ in ('allow_with', 'no_rule_with') then perform refuse('AN409', 'nobody could change this back'); end if;
  insert into may_with (thing, act, given, stand, who, reach, yes, until, weight) values (thing_, act_, given_, stand_, who_, reach_, yes_, until_, weight_)
    on conflict (thing, act, given, stand, who, reach) do update set yes = excluded.yes, until = excluded.until, weight = excluded.weight;
  insert into deed (who, did, thing, place, why) values (me(), case when yes_ then 'allowed' else 'refused' end, who_, thing_, act_ || ' ' || given_);
end $$;
create function no_rule_with(thing_ bigint, act_ text, given_ text, stand_ text default 'anyone', who_ bigint default 1, reach_ text default 'both') returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('rule', thing_);
  perform mine_to_say(thing_, stand_, who_);
  delete from may_with where thing = thing_ and act = act_ and given = given_ and stand = stand_ and who = who_ and reach = reach_;
end $$;
insert into act (name, fn, gives, about) values
  ('allow_with', 'allow_with'::regproc::oid::regprocedure, false, 'say what an act may not be done with in a place'),
  ('no_rule_with', 'no_rule_with'::regproc::oid::regprocedure, false, 'take back what an act may not be done with');

-- What an act is done to, and where.
create function done_to(fn oid, args jsonb) returns bigint[] language sql stable set search_path = public, pg_temp as $$
  select coalesce(array_agg((args ->> rtrim(x.name, '_'))::bigint), '{}') from pg_proc f, unnest(f.proargnames[1:f.pronargs], f.proargtypes::oid[]) with ordinality x(name, type, n)
    where f.oid = fn and x.type = 'int8'::regtype and args ->> rtrim(x.name, '_') is not null
      and (x.name in ('place_', 'to_') or x.n = (select min(y.n) from unnest(f.proargtypes::oid[]) with ordinality y(type, n) where y.type = 'int8'::regtype))
$$;
create or replace function public.perform_as(person_ bigint, act_ text, args_ jsonb DEFAULT '{}'::jsonb, request_ uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
 SET enable_seqscan TO 'off'
AS $function$
declare p record; c record; sql text; out_ jsonb; with_ jsonb; d done;
begin
  if request_ is not null then
    -- A copy of it that is being done at this moment is waited for, so that this one finds its answer.
    perform pg_advisory_xact_lock(uuid_hash_extended(request_, 20260117));
    select * into d from done where request = request_;
    if found then
      if d.person is distinct from person_ then perform refuse('AN409', 'that request was someone else''s'); end if;
      return d.answer;
    end if;
  end if;
  select a.fn, f.prorettype ret, f.proowner as role, r.rolsuper ours into p
    from act a join pg_proc f on f.oid = a.fn join pg_roles r on r.oid = f.proowner where a.name = act_;
  if not found then perform refuse('AN404', 'nobody knows how to do that'); end if;
  perform act_as(person_, case when not p.ours then coalesce((select array_agg(uses) from act_uses where act = act_), '{}') end);
  c := call_of(p.fn, act_, args_);
  if exists (select 1 from may_with where act = act_) and c.source <> '' then
    -- As they are once they're of the right types, so that nothing gets by as text; and a thing's key as it came.
    execute 'select to_jsonb(r) from ' || c.source into with_ using c.args;
    with_ := with_ || coalesce((select jsonb_object_agg(a.key, lower(a.value::text)::jsonb) from jsonb_each(args_) a where a.value::text ~ '^\[?"[0-9a-f]{8}-'), '{}');
    if exists (select 1 from unnest(done_to(p.fn, c.args)) t where ruled_out(person_, act_, with_, t)) then perform refuse('AN403', format('you may not %s this here', act_)); end if;
  end if;
  sql := format(case when p.ret = 'void'::regtype then 'select null::jsonb from (select %s(%s)%s) x' else 'select to_jsonb(%s(%s))%s' end,
    p.fn::oid::regproc, c.names, coalesce(' from ' || nullif(c.source, ''), ''));
  if p.ours then
    execute sql into out_ using c.args;
  else
    if (select m.no_room from maker_role m where m.role = p.role) then perform refuse('AN403', 'whoever made this has used up their room'); end if;
    update acting set given = c.given where pid = pg_backend_pid();
    out_ := run_as_maker(p.role, sql, c.args);
  end if;
  if request_ is not null then insert into done (request, person, answer) values (request_, person_, out_); end if;
  return out_;
end $function$

;

-- 2. A part is known by its key, so that people can change a page that has no rows here, since its site draws it.
alter table part add column key text;
comment on column part.key is 'what tells it from the others of its layout; null: its number does';
create unique index part_key on part (place, layout, coalesce(person, 0), key) where key is not null;
create function key_of(p part) returns text language sql immutable set search_path = public, pg_temp as $$ select coalesce(p.key, p.id::text) $$;

alter table part_mine rename to part_mine_before;
create table part_mine (
  person bigint not null references thing on delete cascade,
  place bigint not null references thing on delete cascade,
  layout text not null default '',
  key text not null,
  hidden boolean,
  -- The part it's in, by its key, and the one it comes after there; '' for the outermost, and for the first.
  inside text,
  after text,
  rank text collate "C",
  options jsonb,
  primary key (person, place, layout, key)
);
create index part_mine_place on part_mine (place, layout, key);
insert into part_mine (person, place, layout, key, hidden, inside, rank, options)
  select m.person, p.place, p.layout, key_of(p), m.hidden, (select key_of(w) from part w where w.id = m.within), m.rank, m.options from part_mine_before m join part p on p.id = m.part;
drop table part_mine_before;
-- What's known by its number means nothing without it. One with a key can come back.
create function part_goes() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from part_mine where place = old.place and layout = old.layout and key = old.id::text;
  return null;
end $$;
create trigger part_goes after delete on part for each row when (old.key is null) execute function part_goes();

drop function my_part(bigint, boolean, bigint, text, jsonb);
create function my_part(part_ bigint default null, hidden_ boolean default null, within_ bigint default null, rank_ text default null, options_ jsonb default null,
  place_ bigint default null, key_ text default null, layout_ text default '', inside_ text default null, after_ text default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare p part; me bigint := consent('see');
begin
  if part_ is not null then
    select * into p from part where id = part_ and person is null;
    if not found then perform refuse('AN404', 'there is nothing here'); end if;
    place_ := p.place; layout_ := p.layout; key_ := key_of(p);
  end if;
  if place_ is null or key_ is null then perform refuse('AN400', 'say which part, or the place and the part''s key'); end if;
  perform my_layout(place_, true);
  if within_ is not null then
    perform good_within(part_, within_, place_, layout_, me);
    select key_of(w) into inside_ from part w where w.id = within_;
  end if;
  delete from part_mine where person = me and place = place_ and layout = layout_ and key = key_;
  if num_nonnulls(hidden_, inside_, after_, rank_, options_) > 0 then
    insert into part_mine (person, place, layout, key, hidden, inside, after, rank, options) values (me, place_, layout_, key_, hidden_, inside_, after_, rank_, options_);
  end if;
end $$;

drop function add_part(bigint, text, bigint, text, jsonb, text, boolean);
create function add_part(place_ bigint, module_ text, within_ bigint default null, rank_ text default '', options_ jsonb default '{}', layout_ text default '', mine_ boolean default false, key_ text default null)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare person_ bigint := my_layout(place_, mine_); id_ bigint;
begin
  perform good_within(null, within_, place_, layout_, person_);
  insert into part (place, within, rank, module, options, layout, person, key) values (place_, within_, rank_, module_, options_, layout_, person_, key_) returning id into id_;
  return id_;
exception when unique_violation then perform refuse('AN409', 'there is a part with that key already');
end $$;
update act set fn = name::regproc::oid::regprocedure where name in ('my_part', 'add_part');
create or replace function reset_layout(place_ bigint, layout_ text default '') returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('see');
begin
  delete from part where place = place_ and layout = layout_ and person = me;
  delete from part_mine where person = me and place = place_ and layout = layout_;
end $$;
create or replace function public.lay(parts_ jsonb, place_ bigint, layout_ text, person_ bigint, within_ bigint)
 RETURNS bigint[]
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare e record; id_ bigint; all_ bigint[] := '{}';
begin
  if jsonb_typeof(parts_) <> 'array' then perform refuse('AN400', 'parts are a list'); end if;
  for e in select x.v, lpad(x.n::text, 9, '0') as rank from jsonb_array_elements(parts_) with ordinality x(v, n) loop
    if e.v ->> 'module' is null then perform refuse('AN400', 'a part needs a module'); end if;
    update part set module = e.v ->> 'module', options = coalesce(e.v -> 'options', '{}'), within = within_, rank = e.rank, key = coalesce(e.v ->> 'key', key)
      where (id = (e.v ->> 'id')::bigint or (e.v ->> 'id' is null and key = e.v ->> 'key')) and place = place_ and layout = layout_ and person is not distinct from person_ and id <> coalesce(within_, 0) returning id into id_;
    if not found then
      insert into part (place, within, rank, module, options, layout, person, key) values (place_, within_, e.rank, e.v ->> 'module', coalesce(e.v -> 'options', '{}'), layout_, person_, e.v ->> 'key') returning id into id_;
    end if;
    all_ := all_ || id_ || lay(coalesce(nullif(e.v -> 'parts', 'null'), '[]'), place_, layout_, person_, id_);
  end loop;
  return all_;
end $function$

;

grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;
