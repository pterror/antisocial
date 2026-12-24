-- What is kept because working it out each time would cost what exists and not what's looked at:
-- counts, words, notices, rankings, history. All of it is written by triggers in the transaction
-- that changes the facts, except the order of a ranking, which follows within moments.
--
-- A table takes part by being registered, the ones in this schema like any other:
--   add_kind(table, holds, words...)  its rows say what a thing is
--   add_fact(table, columns...)       its rows say something about things
--   add_standing(name, table, ...)    its rows are a way to stand to something, for rules and groups
--   counts, tells, remembers          count it, tell someone about it, keep what it was

-- How many rows of a fact there are about a thing. A thing has more than one slot only if several
-- people changed the count at the same moment; readers add them up.
create table tally (
  thing bigint not null references thing on delete cascade,
  what text collate "C" not null,
  key text collate "C" not null default '',
  slot int not null,
  n bigint not null,
  -- For facts that add something up; null for the rest.
  total bigint,
  primary key (thing, what, key, slot)
) with (fillfactor = 80);

create table words (
  thing bigint primary key references thing on delete cascade,
  tsv tsvector not null,
  -- The places it's shared in, so that words and places are looked up in one index. Places that only point at it aren't
  -- here: a post can have a million reposts.
  places bigint[] not null default '{}'
);
create index words_tsv on words using gin (tsv, places);
-- How common a word is decides how a search is run, and there are many words.
alter table words alter tsv set statistics 1000;

-- Something that concerns someone. `about` is their thing, or the thing it happened to; `item` is what
-- happened, when that's a thing.
create table notice (
  id bigint generated always as identity primary key,
  person bigint not null references thing on delete cascade,
  why text collate "C" not null,
  actor bigint,
  about bigint not null references thing on delete cascade,
  item bigint,
  at timestamptz not null default now()
);
create index notice_person on notice (person, id desc);
create unique index notice_once on notice (about, why, actor, item, person) nulls not distinct;

-- What someone wants to be told about in a place, and so in everything in it that has no wish of its
-- own. '*' is everything. 'in' is anything new there, which `notices.sql` reads from the place itself.
create table hears (
  person bigint not null references thing on delete cascade,
  place bigint not null references thing on delete cascade,
  why text collate "C" not null,
  yes boolean not null,
  primary key (person, place, why)
);
create index hears_place on hears (place);

-- What a row was before it changed or went.
create table history (
  id bigint generated always as identity primary key,
  thing bigint,
  tbl regclass not null,
  op text not null,
  actor bigint,
  at timestamptz not null default now(),
  was jsonb not null
);
create index history_thing on history (thing, id desc);

-- What someone did, as they'd say it. Written by the acts whose doing matters later.
create table deed (
  id bigint generated always as identity primary key,
  who bigint,
  did text not null,
  thing bigint,
  place bigint,
  why text,
  at timestamptz not null default now()
);
create index deed_place on deed (place, id desc);
create index deed_thing on deed (thing, id desc);
create index deed_who on deed (who, id desc);

-- An order for a place's things that follows from their counts.
create table ranking (
  name text collate "C" primary key,
  -- Takes a thing's counts (`counts_of`) and when it was made, and gives its score: float8. It needs to see
  -- nothing else, so a ranking somebody adds can't show what they couldn't.
  fn regprocedure not null
);
create table ranks_by (
  place bigint not null references thing on delete cascade,
  ranking text collate "C" not null references ranking on delete cascade,
  primary key (place, ranking)
);
create index ranks_by_ranking on ranks_by (ranking);
create table ranked (
  thing bigint not null references thing on delete cascade,
  place bigint not null references thing on delete cascade,
  ranking text collate "C" not null,
  score float8 not null,
  primary key (thing, place, ranking)
);
create index ranked_order on ranked (place, ranking, score desc, thing desc);
-- Things whose score may have changed. `rank_again` empties it.
create table rank_due (id bigint generated always as identity primary key, thing bigint not null);

