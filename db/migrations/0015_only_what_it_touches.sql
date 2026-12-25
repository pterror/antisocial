-- What something costs follows what it touches, and not what others somewhere have.
--
-- Two ways it didn't. "Does anyone have a filter?" was asked once for the whole world, so the first one made everyone
-- look for theirs, the slow way, several times a post. Now each looks up from where it is, in one query of about 10 µs, which
-- everyone has whether there are none or a million. And some work was one long transaction, or a round through everything
-- there is. Now it's done in portions, each a short transaction, by queues that hold only what there is to do.

alter table bound drop constraint bound_what_check, add check (what in ('seconds', 'seconds to stop', 'seconds waiting', 'bytes', 'bytes for sorting', 'tables',
  'connections', 'rules', 'runs an hour', 'steps', 'seconds a portion'));
insert into bound (what, n) values ('seconds a portion', 0.05);
-- When a portion of work begun now should end, so that nobody waits long for what it has locked.
create function portion() returns timestamptz language sql volatile set search_path = public, pg_temp as $$
  select coalesce(clock_timestamp() + make_interval(secs => limit_of(1, 'seconds a portion')::float8), 'infinity')
$$;

-- 1. Up from a thing.

-- The way up goes by `shares`. A post can be pointed at from a million places, which isn't up.
create index placed_up on placed (thing) include (place, plain) where shares;

-- Places that have, or had, a filter, a rule for when something happens, or a time to keep things. Never taken away, so that nobody
-- has to be sure they were the last: a place that had one goes on looking, and no other does.
create table attended (place bigint primary key references thing on delete cascade);
create function attend() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into attended values (new.place) on conflict do nothing;
  return null;
end $$;
create trigger attend after insert or update of place on filter for each row execute function attend();
create trigger attend after insert or update of place on whenever for each row execute function attend();
create trigger attend after insert or update of place on keeping for each row execute function attend();
insert into attended select place from filter union select place from whenever union select k.place from keeping k join thing t on t.id = k.place;
-- Whether one of those is here or above. Everyone asks this, several times a post, so it must cost the same however many there are.
-- They are looked up by their place, always: left to itself, Postgres reads all of them when it takes them to be few, which
-- `exists` lets it do, and `(select ... limit 1)` with `enable_seqscan` off doesn't.
create function is_attended(thing_ bigint, place_ bigint default null) returns boolean language plpgsql stable set search_path = public, pg_temp set enable_seqscan = off as $$
begin
  return exists (with recursive up(id) as (values (thing_), (place_), (1::bigint) union select p.place from up join placed p on p.thing = up.id and p.shares)
    select 1 from up where (select true from attended a where a.place = up.id limit 1));
end $$;

-- As in 0012, `thing_` first, in one query: a round of its own for each step was planned again each time.
create or replace function above(thing_ bigint) returns bigint[] language plpgsql stable parallel safe as $$
begin
  return (with recursive up(id) as (select thing_ union select p.place from up join public.placed p on p.thing = up.id and p.shares) select array_agg(id) from up);
end $$;

create or replace function ours(thing_ bigint) returns void language plpgsql stable security definer set search_path = public, pg_temp set enable_seqscan = off as $$
begin
  if exists (
      with recursive up(t) as (select thing_ union select p.place from up join placed p on p.thing = up.t and p.shares
        where (select true from decided d where d.thing = up.t limit 1) is null)
      select 1 from up where (select true from decided d where d.thing = up.t and d.decider <> 1 limit 1)) then
    perform refuse('AN307', 'this is decided elsewhere');
  end if;
end $$;

