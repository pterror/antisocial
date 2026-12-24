-- What a maker's code can reach, and how much of the machine it can use.
--
-- * It only ever runs as its maker: its functions, their parameters' defaults, its triggers.
-- * Once registered, a table belongs to `keeper` and not to its maker, who could otherwise switch off what
--   guards it. Changing one goes through `add_column` and the others below.
-- * In someone's name it sees and changes only what it was given: the things in the act's arguments, what is
--   inside them, what it made, and what anyone may see.
-- * What it may use is rows in `bound`. `mind_makers`, which the server runs every so often, holds it to them.
--
-- What this can't do: an act run on a private thing is code that sees that thing, and Postgres has ways for code
-- to leave word (NOTIFY is one) that can't be taken from it.

do $$ begin create role keeper nologin; exception when duplicate_object or unique_violation then null; end $$;

-- Ways to hold up everyone, or to store what no table shows.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'pg_catalog'::regnamespace
      and (p.proname ~ '^pg_(try_)?advisory' or p.proname ~ '^lo_' or p.proname in ('lowrite', 'loread', 'pg_notify')) loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to world_server', f);
  end loop;
  execute format('revoke temporary on database %I from public', current_database());
  execute format('grant temporary on database %I to world_server', current_database());
end $$;

-- Tables a maker has registered.
create table registered (
  tbl regclass primary key,
  maker bigint not null
);
-- What someone made goes on being used when they're gone, and is held to the same limits.
alter table maker_role drop constraint maker_role_person_fkey;
create index registered_maker on registered (maker);
-- They have used up their room: they can read, delete and drop, and nothing more is written until there's room.
alter table maker_role add column no_room boolean not null default false;

-- How much someone may use. A row about the world is for whoever has none of their own; without either there's no limit.
create table bound (
  what text not null,
  person bigint not null default 1 references thing on delete cascade,
  n numeric not null check (n >= 0),
  primary key (what, person),
  check (what in ('seconds', 'seconds to stop', 'seconds waiting', 'bytes', 'bytes for sorting', 'tables', 'connections', 'rules', 'runs an hour', 'steps'))
);
create index bound_person on bound (person);
comment on table bound is '
seconds            how long an act of theirs, or a transaction on their own connection, may take
seconds to stop    when an act that ignores being canceled loses its connection
seconds waiting    how long their own connection waits for a lock, unless they say otherwise
bytes              the size of their tables with their indexes
bytes for sorting  temporary files of one of their connections
tables             how many
connections        how many at once
rules              how many "when this happens, do that" someone has (0014)
runs an hour       how often all of someone''s together do something
steps              how many of them can set each other off in a row';
insert into bound (what, n) values ('seconds', 10), ('seconds to stop', 20), ('seconds waiting', 2),
  ('bytes', 10e9), ('bytes for sorting', 1e9), ('tables', 1000), ('connections', 5), ('rules', 1000), ('runs an hour', 10000), ('steps', 10);

create function limit_of(person_ bigint, what_ text) returns numeric language sql stable set search_path = public, pg_temp as $$
  select n from bound where what = what_ and person in (person_, 1) order by person = 1 limit 1