-- Every count kept about a thing: how many, or [how many, their total] for a fact that adds up.
create function counts_of(thing_ bigint) returns jsonb language sql stable parallel safe as $$
  select jsonb_object_agg(case when c.key = '' then c.what else c.what || ' ' || c.key end, case when c.total is null then to_jsonb(c.n) else jsonb_build_array(c.n, c.total) end)
  from (select y.what, y.key, sum(y.n)::bigint n, sum(y.total)::bigint total from public.tally y where y.thing = thing_ group by 1, 2) c where c.n <> 0
$$;

create function bump(thing_ bigint, what_ text, key_ text, n_ bigint, total_ bigint) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Take a slot nobody is changing. Waiting for one would put everyone who likes a popular post in a line.
  update tally set n = n + n_, total = total + total_
  where (thing, what, key, slot) = (select t.thing, t.what, t.key, t.slot from tally t
    where t.thing = thing_ and t.what = what_ and t.key = key_ limit 1 for no key update skip locked);
  if not found then
    insert into tally select thing_, what_, key_, (random() * 2147483647)::int, n_, total_
      where exists (select 1 from thing where id = thing_)
    on conflict (thing, what, key, slot) do update set n = tally.n + excluded.n, total = tally.total + excluded.total;
  end if;
end $$;

create function tell(person_ bigint, why_ text, by_ bigint, about_ bigint, item_ bigint default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare want boolean; at_ bigint[] := array[coalesce(item_, about_)]; seen bigint[] := '{}';
begin
  if person_ is null or person_ is not distinct from by_ then return; end if;
  if exists (select 1 from mute where person = person_ and who = by_ and (until is null or until > now())) then return; end if;
  if exists (select 1 from hears where person = person_) then
    -- The nearest place they said something about decides.
    while want is null and at_ is not null loop
      select h.yes into want from hears h where h.person = person_ and h.place = any (at_) and h.why in (why_, '*')
        order by h.why = '*', h.yes desc limit 1;
      seen := seen || at_;
      select array_agg(distinct p.place) into at_ from placed p where p.thing = any (at_) and p.place <> all (seen);
    end loop;
    if want is null then
      select h.yes into want from hears h where h.person = person_ and h.place = 1 and h.why in (why_, '*') order by h.why = '*' limit 1;
    end if;
    if want = false then return; end if;
  end if;
  insert into notice (person, why, actor, about, item) values (person_, why_, by_, about_, item_) on conflict do nothing;
end $$;

create function rank_again(up_to int default null) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; n int := 0; s float8;
begin
  for r in
    with due as (delete from rank_due where id in (select id from rank_due order by id limit up_to for update skip locked) returning thing)
    select distinct p.thing, p.place, b.ranking, k.fn, coalesce(counts_of(p.thing), '{}') as counts, t.made_at from due d
      join thing t on t.id = d.thing join placed p on p.thing = d.thing join ranks_by b on b.place = p.place join ranking k on k.name = b.ranking
    order by 1, 2, 3
  loop
    execute format('select %s($1, $2)', r.fn::oid::regproc) into s using r.counts, r.made_at;
    insert into ranked values (r.thing, r.place, r.ranking, s)
      on conflict (thing, place, ranking) do update set score = excluded.score where ranked.score <> excluded.score;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Registering. A table can be registered by whoever owns it, on their own connection: the role a session
-- logged in as is the one thing that code running inside it can't change.
create function must_own(tbl regclass) returns void language plpgsql stable set search_path = public, pg_temp as $$
begin
  if not (select pg_has_role(session_user, c.relowner, 'USAGE') and c.relkind in ('r', 'p') from pg_class c where c.oid = tbl) then
    perform refuse('AN403', format('%s is not a table of yours', tbl));
  end if;
end $$;
-- A function somebody else wrote runs with its owner's rights and never with the caller's.
create function must_own_fn(fn regproc) returns void language plpgsql stable set search_path = public, pg_temp as $$
begin
  if not (select pg_has_role(session_user, p.proowner, 'USAGE')
      and (p.prosecdef or (select r.rolsuper from pg_roles r where r.oid = p.proowner)) from pg_proc p where p.oid = fn) then
    perform refuse('AN403', format('%s is not a security definer function of yours', fn));
  end if;
end $$;
create function short_name(tbl regclass) returns text language sql stable set search_path = public, pg_temp as $$
  select case when n.nspname = 'public' then c.relname else n.nspname || '.' || c.relname end
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = tbl
$$;

create function ensure_index(tbl regclass, cols name[]) returns void language plpgsql set search_path = public, pg_temp as $$
begin
  -- Deleting a thing looks for its rows in every table that points at things.
  if not exists (select 1 from pg_index i where i.indrelid = tbl and i.indpred is null and i.indisvalid
      and (select array_agg(a.attname order by k.n) from unnest(i.indkey::int2[]) with ordinality k(num, n)
           join pg_attribute a on a.attrelid = tbl and a.attnum = k.num where k.n <= cardinality(cols)) @> cols) then
    execute format('create index on %s (%s)', tbl, (select string_agg(quote_ident(c), ', ') from unnest(cols) c));
  end if;
end $$;

create function points(tbl regclass, col name) returns void language plpgsql set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.conrelid = tbl and c.contype = 'f' and cardinality(c.conkey) = 1 and a.attname = col) then
    execute format('alter table %s add foreign key (%I) references public.thing on delete cascade', tbl, col);
  end if;
  perform ensure_index(tbl, array[col]);