-- As in 0014. A filter of the world's holds everywhere, and whether someone is spared is asked only about what would stop them.
create or replace function filtered(thing_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare places_ bigint[] := (above(thing_))[2:] || 1::bigint; f filter; k record; me bigint := me(); all_ text; more text; hit boolean;
begin
  for f in select * from filter where place = any (places_) order by does = 'refuse' desc, id loop
    if f.how = 'words' then
      select w.tsv @@ websearch_to_tsquery('simple', f.what) into hit from words w where w.thing = thing_;
    else
      if all_ is null then
        all_ := '';
        for k in select x.tbl, x.text from is_a i join kind x on x.id = i.kind where i.thing = thing_ and x.text is not null loop
          execute format('select %s from %s x where x.thing = $1', k.text, k.tbl) into more using thing_;
          all_ := all_ || coalesce(more, '');
        end loop;
      end if;
      hit := case f.how when 'text' then strpos(lower(all_), lower(f.what)) > 0 else all_ ~* f.what end;
    end if;
    continue when hit is not true or (me is not null and f.spares is not null and can(me, f.spares, f.place));
    if f.does = 'refuse' then perform refuse('AN403', coalesce(f.why, 'this can''t be said here'));
    elsif f.does = 'hold' then
      update placed p set held = true where p.thing = thing_ and p.shares and not p.held and (f.place = 1 or f.place = any (above(p.place)));
      if found then insert into deed (who, did, thing, place, why) values (me, 'was held by a filter', thing_, f.place, f.why); end if;
    end if;
    perform tell(f.actor, 'filter', me, f.place, thing_);
  end loop;
end $$;

-- Puts what happened in `later`, if someone has a rule about it.
create function happened(what_ text, ends_ boolean, row_ jsonb, thing_ bigint, by_ bigint, place_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare depth_ int := coalesce((select depth from acting where pid = pg_backend_pid() and started = now()), 0); places_ bigint[];
begin
  place_ := coalesce(place_, (select p.place from placed p where p.thing = thing_ and p.shares limit 1));
  places_ := array(select distinct x from unnest(above(thing_) || coalesce(above(place_), '{}') || 1::bigint) x order by x);
  if not exists (select 1 from whenever where what = what_ and place = any (places_) and ends = ends_) or depth_ >= limit_of(1, 'steps') then return; end if;
  insert into later (at, depth, heard) values (now(), depth_ + 1, jsonb_build_object('what', what_, 'ends', ends_, 'row', row_, 'thing', thing_, 'by', by_, 'place', place_,
    'places', places_));
end $$;

-- As in 0014, but a function for each table, which names its columns.
create or replace function listens(tbl_ regclass, about_ name, by_ name default '', place_ name default '') returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare what_ text := short_name(tbl_); fn text := format('kept.%I', 'heard ' || what_);
begin
  insert into heard_of values (what_, tbl_) on conflict do nothing;
  execute format($f$create function %1$s() returns trigger language plpgsql security definer set search_path = public, pg_temp as $b$
    declare x record;
    begin
      if tg_op = 'DELETE' then x := old; else x := new; end if;
      if is_attended(x.%2$I, %3$s) then
        perform happened(%4$L, tg_op = 'DELETE', to_jsonb(x), x.%2$I, %5$s, %3$s);
      end if;
      return null;
    end $b$ $f$, fn, about_, coalesce('x.' || quote_ident(nullif(place_, '')), 'null::bigint'), what_, coalesce('x.' || quote_ident(nullif(by_, '')), 'me()'));
  -- The two that every post has are looked at together with the filters, below.
  execute format('create trigger heard after %s on %s for each row execute function %s()', case when what_ in ('placed', 'is_a') then 'delete' else 'insert or delete' end, tbl_, fn);
end $$;
do $$
declare r record;
begin
  for r in select t.tgrelid::regclass as tbl, string_to_array(encode(t.tgargs, 'escape'), '\000') as a from pg_trigger t where t.tgfoid = 'heard()'::regprocedure loop
    execute format('drop trigger heard on %s', r.tbl);
    perform listens(r.tbl, r.a[2], r.a[3], r.a[4]);
  end loop;
end $$;
drop function heard();
-- One index, and by the place first: with two to choose from, all the rules of a place were read to find there was none about this.
drop index whenever_place, whenever_whose_place;
create index whenever_place on whenever (place, what, id);

-- Something put somewhere.
create function placed_attended() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_attended(new.thing, new.place) then return null; end if;
  if new.shares and exists (select 1 from words where thing = new.thing) then perform filtered(new.thing); end if;
  perform happened('placed', false, to_jsonb(new), new.thing, new.actor, new.place);
  -- Moved here with a past.
  if new.shares and exists (select 1 from keeping where place = any (above(new.place) || 1::bigint)) and (exists (select 1 from history where thing = new.thing) or exists (select 1 from placed where place = new.thing)) then
    insert into fade_walk (job, thing) values (nextval('fade_job'), new.thing);
  end if;
  return null;
end $$;
drop trigger placed_filtered on placed;
create trigger placed_attended after insert on placed for each row execute function placed_attended();

-- Something said by a new thing, or a thing of a new kind. Its words are there by now.
drop trigger kinds_filtered on is_a;
drop trigger words_filtered on words;
drop function kinds_filtered();
create function is_a_attended() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_attended(new.thing) then return null; end if;
  if exists (select 1 from kind k where k.id = new.kind and k.text is not null) then perform filtered(new.thing); end if;
  perform happened('is_a', false, to_jsonb(new), new.thing, me(), null);
  return null;
end $$;
create trigger is_a_attended after insert on is_a for each row execute function is_a_attended();
-- Words changed. First words come with a new kind.
create or replace function words_filtered() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if is_attended(new.thing) then perform filtered(new.thing); end if;
  return null;
end $$;
create trigger words_filtered after update of tsv on words for each row when (old.tsv is distinct from new.tsv) execute function words_filtered();

-- Whose order a count can change: things that have a place in one. Those not scored yet are in `rank_due` already.
create or replace function tally_moves_rank() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into rank_due (thing) select distinct c.thing from changed c where exists (select 1 from ranked r where r.thing = c.thing);
  return null;
end $$;
-- A place that begins to keep an order has its things scored.
create function ranks_begin() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into rank_due (thing) select p.thing from placed p where p.place = new.place;
  return null;
end $$;
create trigger ranks_begin after insert on ranks_by for each row execute function ranks_begin();

-- 2. Among many names, by halves: what `stands` and `marks_of` do for each one registered costs those who ask about another
-- next to nothing.
create function by_halves(subject text, names text[], bodies text[]) returns text language plpgsql immutable set search_path = public, pg_temp as $$
declare n int := cardinality(names); m int := n / 2 + 1;
begin
  if n is null then return null; end if;
  if n <= 3 then return (select string_agg(format('if %s = %L then %s end if;', subject, names[i], bodies[i]), ' ') from generate_series(1, n) i); end if;
  return format('if %s < %L collate "C" then %s else %s end if;', subject, names[m], by_halves(subject, names[:m - 1], bodies[:m - 1]), by_halves(subject, names[m:], bodies[m:]));
end $$;

create or replace function stands_again() returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare names text[]; bodies text[];
begin
  perform pg_advisory_xact_lock(20260103);
  select array_agg(s.name order by s.name), array_agg(format('return exists (select 1 from %s x where x.%I = who_ and x.%I = person_%s);',
      (select format('%I.%I', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = s.tbl), s.who_col, s.person_col,
      case when s.until_col is null then '' else format(' and (x.%I is null or x.%1$I > now())', s.until_col) end) order by s.name)
    into names, bodies from standing s;
  execute format('create or replace function public.stands(stand text, who_ bigint, person_ bigint) returns boolean language plpgsql stable parallel safe as %L',
    'begin ' || coalesce(by_halves('stand', names, bodies), '') || ' return false; end');
end $$;

-- Which facts that nobody counts there are about a thing, so that a card asks for those and not for all there might be.
create table marked (
  thing bigint not null references thing on delete cascade,
  what text collate "C" not null references mark on delete cascade,
  primary key (thing, what)
);
create index marked_what on marked (what);
create function marks_uncounted(m mark) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare fn text := format('kept.%I', 'marked ' || m.what);
begin
  execute format($f$create function %s() returns trigger language plpgsql security definer set search_path = public, pg_temp as $b$
    begin
      insert into marked select distinct a.%I, %L from added a on conflict do nothing;
      return null;
    end $b$ $f$, fn, m.about, m.what);
  execute format('create trigger marked after insert on %s referencing new table as added for each statement execute function %s()', m.tbl, fn);
  execute format('insert into marked select distinct x.%I, %L from %s x on conflict do nothing', m.about, m.what, m.tbl);
end $$;
create or replace function fact_marks(tbl regclass, about name) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare m mark;
begin
  if exists (select 1 from pg_attribute where attrelid = tbl and attname = 'person' and atttypid = 'int8'::regtype and not attisdropped) then
    perform ensure_index(tbl, array[about, 'person']::name[]);
    insert into mark values (short_name(tbl), tbl, about) returning * into m;
    perform marks_uncounted(m);
    perform marks_again();
  end if;
end $$;

create or replace function marks_again() returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare body text; names text[]; bodies text[];
begin
  select string_agg(format('select %L::text as what, x.%I as thing, x.person, to_jsonb(x) - %3$L - ''person'' as said from %4$s x', m.what, m.about, m.about, m.tbl), ' union all ' order by m.what)
    into body from mark m;
  execute 'create or replace view public.marks as ' || body;
  select array_agg(m.what order by m.what), array_agg(format($f$select got || coalesce(jsonb_agg(to_jsonb(x) - %L - 'person' || jsonb_build_object('what', %L)), '[]') into got from %s x where x.%I = thing_ and x.person = me;$f$,
      m.about, m.what, (select format('%I.%I', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = m.tbl), m.about) order by m.what)
    into names, bodies from mark m;
  execute format('create or replace function public.marks_of(me bigint, thing_ bigint, counted text[]) returns jsonb language plpgsql stable parallel safe as %L',
    'declare got jsonb := ''[]''; w text; begin if me is null then return null; end if;
     for w in select unnest(counted) union select k.what from public.marked k where k.thing = thing_ order by 1 loop ' || coalesce(by_halves('w', names, bodies), 'null;') || ' end loop;
     return nullif(got, ''[]''); end');
end $$;
do $$ declare m mark; begin for m in select * from mark where not counted loop perform marks_uncounted(m); end loop; end $$;
select stands_again(), marks_again();

-- 3. Work done in portions.

-- As in 0014, one thing at a time until the portion is over, so that nothing one of them has locked waits for all the rest.
-- What people set a time for and what follows from something happening take turns: however much there is of one, the other goes on.
create index later_timed on later (at) where depth = 0 and heard is null;
create index later_follows on later (at) where depth > 0 or heard is not null;
create or replace function run_later(up_to int default null) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare l later; n int := 0; mark_ int; till timestamptz := portion(); follows boolean := random() < 0.5; none int := 0;
begin
  while none < 2 and (up_to is null or n < up_to) and (n = 0 or clock_timestamp() < till) loop
    follows := not follows;
    if follows then
      delete from later where id = (select id from later where at <= now() and (depth > 0 or heard is not null) order by at limit 1 for update skip locked) returning * into l;
    else
      delete from later where id = (select id from later where at <= now() and depth = 0 and heard is null order by at limit 1 for update skip locked) returning * into l;
    end if;
    if not found then none := none + 1; continue; end if;
    none := 0;
    n := n + 1;
    mark_ := (l.id & 2147483647)::int;
    delete from stopped where what = 'later' and id = mark_;
    if found and l.person is not null then
      insert into notice (person, why, about) values (l.person, 'not done: ' || l.act || ': it took too long', l.person) on conflict do nothing;
      continue;
    end if;
    perform pg_advisory_lock_shared(20260106, mark_);
    begin
      if l.heard is not null then perform act_as(null); end if;
      if l.heard ? 'removal' then perform go_on_removing((l.heard ->> 'removal')::bigint, till);
      elsif l.heard is not null then perform meet(l.heard, l.depth, till);
      else
        perform act_as(l.person);
        update acting set depth = l.depth where pid = pg_backend_pid();
        perform perform_as(l.person, l.act, l.args);
      end if;
    exception when query_canceled or assert_failure or others then
      if l.person is not null then
        insert into notice (person, why, about) values (l.person, 'not done: ' || l.act || ': ' || sqlerrm, l.person) on conflict do nothing;
      elsif l.heard ? 'removal' then
        -- Somebody was in the way. It has to be done some time.
        insert into later (at, heard) values (now() + interval '1 minute', l.heard);
      end if;
    end;
    perform pg_advisory_unlock_shared(20260106, mark_);
  end loop;
  update acting set depth = 0 where pid = pg_backend_pid();
  delete from whenever_ran where hour < now() - interval '1 day';
  return n;
end $$;

drop function meet(jsonb, int);
-- As in 0014, until the portion is over. The rest waits its turn again: `h` says how far it came.
create function meet(h jsonb, depth_ int, till timestamptz) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare w whenever; thing_ bigint := (h ->> 'thing')::bigint; by_ bigint := (h ->> 'by')::bigint; place_ bigint := (h ->> 'place')::bigint; n_ int; most numeric; a text; counts_ jsonb;
  at_ bigint; after_ bigint := coalesce((h ->> 'after')::bigint, 0); places_ jsonb := h -> 'places';
begin
  while jsonb_array_length(places_) > 0 loop
    at_ := (places_ ->> 0)::bigint;
    loop
      if clock_timestamp() > till and after_ is distinct from (h ->> 'after')::bigint then
        insert into later (at, depth, heard) values (clock_timestamp(), depth_, h || jsonb_build_object('places', places_, 'after', after_));
        return;
      end if;
      select * into w from whenever x where x.what = h ->> 'what' and x.place = at_ and x.id > after_ order by x.id limit 1;
      exit when not found;
      after_ := w.id;
      continue when w.ends <> (h ->> 'ends')::boolean or not h -> 'row' @> w.fits;
     begin
      -- Something gone can't be asked about: then whether they see where it was.
      continue when not can(w.person, 'see', case when exists (select 1 from thing where id = thing_) then thing_ else place_ end);
      continue when w.words is not null and not exists (select 1 from words where thing = thing_ and tsv @@ websearch_to_tsquery('simple', w.words));
      if w.at_least <> '{}' then
        counts_ := coalesce(counts_, counts_of(thing_), '{}');
        continue when exists (select 1 from jsonb_each(w.at_least) m where coalesce((case jsonb_typeof(counts_ -> m.key) when 'array' then counts_ -> m.key ->> 0 else counts_ ->> m.key end)::numeric, 0) < (m.value #>> '{}')::numeric);
      end if;
      if w.once then
        insert into whenever_done values (w.id, thing_) on conflict do nothing;
        continue when not found;
      end if;
      insert into whenever_ran values (w.person, date_trunc('hour', now()), 1) on conflict (person, hour) do update set n = whenever_ran.n + 1 returning n into n_;
      most := limit_of(w.person, 'runs an hour');
      if n_ > most then
        if n_ = floor(most) + 1 then insert into notice (person, why, about) values (w.person, 'not done: more in an hour than you may', w.place) on conflict do nothing; end if;
        continue;
      end if;
      a := replace(replace(replace(w.args::text, '"$thing"', coalesce(thing_::text, 'null')), '"$by"', coalesce(by_::text, 'null')), '"$place"', coalesce(place_::text, 'null'));
      -- Last, so that nothing in a name is taken for one of the others.
      a := replace(a, '{name}', (select substr(q, 2, length(q) - 2) from to_json(coalesce((select name from known(by_, place_)), 'someone')) j, lateral (select j::text) t(q)));
      insert into later (at, person, act, args, depth) values (now(), w.person, w.act, a::jsonb, depth_);
     -- One that makes no sense holds up nobody else's.
     exception when query_canceled or assert_failure or others then
      insert into notice (person, why, about) values (w.person, 'not done: ' || w.act || ': ' || sqlerrm, w.place) on conflict do nothing;
     end;
    end loop;
    places_ := places_ - 0;
    after_ := 0;
  end loop;
end $$;

-- 4. Forgetting what has been kept for long enough.

-- Things with something to forget, and when: the earliest there is.
create table fade (
  thing bigint primary key,
  at timestamptz not null
);
create index fade_at on fade (at);
-- Places to go through because how long they keep things changed, or they came somewhere else. One job goes to each once; what's
-- in the world is all there is. A row for a post there is nothing in would double them, so those are seen to on the way.
create sequence fade_job;
create table fade_walk (
  job bigint not null,
  thing bigint not null,
  -- How far, among what's in it (`placed.pos`), and then among what was (`gone_from.thing`).
  after bigint not null default 0,
  gone_after bigint,
  done boolean not null default false,
  -- Goes up with each portion, so that a big place's walk takes turns with the others.
  turn bigint not null default nextval('fade_job'),
  primary key (job, thing)
);
create index fade_walk_todo on fade_walk (turn) where not done;
create index fade_walk_left on fade_walk (job) where not done;
-- What was in a place, as `gone.places` has it.
create table gone_from (
  place bigint not null,
  thing bigint not null references gone on delete cascade,
  primary key (place, thing)
);
create index gone_from_thing on gone_from (thing);
insert into gone_from select distinct unnest(places), thing from gone;
drop index gone_author;
create index gone_author on gone (author, thing) where author is not null;

create or replace function thing_goes() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare lasts_ interval;
begin
  insert into gone values (old.id, old.author, array(select place from placed where thing = old.id and shares)) on conflict do nothing;
  insert into gone_from select place, old.id from placed where thing = old.id and shares on conflict do nothing;
  if is_attended(old.id) then
    lasts_ := kept_for(old.id, 'removed');
    if lasts_ < 'infinity' then
      insert into fade values (old.id, now() + lasts_) on conflict (thing) do update set at = least(fade.at, excluded.at);
    end if;
  end if;
  return old;
end $$;

create function history_fades() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare lasts_ interval;
begin
  if is_attended(new.thing)
      -- What went with a thing is seen to by its own going.
      and exists (select 1 from thing where id = new.thing) then
    lasts_ := kept_for(new.thing, 'changed');
    if lasts_ < 'infinity' then
      insert into fade values (new.thing, new.at + lasts_) on conflict (thing) do update set at = least(fade.at, excluded.at);
    end if;
  end if;
  return null;
end $$;
create trigger history_fades after insert on history for each row execute function history_fades();

-- Forgets what's due about one thing, and notes when to come back.
create function fade_one(thing_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare gone_ timestamptz; changed_ interval; removed_ interval; next_ timestamptz;
begin
  select at into gone_ from gone where thing = thing_;
  if gone_ is null and not exists (select 1 from history where thing = thing_) then
    delete from fade where thing = thing_;
    return;
  end if;
  changed_ := kept_for(thing_, 'changed');
  if gone_ is not null then removed_ := kept_for(thing_, 'removed'); end if;
  with h as (select id, case when gone_ is not null and op = 'delete' then gone_ + removed_ else least(at + changed_, gone_ + removed_) end as due from history where thing = thing_),
    old as (delete from history x using h where x.id = h.id and h.due <= now())
    select min(due) into next_ from h where due > now();
  if gone_ + removed_ <= now() then update deed set why = null where thing = thing_ and did = 'removed' and why is not null;
  elsif gone_ is not null then next_ := least(next_, gone_ + removed_); end if;
  if next_ < 'infinity' then insert into fade values (thing_, next_) on conflict (thing) do update set at = excluded.at;
  else delete from fade where thing = thing_; end if;
end $$;

drop function forget_old(int);
drop table swept;
-- Forgets what is due, for one portion. True once nothing is: the server calls it until then, every so often.
create function forget_old(up_to int default null) returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare till timestamptz := portion(); n int := 0; f bigint; w fade_walk; c record; found_ boolean;
begin
  loop
    if n > 0 and (n >= up_to or clock_timestamp() > till) then return false; end if;
    select thing into f from fade where at <= now() order by at limit 1 for update skip locked;
    exit when not found;
    perform fade_one(f);
    n := n + 1;
  end loop;
  <<walk>> loop
    select * into w from fade_walk where not done order by turn limit 1 for update skip locked;
    if not found then return true; end if;
    if w.after = 0 and w.gone_after is null and w.thing <> 1 then perform fade_one(w.thing); end if;
    loop
      if n > 0 and (n >= up_to or clock_timestamp() > till) then
        update fade_walk set after = w.after, gone_after = w.gone_after, turn = nextval('fade_job') where job = w.job and thing = w.thing;
        return false;
      end if;
      found_ := false;
      if w.thing = 1 then
        for c in select h.id, h.thing from history h where h.id > w.after order by h.id limit 100 loop
          found_ := true;
          w.after := c.id;
          perform fade_one(c.thing);
          n := n + 1;
        end loop;
      else
        if w.gone_after is null then
          for c in select p.thing, p.pos from placed p where p.place = w.thing and p.pos > w.after and p.shares order by p.pos limit 100 loop
            found_ := true;
            w.after := c.pos;
            n := n + 1;
            if exists (select 1 from placed where place = c.thing) or exists (select 1 from gone_from where place = c.thing) then
              insert into fade_walk (job, thing) values (w.job, c.thing) on conflict do nothing;
            elsif exists (select 1 from history where thing = c.thing) then perform fade_one(c.thing); end if;
          end loop;
          if not found_ then w.gone_after := 0; end if;
        end if;
        if w.gone_after is not null then
          for c in select g.thing from gone_from g where g.place = w.thing and g.thing > w.gone_after order by g.thing limit 100 loop
            found_ := true;
            w.gone_after := c.thing;
            n := n + 1;
            if exists (select 1 from gone_from where place = c.thing) then insert into fade_walk (job, thing) values (w.job, c.thing) on conflict do nothing;
            else perform fade_one(c.thing); end if;
          end loop;
        end if;
      end if;
      exit when not found_;
    end loop;
    update fade_walk set done = true where job = w.job and thing = w.thing;
    if not exists (select 1 from fade_walk where job = w.job and not done) then delete from fade_walk where job = w.job; end if;
  end loop;
end $$;
create or replace function keep_for(place_ bigint, what_ text, lasts_ interval default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('rule', place_);
begin
  if lasts_ is null then delete from keeping where place = place_ and what = what_;
  else insert into keeping values (place_, what_, lasts_) on conflict (place, what) do update set lasts = excluded.lasts; end if;
  insert into deed (who, did, thing, place, why) values (me, 'changed how long it keeps what is ' || what_, place_, place_, lasts_::text);
end $$;
create function keeping_changed() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into fade_walk (job, thing) select nextval('fade_job'), case when tg_op = 'DELETE' then old.place else new.place end;
  return null;
end $$;
create trigger keeping_changed after insert or update or delete on keeping for each row execute function keeping_changed();
insert into fade_walk (job, thing) select nextval('fade_job'), place from (select distinct place from keeping) k;

-- 5. Removing what someone wrote, and someone.

-- As in 0013, but it stops at the first of others, without reading all there is.
create or replace function has_others(thing_ bigint, me bigint) returns boolean language plpgsql stable set search_path = public, pg_temp as $$
declare all_ bigint[] := array[thing_]; next_ bigint[] := all_; t bigint;
begin
  loop
    foreach t in array next_ loop
      if exists (select 1 from member where of = t and person <> me) or exists (select 1 from holds where thing = t and holder <> me)
        or exists (select 1 from amount where unit = t) or exists (select 1 from passed where unit = t)
        or (select true from placed p where p.place = t and p.shares and (select h.author is distinct from me from thing h where h.id = p.thing) limit 1) then return true; end if;
    end loop;
    select array_agg(distinct p.thing) into next_ from placed p where p.place = any (next_) and p.shares and p.thing <> all (all_);
    if next_ is null then return false; end if;
    all_ := all_ || next_;
  end loop;
end $$;

create table removal (
  id bigint generated always as identity primary key,
  person bigint not null references thing on delete cascade,
  -- Null: everywhere.
  place bigint,
  -- Whether they are leaving, and whether their words stay then. Someone leaving can't do anything any more.
  leaving boolean not null default false,
  words_stay boolean not null default false,
  -- Where what's on their page goes.
  page bigint,
  -- What it's at: 'words', 'setup', 'before', 'page', 'rows', and in the first three how far it is.
  at text not null default 'words',
  after bigint not null default 9223372036854775807
);
create unique index removal_person on removal (person, place) nulls not distinct where not leaving;
create unique index removal_leaving on removal (person) where leaving;
create index removal_whose on removal (person);

create or replace function act_as(person_ bigint, only__ text[] default null) returns void language sql volatile
set search_path = public, pg_temp as $$
  insert into acting values (pg_backend_pid(), now(), case when not exists (select 1 from removal where person = person_ and leaving) then person_ end, only__)
  on conflict (pid) do update set started = excluded.started, person = excluded.person, only_ = excluded.only_, given = '{}',
    depth = case when acting.started = excluded.started then acting.depth else 0 end
$$;

-- Removes and erases some of what a person wrote, `ids`. Returns how many it dealt with. Which, and what becomes of what
-- others have something in, is as `remove_mine` says.
create function remove_words(person_ bigint, place_ bigint, ids bigint[], setup_ boolean) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare t bigint; doomed bigint[] := '{}'; emptied bigint[] := '{}'; more bigint[]; k record; others boolean; setup boolean;
begin
  foreach t in array ids loop
    setup := exists (select 1 from role where thing = t) or exists (select 1 from is_a i join kind x on x.id = i.kind where i.thing = t and x.holds);
    continue when setup <> setup_ or (place_ is not null and not was_in(t, place_));
    others := has_others(t, person_);
    if not setup then
      if not others then doomed := doomed || t;
      elsif exists (select 1 from is_a i join kind x on x.id = i.kind where i.thing = t and not x.holds) then emptied := emptied || t; end if;
    -- Channels, roles and the like are how a place is set up: they are only somebody's own where nobody else is.
    elsif not others and not exists (select 1 from unnest(above(t)) a(id) join thing h on h.id = a.id
        where a.id not in (t, person_) and (h.author is distinct from person_ or has_others(a.id, person_))) then doomed := doomed || t; end if;
  end loop;
  more := doomed;
  while more is not null and more <> '{}' loop
    select array_agg(distinct p.thing) into more from placed p where p.place = any (more) and p.shares and p.thing <> all (doomed)
      and not exists (select 1 from placed q where q.thing = p.thing and q.shares and q.place <> all (doomed));
    doomed := doomed || coalesce(more, '{}');
  end loop;
  if doomed <> '{}' then delete from thing where id = any (doomed); end if;
  if emptied <> '{}' then
    for k in select distinct x.tbl from is_a i join kind x on x.id = i.kind where i.thing = any (emptied) and not x.holds loop
      execute format('delete from %s where thing = any ($1)', k.tbl) using emptied;
    end loop;
    delete from sealed where thing = any (emptied);
  end if;
  if doomed || emptied <> '{}' then
    delete from history where thing = any (doomed || emptied);
    update deed set why = null where thing = any (doomed || emptied) and why is not null;
    update gone set author = null where thing = any (doomed);
  end if;
  return cardinality(doomed) + cardinality(emptied);
end $$;

-- Goes on with a removal until the portion is over or it has dealt with `up_to`, and leaves the rest to `run_later`. Things go
-- newest first, so that a post's comments go before it.
create function go_on_removing(id_ bigint, till timestamptz, up_to int default null) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare r removal; ids bigint[]; n int := 0; c record; did int; left_ boolean; begun boolean := false; few int := 1; since timestamptz; most interval := (till - clock_timestamp()) / 4;
begin
  select * into r from removal where id = id_ for update;
  if not found then return 0; end if;
  loop
    if begun and (clock_timestamp() > till or n >= up_to) then
      update removal set at = r.at, after = r.after where id = id_;
      insert into later (at, heard) values (clock_timestamp(), jsonb_build_object('removal', id_));
      return n;
    end if;
    begun := true;
    if r.at in ('words', 'setup') then
      -- As many at a time as fit well within a portion. How long one takes isn't known before: deleting it looks in every table of facts.
      since := clock_timestamp();
      ids := array(select t.id from thing t where t.author = r.person and t.id < r.after order by t.id desc limit few);
      if ids = '{}' then
        r.after := 9223372036854775807;
        r.at := case when r.at = 'words' and not r.words_stay then 'setup' else 'before' end;
        continue;
      end if;
      r.after := ids[cardinality(ids)];
      if not r.words_stay then n := n + remove_words(r.person, r.place, ids, r.at = 'setup'); end if;
      -- Nobody's from here on.
      if r.leaving and (r.words_stay or r.at = 'setup') then
        update placed set actor = null where thing = any (ids) and actor = r.person;
        update thing set author = null where id = any (ids) and author = r.person;
      end if;
      few := case when clock_timestamp() - since < most / 2 then least(few * 2, 100) else greatest(few / 2, 1) end;
    elsif r.at = 'before' then
      ids := array(select g.thing from gone g where g.author = r.person and g.thing < r.after order by g.thing desc limit 100);
      if ids = '{}' then
        if r.leaving then r.at := 'page'; continue; end if;
        delete from removal where id = id_;
        return n;
      end if;
      r.after := ids[cardinality(ids)];
      if r.place is not null then ids := array(select x from unnest(ids) x where was_in(x, r.place)); end if;
      if not r.words_stay then
        delete from history where thing = any (ids);
        update deed set why = null where thing = any (ids) and why is not null;
        n := n + cardinality(ids);
      end if;
      update gone set author = null where thing = any (ids);
    elsif r.at = 'page' then
      ids := case when r.page is not null then array(select p.thing from placed p where p.place = r.person and p.shares limit 100) else '{}' end;
      if ids = '{}' then r.at := 'rows'; continue; end if;
      update placed set place = r.page where thing = any (ids) and place = r.person;
      update words set places = array_replace(places, r.person, r.page) where thing = any (ids);
    else
      -- Every row about them, a few from each table in turn.
      left_ := false;
      for c in select k.conrelid::regclass as tbl, a.attname as col, k.confdeltype as how from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
          where k.contype = 'f' and k.confrelid = 'thing'::regclass and k.confdeltype in ('c', 'n') and k.conrelid <> 'removal'::regclass
          union all select 'holds', 'holder', 'c' loop
        execute format(case when c.how = 'c' then 'delete from %1$s where ctid = any (array(select ctid from %1$s where %2$I = $1 limit 100))'
          else 'update %1$s set %2$I = null where ctid = any (array(select ctid from %1$s where %2$I = $1 limit 100))' end, c.tbl, c.col) using r.person;
        get diagnostics did = row_count;
        left_ := left_ or did = 100 or (did > 0 and clock_timestamp() > till);
        exit when did > 0 and clock_timestamp() > till;
      end loop;
      delete from history where ctid = any (array(select ctid from history where thing = r.person limit 1000));
      get diagnostics did = row_count;
      left_ := left_ or did = 1000;
      update deed set who = null where ctid = any (array(select ctid from deed where who = r.person limit 1000));
      get diagnostics did = row_count;
      left_ := left_ or did = 1000;
      if not left_ then
        if exists (select 1 from passed where r.person in ("from", "to")) or exists (select 1 from amount where holder = r.person) then
          -- What was exchanged must go on adding up, so a bare row stays.
          update thing set key = gen_random_uuid(), made_at = 'epoch', dated = null, author = null where id = r.person;
          delete from removal where id = id_;
        else delete from thing where id = r.person; end if;
        delete from history where thing = r.person;
        delete from deed where thing = r.person;
        delete from fade where thing = r.person;
        delete from gone where thing = r.person;
        return n;
      end if;
    end if;
  end loop;
end $$;

drop function remove_mine(bigint, int), written_by(bigint, bigint, int), strip(bigint);
-- Removes and erases what I wrote, in one place or everywhere, and what I removed there before. A post with others'
-- replies in it stays as an empty one. It does a portion now, says how many that dealt with, and `run_later` does the rest.
create function remove_mine(place_ bigint default null, up_to_ int default null) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('remove_mine'); id_ bigint;
begin
  insert into removal (person, place) values (me, place_) on conflict (person, place) where not leaving do nothing returning id into id_;
  -- It's being done.
  if id_ is null then return 0; end if;
  return go_on_removing(id_, portion(), up_to_);
end $$;
update act set fn = 'remove_mine(bigint, int)' where name = 'remove_mine';

-- As in 0013. They are gone at once: nobody can act as them, and their page and name are no longer there. With much to
-- remove, their words go within the next portions of `run_later`.
create or replace function delete_me(words_stay_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('delete_me'); page_ bigint; r record; id_ bigint;
begin
  if exists (select 1 from placed where place = me and shares) then
    insert into thing (author) values (null) returning id into page_;
    insert into may (thing, act, stand, who, reach, yes, until, weight) select page_, act, stand, who, reach, yes, until, weight from may where thing = me and stand = 'anyone';
  end if;
  delete from may where thing = me;
  delete from named where thing = me;
  delete from said where thing = me;
  delete from handle where thing = me;
  delete from acts_as where person = me;
  delete from history where thing = me and tbl in ('named'::regclass, 'said'::regclass);
  select role::regrole::text as role into r from maker_role where person = me;
  if found then execute format('alter role %s nologin', r.role); end if;
  delete from removal where person = me;
  insert into removal (person, leaving, words_stay, page) values (me, true, words_stay_, page_) returning id into id_;
  perform go_on_removing(id_, portion());
end $$;

-- 6. Those who look after makers' code.

-- As in 0012, but it goes from what runs now to whose it is, and not from every maker there is to what runs.
create or replace function mind_makers() returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; n int := 0;
begin
  for r in
    with locks as materialized (select l.pid, l.classid::bigint as class, l.objid::oid as obj from pg_locks l
        where l.locktype = 'advisory' and l.classid in (20260104, 20260105) and l.database = (select oid from pg_database where datname = current_database())),
    runs as (
      select a.pid, m.person, extract(epoch from clock_timestamp() - a.xact_start) as age, true as own from pg_stat_activity a join maker_role m on m.role = a.usesysid
        where a.xact_start is not null and a.pid <> pg_backend_pid()
      union all select l.pid, m.person, extract(epoch from clock_timestamp()) - max(s.obj::bigint), false from locks l
        join maker_role m on m.role = l.obj join locks s on s.pid = l.pid and s.class = 20260105 where l.class = 20260104 group by 1, 2)
    select x.*, limit_of(x.person, 'seconds') as soft, limit_of(x.person, 'seconds to stop') as hard from runs x loop
    if (r.own and r.age > r.soft) or r.age > r.hard then
      -- What was running goes back to where it was and would be run again, and again be stopped here.
      insert into stopped select case s.classid when 20260106 then 'later' else 'ranking' end, s.objid from pg_locks s
        where s.pid = r.pid and s.locktype = 'advisory' and s.classid in (20260106, 20260107) on conflict do nothing;
      perform pg_terminate_backend(r.pid);
      n := n + 1;
    elsif r.age > r.soft then perform pg_cancel_backend(r.pid); n := n + 1; end if;
  end loop;
  return n;
end $$;

-- As in 0012, those not measured for longest first, until the portion is over: what it locks of one maker's isn't kept for all the rest.
alter table maker_role add column measured timestamptz not null default '-infinity';
create index maker_role_measured on maker_role (measured);
create or replace function measure_makers() returns int language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '1s' as $$
declare m record; r record; n int := 0; size numeric; till timestamptz := portion();
begin
  for m in select k.*, k.role::regrole::text as name, limit_of(k.person, 'bytes') as bytes from maker_role k order by k.measured loop
    exit when m.measured >= now() or clock_timestamp() > till;
    update maker_role set measured = now() where person = m.person;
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

-- As in 0012, until the portion is over, and it returns how many things it looked at: 0 once none are due. One that couldn't
-- be scored goes last, until its counts change. A ranking stopped for taking too long isn't asked again: every score behind it would wait.
create index rank_due_thing on rank_due (thing);
create or replace function rank_again(up_to int default null) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; s float8; d bigint; till timestamptz := portion(); k int := 0;
begin
  while (up_to is null or k < up_to) and (k = 0 or clock_timestamp() < till) loop
    delete from rank_due where id = (select id from rank_due order by id limit 1 for update skip locked) returning thing into d;
    exit when not found;
    k := k + 1;
    -- One runner at a time for each thing, or an older score could be written over a newer one. Then it goes to the end.
    perform from thing where id = d for no key update skip locked;
    if not found then
      insert into rank_due (thing) select d where exists (select 1 from thing where id = d);
      continue;
    end if;
    -- What changed since the last time is counted once. This has to be before counting: a change made after it leaves a row of its own.
    delete from rank_due where id in (select id from rank_due where thing = d for update skip locked);
    for r in
      select p.thing, p.place, b.ranking, x.fn, f.proowner as role, o.rolsuper as ours, coalesce(counts_of(p.thing), '{}') as counts, t.made_at
        from thing t join placed p on p.thing = t.id join ranks_by b on b.place = p.place join ranking x on x.name = b.ranking
        join pg_proc f on f.oid = x.fn join pg_roles o on o.oid = f.proowner
      where t.id = d and not exists (select 1 from stopped s where s.what = 'ranking' and s.id = (hashtext(b.ranking) & 2147483647))
    loop
      if r.ours then
        execute format('select %s($1, $2)', r.fn::oid::regproc) into s using r.counts, r.made_at;
      else
        perform pg_advisory_lock_shared(20260107, hashtext(r.ranking) & 2147483647);
        begin
          s := (run_as_maker(r.role, format('select to_jsonb(%s($1 -> ''counts'', ($1 ->> ''made'')::timestamptz)::float8)', r.fn::oid::regproc),
            jsonb_build_object('counts', r.counts, 'made', r.made_at)) #>> '{}')::float8;
        exception
          when query_canceled then
            s := null;
            insert into stopped values ('ranking', hashtext(r.ranking) & 2147483647) on conflict do nothing;
          when assert_failure or others then s := null;
        end;
        perform pg_advisory_unlock_shared(20260107, hashtext(r.ranking) & 2147483647);
      end if;
      insert into ranked values (r.thing, r.place, r.ranking, coalesce(s, '-infinity'))
        on conflict (thing, place, ranking) do update set score = excluded.score where s is not null and ranked.score <> excluded.score;
    end loop;
  end loop;
  return k;
end $$;

-- As in 0012, and what could be waited for goes with the table.
create function table_goes() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from heard_of where tbl = old.tbl;
  return null;
end $$;
create trigger table_goes after delete on registered for each row execute function table_goes();

grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;