$$;
-- The limits that Postgres itself holds a role to.
create function apply_limits(person_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare role_ text; n numeric;
begin
  select m.role::regrole::text into role_ from maker_role m where m.person = person_;
  if role_ is null then return; end if;
  n := limit_of(person_, 'connections');
  execute format('alter role %s connection limit %s', role_, case when n < 1e9 then n::int else -1 end);
  n := limit_of(person_, 'bytes for sorting');
  execute format('alter role %s set temp_file_limit = %L', role_, case when n < 1e15 then ceil(n / 1024)::bigint else -1 end);
  n := limit_of(person_, 'seconds');
  execute format('alter role %s set statement_timeout = %L', role_, case when n < 2e6 then ceil(n * 1000)::int else 0 end);
  n := limit_of(person_, 'seconds waiting');
  execute format('alter role %s set lock_timeout = %L', role_, case when n < 2e6 then ceil(n * 1000)::int else 0 end);
end $$;
create function limits_changed() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare row_ bound := case when tg_op = 'DELETE' then old else new end;
begin
  perform apply_limits(m.person) from maker_role m where row_.person in (1, m.person);
  return null;
end $$;
create trigger limits_changed after insert or update or delete on bound for each row execute function limits_changed();

-- Runs a maker's code as that maker, whatever it is: called from here, the defaults of its parameters would run
-- as whoever calls. One for each maker, made by `add_maker`.
create function runner(person_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare role_ name; fn text;
begin
  select m.role::regrole::text into role_ from maker_role m where m.person = person_;
  fn := format('kept.%I', 'as ' || role_);
  execute format('create function %s(sql text, args jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as
    $b$ declare out_ jsonb; begin execute sql into out_ using args; return out_; end $b$', fn);
  execute format('alter function %s(text, jsonb) owner to %I', fn, role_);
end $$;
-- What SQL has left in this session: statements it prepared, and cursors that outlive a transaction.
create function left_in_session() returns text[] language sql volatile set search_path = public, pg_temp as $$
  select array(select 'p' || name || E'\t' || prepare_time from pg_prepared_statements where from_sql
    union all select 'c' || name || E'\t' || creation_time from pg_cursors where is_holdable)
$$;
-- The same, by whom: makes sure of the runner, and takes back what the code did to the session. SQL that it
-- prepared would outlive even a rollback, and run as whoever used the name next.
create function run_as_maker(role_ oid, sql text, args jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare fn oid := to_regprocedure(format('kept.%I(text, jsonb)', 'as ' || role_::regrole::text)); out_ jsonb; bad boolean; before text[] := left_in_session();
  since int := extract(epoch from clock_timestamp());
begin
  if fn is null or not (select p.prosecdef and p.proowner = role_ from pg_proc p where p.oid = fn) then
    perform refuse('AN403', 'this can''t be run');
  end if;
  -- Seen by `mind_makers`: whose code this is, and since when.
  perform pg_advisory_lock_shared(20260104, role_::bigint::bit(32)::int), pg_advisory_lock_shared(20260105, since);
  begin
    execute format('select %s($1, $2)', fn::regproc) into out_ using sql, args;
  exception when query_canceled or assert_failure or others then
    perform pg_advisory_unlock_shared(20260104, role_::bigint::bit(32)::int), pg_advisory_unlock_shared(20260105, since);
    perform tidy_session(before);
    raise;
  end;
  -- First, since it may have changed where names are looked up. Settings go back to those of the connection, also
  -- ones made with `set local`.
  execute 'reset all';
  perform pg_catalog.set_config('search_path', 'public, pg_temp', true);
  perform pg_advisory_unlock_shared(20260104, role_::bigint::bit(32)::int), pg_advisory_unlock_shared(20260105, since);
  bad := public.tidy_session(before);
  if bad then perform refuse('AN403', 'this tried to leave something in the session'); end if;
  return out_;
end $$;
create function tidy_session(before text[]) returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare s text; found_ boolean := false;
begin
  foreach s in array left_in_session() loop
    continue when s = any (before);
    execute format(case when s like 'p%' then 'deallocate %I' else 'close %I' end, split_part(substr(s, 2), E'\t', 1));
    found_ := true;
  end loop;
  return found_;
end $$;

-- Whether a maker's tables can still get in the way of removing something of someone else's: by refusing, by code
-- that runs at the removal, or by a rule. Followed from the registered tables through whatever points at them.
create function must_be_sound(role_ oid) returns void language plpgsql stable set search_path = public, pg_temp as $$
declare bad text;
begin
  with recursive reached(tbl) as (
    select g.tbl::oid from registered g join maker_role m on m.person = g.maker where m.role = role_
    union
    select c.conrelid from reached r join pg_constraint c on c.contype = 'f' and c.confrelid = r.tbl)
  select coalesce(
    (select format('%s points at a registered table and needs `on delete cascade`', c.conrelid::regclass) from reached r
      join pg_constraint c on c.contype = 'f' and c.confrelid = r.tbl where c.confdeltype <> 'c' limit 1),
    (select format('%s has code that runs when a row is deleted', r.tbl::regclass) from reached r
      join pg_trigger t on t.tgrelid = r.tbl and not t.tgisinternal and t.tgtype & 8 <> 0
      join pg_proc p on p.oid = t.tgfoid and p.proowner = role_ limit 1),
    (select format('%s has a rule', r.tbl::regclass) from reached r join pg_rewrite w on w.ev_class = r.tbl limit 1)) into bad;
  if bad is not null then perform refuse('AN403', bad); end if;
end $$;

-- Takes over a maker's table as they register it.
create function adopt(tbl_ regclass) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare m maker_role; c pg_class; r record;
begin
  select * into c from pg_class where oid = tbl_;
  select * into m from maker_role where role = c.relowner;
  if not found then return; end if;
  if c.relkind <> 'r' or exists (select 1 from pg_inherits where tbl_ in (inhrelid, inhparent)) then
    perform refuse('AN403', format('%s has to be a plain table', tbl_));
  end if;
  if exists (select 1 from pg_attribute a join pg_type t on t.oid = a.atttypid where a.attrelid = tbl_ and a.attnum > 0
      and not a.attisdropped and t.typnamespace <> 'pg_catalog'::regnamespace) then
    perform refuse('AN403', format('%s may only have columns of Postgres'' own types', tbl_));
  end if;
  -- Postgres itself runs these on every row there is, now and then.
  if exists (select 1 from pg_depend d where d.refclassid in ('pg_proc'::regclass, 'pg_operator'::regclass)
      and (d.classid = 'pg_class'::regclass and d.objid in (select i.indexrelid from pg_index i where i.indrelid = tbl_)
        or d.classid = 'pg_statistic_ext'::regclass and d.objid in (select x.oid from pg_statistic_ext x where x.stxrelid = tbl_))) then
    perform refuse('AN403', format('an index of %s uses a function of yours', tbl_));
  end if;
  for r in select polname from pg_policy where polrelid = tbl_ loop execute format('drop policy %I on %s', r.polname, tbl_); end loop;
  execute format('alter table %s enable row level security, force row level security', tbl_);
  execute format('alter table %s owner to keeper', tbl_);
  for r in select distinct case when a.grantee = 0 then 'public' else a.grantee::regrole::text end as who
      from pg_class k, aclexplode(k.relacl) a where k.oid = tbl_ and a.grantee <> 'keeper'::regrole loop
    execute format('revoke all on %s from %s', tbl_, r.who);
  end loop;
  for r in select distinct a.grantee::regrole::text as who from pg_attribute t, aclexplode(t.attacl) a where t.attrelid = tbl_ and a.grantee <> 0 loop
    execute format('revoke all on %s from %s', tbl_, r.who);
  end loop;
  execute format('grant select, insert, update, delete, references, maintain on %s to %I', tbl_, m.role::regrole::text);
  execute format('grant select on %s to world_server', tbl_);
  for r in select d.objid::regclass as seq from pg_depend d join pg_class s on s.oid = d.objid and s.relkind = 'S'
      where d.classid = 'pg_class'::regclass and d.refobjid = tbl_ and d.deptype in ('a', 'i') loop
    execute format('grant usage on sequence %s to %I', r.seq, m.role::regrole::text);
  end loop;
  insert into registered values (tbl_, m.person);
  perform must_be_sound(m.role);
end $$;

-- As in 0004, and a maker's table is taken over the first time it's registered for anything.
create or replace function must_own(tbl regclass) returns void language plpgsql volatile set search_path = public, pg_temp as $$
begin
  if exists (select 1 from registered g join maker_role m on m.person = g.maker where g.tbl = must_own.tbl and m.role::regrole::text = quote_ident(session_user)) then return; end if;
  if not (select pg_has_role(session_user, c.relowner, 'USAGE') and c.relkind in ('r', 'p') from pg_class c where c.oid = tbl) then
    perform refuse('AN403', format('%s is not a table of yours', tbl));
  end if;
  perform adopt(tbl);
end $$;

-- What a maker's code may touch.

alter table acting add column given bigint[] not null default '{}';

-- Everywhere a thing is, itself first and then nearest first.
create function above(thing_ bigint) returns bigint[] language plpgsql stable parallel safe as $$
declare all_ bigint[] := array[thing_]; next bigint[] := all_;
begin
  loop
    select array_agg(distinct p.place) into next from public.placed p where p.thing = any (next) and p.shares and p.place <> all (all_);
    if next is null then return all_; end if;
    all_ := all_ || next;
  end loop;
end $$;

-- Whether the person acting may, asked by a maker's code or about what it reads. While it acts for someone, that is
-- about what it was given, and what anyone may.
create or replace function may_i(act_ text, thing_ bigint) returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a acting;
begin
  select * into a from acting where pid = pg_backend_pid() and started = now();
  if not can(a.person, act_, thing_) then return false; end if;
  return a.only_ is null or thing_ = any (a.given) or can(null, act_, thing_) or a.given && above(thing_);
end $$;
-- On their own connection a maker is nobody, and has the rows about things they made.
create function made_by_maker(thing_ bigint) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from maker_role m join thing t on t.author = m.person where m.role::regrole::text = quote_ident(session_user) and t.id = thing_)
$$;
create function may_read(thing_ bigint) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select may_i('see', thing_) or made_by_maker(thing_)
$$;
-- Rows are written by acts. What a maker's code only reads for someone (`read_as`) can't write.
create function may_write(thing_ bigint) returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a acting;
begin
  select * into a from acting where pid = pg_backend_pid() and started = now();
  return case when a.person is null then made_by_maker(thing_) when a.only_ is null then false else may_i('see', thing_) end;
end $$;
grant execute on function may_read(bigint), may_write(bigint) to maker, world_server;

create or replace function guarded(tbl regclass, col name) returns void language plpgsql set search_path = public, pg_temp as $$
begin
  execute format('alter table %s enable row level security, force row level security', tbl);
  execute format('create policy see on %s for select using (public.may_read(%I))', tbl, col);
  execute format('create policy put on %s for insert with check (public.may_write(%I))', tbl, col);
  execute format('create policy change on %s for update using (public.may_write(%2$I)) with check (public.may_write(%2$I))', tbl, col);
  execute format('create policy remove on %s for delete using (public.may_write(%I))', tbl, col);
  execute format('grant select on %s to maker, world_server', tbl);
end $$;

create or replace function new_thing(key_ uuid default uuidv7(), dated_ timestamptz default null) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint; me bigint := consent('add');
begin
  insert into thing (key, author, dated) values (key_, me, dated_) on conflict (key) do nothing returning id into id_;
  if id_ is null then perform refuse('AN409', 'this was already made'); end if;
  update acting set given = given || id_ where pid = pg_backend_pid() and only_ is not null;
  return id_;
end $$;

create or replace function act_as(person_ bigint, only__ text[] default null) returns void language sql volatile
set search_path = public, pg_temp as $$
  insert into acting values (pg_backend_pid(), now(), person_, only__)
  on conflict (pid) do update set started = excluded.started, person = excluded.person, only_ = excluded.only_, given = '{}'
$$;

-- How a function is called with arguments by name: `names` for between its parentheses, `source` for after `from`,
-- and the things it's given. A thing can be given by its key.
create function call_of(fn oid, called text, inout args jsonb, out names text, out source text, out given bigint[])
language plpgsql stable set search_path = public, pg_temp as $$
declare k record; id_ bigint; cols text := ''; f pg_proc;
begin
  select * into f from pg_proc where oid = fn;
  names := ''; given := '{}';
  for k in select a.key, a.value, n.name, n.type from jsonb_each(args) a
      left join lateral (select x.name, x.type from unnest(f.proargnames[1:f.pronargs], f.proargtypes::oid[]) x(name, type) where rtrim(x.name, '_') = a.key) n on true loop
    if k.name is null then perform refuse('AN400', format('%s has no "%s"', called, k.key)); end if;
    if k.type = 'int8'::regtype and jsonb_typeof(k.value) = 'string' and k.value #>> '{}' ~ '^[0-9a-f]{8}-' then
      select id into id_ from thing where key = (k.value #>> '{}')::uuid;
      if id_ is null then perform refuse('AN404', 'there is nothing here'); end if;
      args := jsonb_set(args, array[k.key], to_jsonb(id_));
      given := given || id_;
    elsif k.type = 'int8'::regtype and jsonb_typeof(k.value) = 'number' then
      given := given || (k.value #>> '{}')::numeric::bigint;
    elsif k.type = 'int8[]'::regtype and jsonb_typeof(k.value) = 'array' then
      if k.value @? '$[*] ? (@ like_regex "^[0-9a-f]{8}-")' then
        args := jsonb_set(args, array[k.key], (select jsonb_agg(coalesce(to_jsonb(t.id), e.v) order by e.n)
          from jsonb_array_elements(k.value) with ordinality e(v, n) left join thing t on t.key::text = e.v #>> '{}'));
      end if;
      given := given || array(select (e #>> '{}')::numeric::bigint from jsonb_array_elements(args -> k.key) e where jsonb_typeof(e) = 'number');
    end if;
    names := names || format(', %I => r.%I', k.name, k.key);
    cols := cols || format(', %I %s', k.key, format_type(k.type, null));
  end loop;
  names := substr(names, 3);
  source := case when names = '' then '' else format('jsonb_to_record($1) as r(%s)', substr(cols, 3)) end;
end $$;

create or replace function perform_as(person_ bigint, act_ text, args_ jsonb default '{}', request_ uuid default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare p record; c record; sql text; out_ jsonb; d done;
begin
  if request_ is not null then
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
end $$;

-- What a maker's code can be asked, as `act` is for what it can do.
create table reading (
  name text collate "C" primary key,
  fn regprocedure not null,
  about text
);
create function add_read(name_ text, fn_ regproc, about_ text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform must_own_fn(fn_);
  insert into reading values (name_, fn_::oid::regprocedure, about_);
end $$;
grant execute on function add_read(text, regproc, text) to maker;
-- Asks it for someone, and gives its rows. It sees all they may, so it can't write: the transaction only reads from
-- here on. Roll it back when done, since a notification is sent by a commit even then.
create function read_as(person_ bigint, name_ text, args_ jsonb default '{}', up_to int default null) returns setof jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare p record; c record; sql text; out_ jsonb;
begin
  select q.fn, f.proowner as role, r.rolsuper ours into p from reading q join pg_proc f on f.oid = q.fn join pg_roles r on r.oid = f.proowner where q.name = name_;
  if not found then perform refuse('AN404', 'nobody knows how to answer that'); end if;
  if not current_setting('transaction_read_only')::boolean then
    perform act_as(person_);
  elsif me() is distinct from person_ then perform refuse('AN400', 'one transaction reads for one person'); end if;
  c := call_of(p.fn, name_, args_);
  sql := format('select jsonb_agg(to_jsonb(x)) from (select x from %s%s(%s) x limit %s) y(x)',
    coalesce(nullif(c.source, '') || ', ', ''), p.fn::oid::regproc, c.names, coalesce(up_to::text, 'all'));
  if p.ours then
    execute sql into out_ using c.args;
  else
    perform set_config('transaction_read_only', 'on', true);
    out_ := run_as_maker(p.role, sql, c.args);
  end if;
  return query select e from jsonb_array_elements(out_) e;
end $$;

-- As in 0004, and a ranking that fails holds up nobody else's.
create or replace function rank_again(up_to int default null) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; n int := 0; s float8;
begin
  for r in
    with due as (delete from rank_due where id in (select id from rank_due order by id limit up_to for update skip locked) returning thing)
    select distinct p.thing, p.place, b.ranking, k.fn, f.proowner as role, o.rolsuper as ours, coalesce(counts_of(p.thing), '{}') as counts, t.made_at from due d
      join thing t on t.id = d.thing join placed p on p.thing = d.thing join ranks_by b on b.place = p.place join ranking k on k.name = b.ranking
      join pg_proc f on f.oid = k.fn join pg_roles o on o.oid = f.proowner
    where not exists (select 1 from stopped s where s.what = 'ranking' and s.id = (hashtext(b.ranking) & 2147483647))
    order by 1, 2, 3
  loop
    if r.ours then
      execute format('select %s($1, $2)', r.fn::oid::regproc) into s using r.counts, r.made_at;
    else
      perform pg_advisory_lock_shared(20260107, hashtext(r.ranking) & 2147483647);
      begin
        s := (run_as_maker(r.role, format('select to_jsonb(%s($1 -> ''counts'', ($1 ->> ''made'')::timestamptz)::float8)', r.fn::oid::regproc),
          jsonb_build_object('counts', r.counts, 'made', r.made_at)) #>> '{}')::float8;
      exception when query_canceled or assert_failure or others then s := null; end;
      perform pg_advisory_unlock_shared(20260107, hashtext(r.ranking) & 2147483647);
    end if;
    continue when s is null;
    insert into ranked values (r.thing, r.place, r.ranking, s)
      on conflict (thing, place, ranking) do update set score = excluded.score where ranked.score <> excluded.score;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Changing a registered table, for whoever made it. What's there already is others' and stays as it is.

create function add_column(tbl regclass, col name, type_ text, default_ text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare t text;
begin
  perform must_own(tbl);
  select format_type(y.oid, to_regtypemod(type_)) into t from pg_type y where y.oid = to_regtype(type_) and y.typnamespace = 'pg_catalog'::regnamespace and y.typtype = 'b';
  if t is null then perform refuse('AN400', format('%s is not one of Postgres'' own types', type_)); end if;
  execute format('alter table %s add column %I %s', tbl, col, t) || coalesce(format(' default %L', default_), '');
end $$;
-- Gone if nothing is in it, and otherwise only no longer needed: what people put there is theirs. Says which.
create function drop_column(tbl regclass, col name) returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare n int; has boolean;
begin
  perform must_own(tbl);
  select attnum into n from pg_attribute where attrelid = tbl and attname = col and attnum > 0 and not attisdropped;
  if n is null then perform refuse('AN404', format('%s has no %s', tbl, col)); end if;
  if exists (select 1 from pg_constraint c where (c.conrelid = tbl and c.contype in ('p', 'f') and n = any (c.conkey)) or (c.confrelid = tbl and n = any (c.confkey)))
    or exists (select 1 from kind k where k.tbl = drop_column.tbl and k.words like '%x.' || quote_ident(col) || '::text%')
    or exists (select 1 from standing s where s.tbl = drop_column.tbl and col in (s.who_col, s.person_col, s.until_col))
    or exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid and p.pronamespace = 'kept'::regnamespace
      where t.tgrelid = tbl and strpos(p.prosrc, 'x.' || quote_ident(col)) > 0) then
    perform refuse('AN409', format('%s is used', col));
  end if;
  execute format('alter table %s alter %I drop not null', tbl, col);
  execute format('select exists (select 1 from %s where %I is not null)', tbl, col) into has;
  if not has then execute format('alter table %s drop column %I', tbl, col); end if;
  return not has;
end $$;
create function add_index(tbl regclass, cols name[], unique_ boolean default false) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform must_own(tbl);
  execute format('create %s index on %s (%s)', case when unique_ then 'unique' end, tbl, (select string_agg(quote_ident(c), ', ') from unnest(cols) c));
exception when unique_violation then
  -- Postgres would say which.
  perform refuse('AN409', 'some rows are the same');
end $$;
-- For rows written from now on. The ones there are aren't shown to it.
create function add_check(tbl regclass, name_ name, fn regproc, cols name[]) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform must_own(tbl);
  perform must_own_fn(fn);
  execute format('alter table %s add constraint %I check (%s(%s)) not valid', tbl, name_, fn, (select string_agg(quote_ident(c), ', ') from unnest(cols) c));
end $$;
create function drop_table(tbl regclass) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare m maker_role; others boolean := false; k record; f text;
begin
  select r.* into m from maker_role r where r.role::regrole::text = quote_ident(session_user);
  if m.person is null or (select relnamespace from pg_class where oid = tbl) is distinct from (select oid from pg_namespace where nspname = m.schema) then
    perform refuse('AN403', format('%s is not a table of yours', tbl));
  end if;
  for k in select a.attname as col from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.conrelid = tbl and c.contype = 'f' and c.confrelid = 'public.thing'::regclass loop
    execute format('select exists (select 1 from %s x left join public.thing t on t.id = x.%I where t.author is distinct from $1)', tbl, k.col) into others using m.person;
    if others then perform refuse('AN409', format('%s has rows about things of others', tbl)); end if;
  end loop;
  for f in select distinct p.oid::regprocedure::text from pg_trigger t join pg_proc p on p.oid = t.tgfoid and p.pronamespace = 'kept'::regnamespace where t.tgrelid = tbl loop
    execute format('drop function %s cascade', f);
  end loop;
  delete from tally y using mark a where a.tbl = drop_table.tbl and y.what = a.what;
  delete from kind x where x.tbl = drop_table.tbl;
  delete from mark x where x.tbl = drop_table.tbl;
  delete from standing x where x.tbl = drop_table.tbl;
  delete from registered x where x.tbl = drop_table.tbl;
  perform marks_again();
  perform stands_again();
  execute format('drop table %s', tbl);
end $$;
grant execute on function add_column(regclass, name, text, text), drop_column(regclass, name), add_index(regclass, name[], boolean),
  add_check(regclass, name, regproc, name[]), drop_table(regclass) to maker;

-- A maker's function always runs as its maker. Among their own it makes no difference; everywhere else it's
-- what keeps it theirs, so it's made so and not only asked for.
create function makers_ddl() returns event_trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; role_ oid; n numeric;
begin
  for r in select p.oid::regprocedure as fn, p.prokind from pg_event_trigger_ddl_commands() c join pg_proc p on c.classid = 'pg_proc'::regclass and p.oid = c.objid
      join maker_role m on m.role = p.proowner where not p.prosecdef and p.prokind in ('f', 'p') loop
    execute format('alter routine %s security definer', r.fn);
  end loop;
  for role_ in select distinct m.role from pg_event_trigger_ddl_commands() c join pg_class k on c.classid = 'pg_class'::regclass and k.oid = c.objid
        join maker_role m on m.role = k.relowner
      union select m.role from pg_event_trigger_ddl_commands() c join pg_trigger t on c.classid = 'pg_trigger'::regclass and t.oid = c.objid
        join pg_class k on k.oid = t.tgrelid join maker_role m on m.role = k.relowner
      union select m.role from pg_event_trigger_ddl_commands() c join pg_rewrite w on c.classid = 'pg_rewrite'::regclass and w.oid = c.objid
        join pg_class k on k.oid = w.ev_class join maker_role m on m.role = k.relowner loop
    perform must_be_sound(role_);
    n := (select limit_of(m.person, 'tables') from maker_role m where m.role = role_);
    if n < (select count(*) from pg_class k join maker_role m on m.role = role_ join pg_namespace s on s.nspname = m.schema and s.oid = k.relnamespace where k.relkind in ('r', 'm', 'v', 'S')) then
      perform refuse('AN403', format('that would be more than %s tables', n));
    end if;
  end loop;
end $$;
create event trigger makers_ddl on ddl_command_end
  when tag in ('CREATE FUNCTION', 'ALTER FUNCTION', 'CREATE PROCEDURE', 'ALTER PROCEDURE', 'ALTER ROUTINE', 'CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO',
    'ALTER TABLE', 'CREATE TRIGGER', 'CREATE RULE', 'CREATE VIEW', 'CREATE MATERIALIZED VIEW', 'CREATE SEQUENCE')
  execute function makers_ddl();

-- A maker's schema belongs to `keeper` too: its owner can drop any table in it.
create or replace function add_maker(person_ bigint, schema_ name) returns name
language plpgsql security definer set search_path = public, pg_temp as $$
declare role_ name := format('maker_%s_%s', (select oid from pg_database where datname = current_database()), person_);
begin
  if schema_ !~ '^[a-z][a-z0-9_]*$' or schema_ ~ '^pg_' then perform refuse('AN403', 'not a name for a schema'); end if;
  execute format('create role %I login in role maker', role_);
  execute format('grant connect on database %I to %I', current_database(), role_);
  execute format('create schema %I authorization keeper', schema_);
  execute format('grant usage, create on schema %I to %I', schema_, role_);
  execute format('grant usage on schema %I to world_server', schema_);
  insert into maker_role (person, role, schema) values (person_, role_::regrole::oid, schema_);
  perform runner(person_);
  perform apply_limits(person_);
  return role_;
end $$;

-- Work of the server's that a maker's code had to be stopped in, by its advisory lock: a row of `later`, or a ranking.
create table stopped (
  what text not null,
  id bigint not null,
  at timestamptz not null default now(),
  primary key (what, id)
);
-- Stops makers' code that has run for too long, and returns how many. The server runs it every so often, on a
-- connection of its own; how often is how far past a limit somebody can get. It waits for no lock a maker can hold.
create function mind_makers() returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare m record; r record; n int := 0;
begin
  for m in select k.role, limit_of(k.person, 'seconds') as soft, limit_of(k.person, 'seconds to stop') as hard from maker_role k loop
    for r in select a.pid, extract(epoch from clock_timestamp() - a.xact_start) as age, true as own from pg_stat_activity a
          where a.xact_start is not null and a.pid <> pg_backend_pid() and a.usesysid = m.role
        union all select l.pid, extract(epoch from clock_timestamp()) - max(s.objid::bigint), false from pg_locks l
          join pg_locks s on s.pid = l.pid and s.locktype = 'advisory' and s.classid = 20260105
          where l.locktype = 'advisory' and l.classid = 20260104 and l.objid = m.role and l.database = (select oid from pg_database where datname = current_database())
          group by l.pid loop
      if (r.own and r.age > m.soft) or r.age > m.hard then
        -- What was running goes back to where it was and would be run again, and again be stopped here.
        insert into stopped select case s.classid when 20260106 then 'later' else 'ranking' end, s.objid from pg_locks s
          where s.pid = r.pid and s.locktype = 'advisory' and s.classid in (20260106, 20260107) on conflict do nothing;
        perform pg_terminate_backend(r.pid);
        n := n + 1;
      elsif r.age > m.soft then perform pg_cancel_backend(r.pid); n := n + 1; end if;
    end loop;
  end loop;
  return n;
end $$;

-- Measures the makers' tables, stops writing for whoever is out of room and lets them again when there is some.
-- Returns how many changed. The server runs it apart from `mind_makers`: a maker can make this one wait.
create function measure_makers() returns int language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '1s' as $$
declare m record; r record; n int := 0; size numeric;
begin
  for m in select k.*, k.role::regrole::text as name, limit_of(k.person, 'bytes') as bytes from maker_role k loop
   begin
    select coalesce(sum(pg_total_relation_size(c.oid)), 0) into size from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = m.schema and c.relkind in ('r', 'm');
    if m.no_room is distinct from coalesce(size > m.bytes, false) then
      update maker_role set no_room = not no_room where person = m.person;
      execute format(case when m.no_room then 'grant create on schema %I to %s' else 'revoke create on schema %I from %s' end, m.schema, m.name);
      for r in select c.oid::regclass as tbl, c.relkind, g.tbl is not null as registered from pg_class c join pg_namespace s on s.oid = c.relnamespace and s.nspname = m.schema
          left join registered g on g.tbl = c.oid where c.relkind in ('r', 'm') loop
        -- An owner can't be kept from writing, so until there's room they own none of it.
        if r.registered then execute format(case when m.no_room then 'grant insert, update on %s to %s' else 'revoke insert, update on %s from %s' end, r.tbl, m.name);
        elsif m.no_room then execute format('alter table %s owner to %s', r.tbl, m.name);
        else
          execute format('alter table %s owner to keeper', r.tbl);
          execute format('grant select, delete, truncate, maintain on %s to %s', r.tbl, m.name);
        end if;
      end loop;
      n := n + 1;
    end if;
   exception when lock_not_available then null; -- The next time, then.
   end;
  end loop;
  return n;
end $$;

-- Makers there already were.
do $$
declare m maker_role; r record;
begin
  create temp table guarding on commit drop as
    select p.polrelid as tbl, replace(substring(pg_get_expr(p.polqual, p.polrelid) from ', ("[^"]+"|\w+)\)$'), '"', '') as col from pg_policy p where p.polname = 'see';
  for m in select * from maker_role loop
    execute format('alter schema %I owner to keeper', m.schema);
    execute format('grant usage, create on schema %I to %s', m.schema, m.role::regrole);
    for r in select p.oid::regprocedure as fn from pg_proc p where p.proowner = m.role and not p.prosecdef and p.prokind in ('f', 'p') loop
      execute format('alter routine %s security definer', r.fn);
    end loop;
    for r in select t.tbl from (select g.tbl from guarding g union select tbl from kind union select tbl from mark union select tbl from standing
          union select tgrelid from pg_trigger t join pg_proc p on p.oid = t.tgfoid where p.pronamespace = 'kept'::regnamespace) t(tbl)
        join pg_class c on c.oid = t.tbl and c.relowner = m.role loop
      perform adopt(r.tbl);
      perform guarded(r.tbl, g.col) from guarding g where g.tbl = r.tbl;
    end loop;
    perform runner(m.person);
    perform apply_limits(m.person);
  end loop;
end $$;