end $$;

-- What others' code may read of a table: rows about things the person it runs for may see.
create function guarded(tbl regclass, col name) returns void language plpgsql set search_path = public, pg_temp as $$
begin
  execute format('alter table %s enable row level security, force row level security', tbl);
  execute format('create policy see on %s for select using (public.may_i(''see'', %I))', tbl, col);
  execute format('create policy put on %s for insert with check (true)', tbl);
  execute format('create policy change on %s for update using (true)', tbl);
  execute format('create policy remove on %s for delete using (true)', tbl);
  execute format('grant select on %s to maker, world_server', tbl);
end $$;

create function add_kind(tbl regclass, holds boolean default false, variadic words name[] default '{}') returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ int; name_ text := short_name(tbl); expr text; fn text; owner_ bigint;
begin
  perform must_own(tbl);
  if not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = tbl and a.attnum = i.indkey[0]
      where i.indrelid = tbl and i.indisprimary and i.indnkeyatts = 1 and a.attname = 'thing' and a.atttypid = 'int8'::regtype) then
    perform refuse('AN403', format('%s needs `thing bigint primary key`', tbl));
  end if;
  if exists (select 1 from pg_attribute a join pg_type t on t.oid = a.atttypid where a.attrelid = tbl and a.attnum > 0
      and not a.attisdropped and t.typnamespace <> 'pg_catalog'::regnamespace) then
    perform refuse('AN403', format('%s may only have columns of Postgres'' own types', tbl));
  end if;
  select string_agg(format('setweight(to_tsvector(''simple'', coalesce(x.%I::text, '''')), %L)', w, case when i = 1 then 'A' else 'B' end), ' || ' order by i)
    into expr from unnest(words) with ordinality u(w, i);
  select m.person into owner_ from maker_role m join pg_class c on c.oid = tbl and c.relowner = m.role;
  insert into kind (name, tbl, holds, words, made_by) values (name_, tbl, holds, expr, owner_) returning id into id_;
  perform points(tbl, 'thing');
  fn := format('kept.%I', 'is_a ' || name_);
  execute format($f$create function %s() returns trigger language plpgsql security definer set search_path = public, pg_temp as $b$
    begin
      if tg_op = 'INSERT' then insert into is_a select a.thing, %s from added a on conflict do nothing;
      else delete from is_a i using removed r where i.thing = r.thing and i.kind = %2$s; end if;
      return null;
    end $b$ $f$, fn, id_);
  execute format('create trigger is_a_added after insert on %s referencing new table as added for each statement execute function %s()', tbl, fn);
  execute format('create trigger is_a_removed after delete on %s referencing old table as removed for each statement execute function %s()', tbl, fn);
  if expr is not null then
    fn := format('kept.%I', 'words ' || name_);
    -- Nearly every thing has one kind with words in it; only then can the row alone say them.
    execute format($f$create function %s() returns trigger language plpgsql security definer set search_path = public, pg_temp as $b$
      declare x record; mine tsvector := ''; k record; more tsvector; id_ bigint;
      begin
        if tg_op = 'DELETE' then id_ := old.thing; else x := new; id_ := new.thing; mine := %s; end if;
        for k in select kind.tbl, kind.words from is_a i join kind on kind.id = i.kind
            where i.thing = id_ and kind.words is not null and kind.id <> %s loop
          execute format('select %%s from %%s x where x.thing = $1', k.words, k.tbl) into more using id_;
          mine := mine || coalesce(more, '');
        end loop;
        if tg_op = 'DELETE' and not exists (select 1 from thing where id = id_) then return null; end if;
        update words set tsv = mine where thing = id_;
        if not found then
          -- Whoever is placing it now is waited for, or waits, so that neither misses the other.
          perform 1 from thing where id = id_ for update;
          insert into words values (id_, mine, array(select p.place from placed p where p.thing = id_ and p.shares))
            on conflict (thing) do update set tsv = excluded.tsv;
        end if;
        return null;
      end $b$ $f$, fn, expr, id_);
    execute format('create trigger words after insert or delete or update of %s on %s for each row execute function %s()',
      (select string_agg(quote_ident(w), ', ') from unnest(words) w), tbl, fn);
  end if;
  perform guarded(tbl, 'thing');
  return id_;
end $$;

-- Everything one person has said about a thing by a fact with a `person` column: their like, their
-- vote, whatever a table added tomorrow says. Made again when a fact is added, as `stands` is.
create table mark (
  what text collate "C" primary key,
  tbl regclass not null unique,
  about name not null,
  -- Whether `tally` counts it about the same thing, so that things without any needn't be looked up.
  counted boolean not null default false
);
create view marks as select null::text as what, null::bigint as thing, null::bigint as person, null::jsonb as said where false;
create function marks_again() returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare body text;
begin
  select string_agg(format('select %L::text as what, x.%I as thing, x.person, to_jsonb(x) - %3$L - ''person'' as said from %4$s x', m.what, m.about, m.about, m.tbl), ' union all ' order by m.what)
    into body from mark m;
  execute 'create or replace view public.marks as ' || body;
  select coalesce(string_agg(format($f$
      if %s then select got || coalesce(jsonb_agg(to_jsonb(x) - %L - 'person' || jsonb_build_object('what', %L)), '[]') into got from %s x where x.%I = thing_ and x.person = me; end if;$f$,
      case when m.counted then format('%L = any (counted)', m.what) else 'true' end, m.about, m.what, (select format('%I.%I', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = m.tbl), m.about), '' order by m.what), '')
    into body from mark m;
  execute format('create or replace function public.marks_of(me bigint, thing_ bigint, counted text[]) returns jsonb language plpgsql stable parallel safe as %L',
    'declare got jsonb := ''[]''; begin if me is not null then ' || body || ' end if; return nullif(got, ''[]''); end');
end $$;
-- What `me` said about a thing, by every fact there is. `counted` is what `tally` counts about it, so
-- that the cost is that of the facts it has and not of all that were ever added.
create function marks_of(me bigint, thing_ bigint, counted text[]) returns jsonb language plpgsql stable as $$ begin return null; end $$;
create function fact_marks(tbl regclass, about name) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from pg_attribute where attrelid = tbl and attname = 'person' and atttypid = 'int8'::regtype and not attisdropped) then
    perform ensure_index(tbl, array[about, 'person']::name[]);
    insert into mark values (short_name(tbl), tbl, about);
    perform marks_again();
  end if;
end $$;
-- `about` is the thing a row is about, and `others` its other columns that point at things.
create function add_fact(tbl regclass, about name, variadic others name[] default '{}') returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare c name;
begin
  perform must_own(tbl);
  foreach c in array about || others loop perform points(tbl, c); end loop;
  perform guarded(tbl, about);
  perform fact_marks(tbl, about);
end $$;

create function add_standing(name_ text, tbl regclass, who_col name, person_col name, until_col name default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform must_own(tbl);
  if name_ in ('self', 'anyone', 'author') then perform refuse('AN409', 'that name is taken'); end if;
  perform ensure_index(tbl, array[who_col, person_col]);
  insert into standing values (name_, tbl, who_col, person_col, until_col);
  perform stands_again();
end $$;

create function counts_where(tbl regclass, thing_col name, what_ text, key_expr text, total_expr text, only_ text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare fn text := format('kept.%I', 'tally ' || short_name(tbl) || ' ' || what_); one text;
begin
  one := format('select x.%I as thing, (%s)::text as key, %%s as n, %%s * (%s) as total from %%s x where (%s)', thing_col, key_expr, total_expr, only_);
  execute format($f$create function %1$s() returns trigger language plpgsql security definer set search_path = public, pg_temp as $b$
    declare r record;
    begin
      if tg_op = 'INSERT' then
        for r in select thing, key, sum(n)::bigint n, sum(total)::bigint total from (%3$s) d where thing is not null group by 1, 2 order by 1, 2 loop
          perform bump(r.thing, %2$L, r.key, r.n, r.total); end loop;
      elsif tg_op = 'DELETE' then
        for r in select thing, key, sum(n)::bigint n, sum(total)::bigint total from (%4$s) d where thing is not null group by 1, 2 order by 1, 2 loop
          perform bump(r.thing, %2$L, r.key, r.n, r.total); end loop;
      else
        for r in select thing, key, sum(n)::bigint n, sum(total)::bigint total from (%3$s union all %4$s) d where thing is not null
            group by 1, 2 having sum(n) <> 0 or sum(total) <> 0 order by 1, 2 loop
          perform bump(r.thing, %2$L, r.key, r.n, r.total); end loop;
      end if;
      return null;
    end $b$ $f$, fn, what_, format(one, '1', '1', 'added'), format(one, '-1', '-1', 'removed'));
  execute format('create trigger %I after insert on %s referencing new table as added for each statement execute function %s()', 'tally_added_' || what_, tbl, fn);
  execute format('create trigger %I after update on %s referencing old table as removed new table as added for each statement execute function %s()', 'tally_changed_' || what_, tbl, fn);
  execute format('create trigger %I after delete on %s referencing old table as removed for each statement execute function %s()', 'tally_removed_' || what_, tbl, fn);
end $$;
-- Count a table's rows for each thing in `thing_col`, apart by `key_col` and adding up `total_col`.
create function counts(tbl regclass, thing_col name, key_col name default null, total_col name default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform must_own(tbl);
  perform counts_where(tbl, thing_col, short_name(tbl),
    coalesce('x.' || quote_ident(key_col), ''''''), coalesce('x.' || quote_ident(total_col), 'null::bigint'), 'true');
  update mark m set counted = true where m.tbl = counts.tbl and m.about = thing_col;
  if found then perform marks_again(); end if;
end $$;

-- Tell `person_col` (or, without it, whoever made the thing) that `by_col` did this.
create function tells_where(tbl regclass, why text, by_col name, about_col name, person_col name, item_col name, only_ text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare fn text := format('kept.%I', 'tell ' || short_name(tbl) || ' ' || why); item text := coalesce('x.' || quote_ident(item_col), 'null::bigint');
begin
  execute format($f$create function %s() returns trigger language plpgsql security definer set search_path = public, pg_temp as $b$
    declare x record;
    begin
      if tg_op = 'INSERT' then x := new; else x := old; end if;
      if not (%s) then return null; end if;
      if tg_op = 'INSERT' then perform tell(%s, %L, %s, x.%I, %s);
      -- Notices about something that's gone went with it. Each is found by its index: there may be a million others.
      elsif exists (select 1 from thing t where t.id = x.%6$I) then
        delete from notice n where n.about = x.%6$I and n.why = %4$L and n.item is not distinct from %7$s and %8$s; end if;
      return null;
    end $b$ $f$, fn, only_,
    coalesce('x.' || quote_ident(person_col), format('(select t.author from thing t where t.id = x.%I)', about_col)),
    why, case when by_col = 'author of item' then format('(select t.author from thing t where t.id = %s)', item) else format('x.%I', by_col) end,
    about_col, item,
    -- Once what happened is itself gone, so is who made it.
    case when by_col = 'author of item' then 'true' else format('n.actor = x.%I', by_col) end);
  execute format('create trigger %I after insert or delete on %s for each row execute function %s()', 'tell_' || why, tbl, fn);
end $$;
create function tells(tbl regclass, by_col name, about_col name, person_col name default null, item_col name default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform must_own(tbl);
  perform tells_where(tbl, short_name(tbl), by_col, about_col, person_col, item_col, 'true');
end $$;

create function remembers(tbl regclass, thing_col name) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare fn text := format('kept.%I', 'history ' || short_name(tbl));
begin
  perform must_own(tbl);
  execute format($f$create function %s() returns trigger language plpgsql security definer set search_path = public, pg_temp as $b$
    begin
      insert into history (thing, tbl, op, actor, was) values (old.%I, %L::regclass, lower(tg_op), me(), to_jsonb(old));
      return null;
    end $b$ $f$, fn, thing_col, tbl);
  execute format('create trigger history after delete on %s for each row execute function %s()', tbl, fn);
  execute format('create trigger history_changed after update on %s for each row when (old is distinct from new) execute function %s()', tbl, fn);
end $$;

create function add_act(name_ text, fn_ regproc, uses text[] default '{}', about_ text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform must_own_fn(fn_);
  insert into act values (name_, about_, fn_::oid::regprocedure);
  insert into act_uses select name_, u from unnest(uses) u;
end $$;

create function add_ranking(name_ text, fn_ regproc) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform must_own_fn(fn_);
  insert into ranking values (name_, fn_::oid::regprocedure);
end $$;

create function tally_moves_rank() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into rank_due (thing) select distinct c.thing from changed c
    where exists (select 1 from placed p join ranks_by b on b.place = p.place where p.thing = c.thing);
  return null;
end $$;
create trigger rank_added after insert on tally referencing new table as changed for each statement execute function tally_moves_rank();
create trigger rank_changed after update on tally referencing new table as changed for each statement execute function tally_moves_rank();

-- Gives a placement its position. Holding the place's lock until the transaction ends means positions
-- in a place are seen in order, so nobody's read position passes something still on its way.
-- 4096 locks shared by all places, so that an import of many places can't fill the lock table.
create function placed_pos() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from decided d where d.thing = new.place and d.decider <> world()) then
    if new.pos is null then perform refuse('AN403', 'who decides for this place gives its order'); end if;
    return new;
  end if;
  perform pg_advisory_xact_lock(20260101, (new.place % 4096)::int);
  new.pos := greatest((extract(epoch from clock_timestamp()) * 1000000)::bigint,
    (select p.pos + 1 from placed p where p.place = new.place order by p.pos desc limit 1));
  if exists (select 1 from ranks_by where place = new.place) then insert into rank_due (thing) values (new.thing); end if;
  return new;
end $$;
create trigger placed_pos before insert on placed for each row execute function placed_pos();

create function placed_words() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op <> 'INSERT' and old.shares then update words set places = array_remove(places, old.place) where thing = old.thing; end if;
  if tg_op <> 'DELETE' and new.shares then update words set places = places || new.place where thing = new.thing and new.place <> all (places); end if;
  return null;
end $$;
create trigger placed_words after insert or delete or update of shares on placed for each row execute function placed_words();
