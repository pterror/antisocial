-- What a site's lists need so as not to ask for every row and every person by themselves.

-- What each thing in a place has, so that what's in it can be read by that, and counted, without going through all there is.
-- Only of what has something: what's only words has no row. `what` is as in `what_it_has`, and what a file put there itself is.
create table has_in (
  place bigint not null,
  what text collate "C" not null,
  pos bigint not null,
  thing bigint not null,
  primary key (place, what, pos, thing)
);
create index has_in_thing on has_in (thing, place);
-- How many things with exactly this are in a place, sorted by name, of those that `amount_in.n` counts. In several rows, so that
-- those who put something there at the same time don't wait for each other.
create table amount_of (
  place bigint not null references thing on delete cascade,
  has text[] collate "C" not null,
  slot int not null,
  n bigint not null,
  primary key (place, has, slot)
);
-- What's in a place with rules of its own, or with something in it that has: those that a count has to ask about.
create table apart_in (
  place bigint not null,
  thing bigint not null,
  primary key (place, thing)
);
create index apart_in_thing on apart_in (thing);
-- They come and go with `placed`, whose trigger still needs them when a thing goes, so they're no foreign keys.
insert into points_at values ('has_in', 'place'), ('has_in', 'thing'), ('apart_in', 'place'), ('apart_in', 'thing');

create function has_there(thing_ bigint, quiet_ boolean) returns text[] language sql stable set search_path = public, pg_temp as $$
  select array(select x collate "C" from (select unnest(w.has) from words w where w.thing = thing_
    -- A picture put quietly in something is what that has. One put there by itself is one.
    union select x from media m join file f on f.hash = m.file, unnest(array['file', case split_part(f.type, '/', 1) when 'audio' then 'sound' else split_part(f.type, '/', 1) end]) x
      where m.thing = thing_ and not quiet_) u(x)
    order by 1)
$$;
-- By the parts it was made with, and not by what others put in it since.
create function is_apart(thing_ bigint) returns boolean language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from may m where m.thing = thing_)
    or not is_holding(thing_) and exists (select 1 from placed p join may m on m.thing = p.thing where p.place = thing_ and p.quiet)
$$;
create function add_amount_of(place_ bigint, has_ text[], n_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if has_ = '{}' then return; end if;
  -- A row that nobody is changing, as in `bump`.
  update amount_of set n = n + n_ where (place, has, slot) = (select a.place, a.has, a.slot from amount_of a where a.place = place_ and a.has = has_ limit 1 for no key update skip locked);
  if not found then
    insert into amount_of select id, has_, (random() * 2147483647)::int, n_ from thing where id = place_
      on conflict (place, has, slot) do update set n = amount_of.n + excluded.n;
  end if;
end $$;

create function placed_having() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare had text[];
begin
  if tg_op = 'UPDATE' and (old.place, old.pos, old.shares, old.plain, old.quiet) is not distinct from (new.place, new.pos, new.shares, new.plain, new.quiet) then return null; end if;
  if tg_op <> 'INSERT' then
    with d as (delete from has_in where thing = old.thing and place = old.place returning what) select coalesce(array_agg(what order by what), '{}') into had from d;
    if old.shares and old.plain and not old.quiet then perform add_amount_of(old.place, had, -1); end if;
    delete from apart_in where place = old.place and thing = old.thing;
  end if;
  if tg_op <> 'DELETE' then
    had := has_there(new.thing, new.quiet);
    if had <> '{}' then
      insert into has_in select new.place, w, new.pos, new.thing from unnest(had) w on conflict do nothing;
      if new.shares and new.plain and not new.quiet then perform add_amount_of(new.place, had, 1); end if;
    end if;
    if is_apart(new.thing) then insert into apart_in values (new.place, new.thing) on conflict do nothing; end if;
  end if;
  return null;
end $$;
create trigger placed_having after insert or delete or update of place, pos, shares, held, until, quiet on placed for each row execute function placed_having();

-- What it has is no longer what it was, wherever it is.
create function having_again(thing_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare p record; was text[]; is_ text[];
begin
  -- It may be being put somewhere now, by somebody who can't see this yet: one waits for the other.
  perform 1 from thing where id = thing_ for update;
  for p in select * from placed where thing = thing_ loop
    was := array(select what from has_in where thing = thing_ and place = p.place order by what);
    is_ := has_there(thing_, p.quiet);
    continue when was = is_;
    delete from has_in where thing = thing_ and place = p.place and what <> all (is_);
    insert into has_in select p.place, w, p.pos, thing_ from unnest(is_) w on conflict do nothing;
    if p.shares and p.plain and not p.quiet then
      perform add_amount_of(p.place, was, -1);
      perform add_amount_of(p.place, is_, 1);
    end if;
  end loop;
end $$;
create function words_having() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin perform having_again(new.thing); return null; end $$;
create trigger words_having after insert on words for each row when (new.has <> '{}') execute function words_having();
create trigger words_having_other after update of has on words for each row when (new.has <> old.has) execute function words_having();
create trigger media_having after insert or update of file on media for each row execute function words_having();

-- Whether a thing is one of those above, where it is, and what it's part of.
create function apart_again(thing_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare p record; is_ boolean := is_apart(thing_);
begin
  for p in select * from placed where thing = thing_ loop
    if is_ then insert into apart_in values (p.place, thing_) on conflict do nothing;
    else delete from apart_in where place = p.place and thing = thing_; end if;
    if p.quiet and not is_holding(p.place) then perform apart_again(p.place); end if;
  end loop;
end $$;
create function may_apart() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare t bigint;
begin
  -- Only its first rule and its last one change anything.
  for t in select distinct c.thing from changed c where exists (select 1 from placed p where p.thing = c.thing)
      and (tg_op = 'INSERT') = not exists (select 1 from apart_in a where a.thing = c.thing) loop perform apart_again(t); end loop;
  return null;
end $$;
create trigger may_apart after insert on may referencing new table as changed for each statement execute function may_apart();
create trigger may_not_apart after delete on may referencing old table as changed for each statement execute function may_apart();

insert into has_in select p.place, x, p.pos, p.thing from placed p, unnest(has_there(p.thing, p.quiet)) x
  where p.thing in (select thing from words where has <> '{}' union select thing from media);
insert into amount_of select x.place, x.has, 0, count(*) from (
    select h.place, h.thing, array_agg(h.what order by h.what) as has from has_in h join placed p on p.thing = h.thing and p.place = h.place where p.shares and p.plain and not p.quiet group by 1, 2) x
  group by 1, 2;
insert into apart_in select p.place, p.thing from placed p where p.thing in (select thing from may union select q.place from placed q join may m on m.thing = q.thing where q.quiet) and is_apart(p.thing);

-- What has to be there is a list, and all of it has to: `{link,image|video}` is a link, and an image or a video or both.
create function has_all(has_ text[], wanted text[]) returns boolean language sql immutable parallel safe as $$
  select not exists (select 1 from unnest(wanted) w where not has_ && string_to_array(w, '|'))
$$;
-- For an index over lists of what things have: at least one of these, and each of those.
create function has_any_of(wanted text[]) returns text[] language sql immutable parallel safe as $$ select string_to_array(wanted[1], '|') $$;
create function has_each_of(wanted text[]) returns text[] language sql immutable parallel safe as $$ select array(select w from unnest(wanted) w where strpos(w, '|') = 0) $$;

-- Whether they may see what makes it one that has all of this. It isn't one by a picture that's kept from them.
create or replace function sees_it_has(me bigint, thing_ bigint, has_ text[]) returns boolean language sql stable parallel safe set search_path = public, pg_temp as $$
  select not exists (select 1 from unnest(has_) h(x), lateral (
      select bool_or(p.shares and not exists (select 1 from may r where r.thing = p.thing) or coalesce(can(me, 'see', p.thing), false)) as any_, array_agg(y) as as_ from placed p join media m on m.thing = p.thing join file f on f.hash = m.file,
        unnest(array['file', case split_part(f.type, '/', 1) when 'audio' then 'sound' else split_part(f.type, '/', 1) end]) y
      where p.place = thing_ and y = any (string_to_array(h.x, '|'))) s
    -- Unless it is by something that's no file.
    where not s.any_ and not exists (select 1 from words w, unnest(w.has) y where w.thing = thing_ and y = any (string_to_array(h.x, '|')) and y <> all (s.as_)))
$$;

-- What's in a place that has all of this, newest first, before a position and thing. By whichever of it there's least of.
create function those_with(me bigint, place_ bigint, has_ text[], before_ bigint, before_thing bigint, up_to int, but_ bigint[] default '{}')
returns table(thing bigint, pos bigint, actor bigint, shares boolean, quiet boolean) language sql stable parallel safe set search_path = public, pg_temp as $$
  with least_ as materialized (select x from unnest(has_) x
    order by case when cardinality(has_) > 1 then (select sum(a.n) from amount_of a where a.place = place_ and a.has && string_to_array(x, '|')) end nulls first limit 1)
  select distinct s.* from least_ l, unnest(string_to_array(l.x, '|')) w(what), lateral (
    select s.* from has_in h, lateral shown(me, place_) s
    where h.place = place_ and h.what = w.what and (h.pos, h.thing) < (coalesce(before_, 9223372036854775807), coalesce(before_thing, 9223372036854775807))
      and s.pos = h.pos and s.thing = h.thing and (s.actor <> all (but_)) is not false
      and (cardinality(has_) = 1 or has_all(array(select o.what from has_in o where o.thing = h.thing and o.place = place_), has_)) and sees_it_has(me, h.thing, has_)
      -- What it has is in it: that it's there may be all they may know.
      and (s.shares and not exists (select 1 from may m where m.thing = h.thing) or can(me, 'see', h.thing, true))
    order by h.pos desc, h.thing desc limit up_to) s
  order by 2 desc, 1 desc limit up_to
$$;

-- How much is in a place for them: what's put there quietly isn't counted. Kept as things come and go, and corrected by those
-- few that not everybody who sees the place sees. `of`: how many there are with exactly this, `[["image", "link"], 3]`.
-- `about`: there are more than `up_to` that would have to be asked about each. Those are then counted as if everybody saw
-- them where they're shared here, and not at all where they're only pointed at.
create function counted_in(me bigint, place_ bigint, up_to bigint default 10000) returns table(n bigint, about boolean, of jsonb) language plpgsql stable parallel safe set search_path = public, pg_temp as $$
declare total bigint; who bigint[] := refusers(me); all_ bigint[]; some_ bigint[]; more boolean := false; k bigint; r bigint;
begin
  total := coalesce((select a.n from amount_in a where a.place = place_), 0);
  all_ := array(select a.thing from apart_in a where a.place = place_ limit up_to + 1);
  foreach r in array coalesce(who, '{}') loop
    k := up_to + 1 - cardinality(all_);
    exit when k <= 0;
    all_ := all_ || array(select x.id from (select t.id from thing t where t.author = r union all select c.thing from copied c where c.author = r) x
      where exists (select 1 from placed p where p.thing = x.id and p.place = place_ and p.shares) limit k);
  end loop;
  if cardinality(all_) > up_to then more := true; all_ := all_[:up_to]; end if;
  -- Those that `total` has.
  all_ := array(select p.thing from placed p where p.place = place_ and p.thing = any (all_) and p.shares and p.plain and not p.quiet);
  some_ := array(select p.thing from placed p where p.place = place_ and not p.shares and not p.quiet order by p.pos desc limit up_to + 1);
  if cardinality(some_) > up_to then more := true; some_ := some_[:up_to]; end if;
  some_ := some_ || array(select p.thing from placed p where p.place = place_ and not p.plain and p.shares and not p.quiet and (p.until is null or p.until > now()) limit up_to);
  return query with
    -- With what they have, for them.
    now_ as materialized (select x, case when can(me, 'see', x, true) then array(select h.what from has_in h where h.thing = x and h.place = place_ and sees_it_has(me, x, array[h.what]) order by h.what) else '{}' end as has
      from unnest(all_ || some_) x where exists (select 1 from placed p, lateral shown(me, place_) s where p.thing = x and p.place = place_ and s.pos = p.pos and s.thing = p.thing)),
    was as (select array(select h.what from has_in h where h.thing = x and h.place = place_ order by h.what) as has from unnest(all_) x),
    each_ as (select a.has::text[], a.n from amount_of a where a.place = place_ union all select w.has, -1 from was w where w.has <> '{}' union all select w.has, 1 from now_ w where w.has <> '{}')
    select total - cardinality(all_) + (select count(*) from now_), more,
      (select coalesce(jsonb_agg(jsonb_build_array(e.has, e.n) order by e.n desc, e.has), '[]') from (select x.has, sum(x.n) as n from each_ x group by x.has having sum(x.n) > 0) e);
end $$;

-- Where something was done: the place, and everything that it was in by then, so that those who keep order further out
-- find it however deep it was, and also once the place itself is gone.
create table deed_in (
  place bigint not null references thing on delete cascade,
  deed bigint not null references deed on delete cascade,
  -- Nothing between the two had rules of its own, so that whoever keeps order there could see it.
  open boolean not null,
  primary key (place, deed)
);
create index deed_in_deed on deed_in (deed);
create function note_deed_in(d deed) returns void language sql security definer set search_path = public, pg_temp as $$
  with recursive up(id, path) as (
      select d.place, array[d.place] where d.place is not null
      union all select p.place, u.path || p.place from up u, lateral (
        select x.place from placed x where x.thing = u.id and x.shares union select c.under from channel c where c.thing = u.id and c.under is not null) p where p.place <> all (u.path))
  insert into deed_in select u.id, d.id, bool_or(not exists (select 1 from may m where m.thing = any (u.path[:cardinality(u.path) - 1]))) from up u join thing t on t.id = u.id group by u.id
    on conflict do nothing
$$;
create function deed_done() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin perform note_deed_in(new); return null; end $$;
create trigger deed_done after insert on deed for each row execute function deed_done();
select note_deed_in(d) from deed d;

-- A place's rankings are kept for whoever arranges it says so, and also once somebody asks for one, until nobody has for long.
-- `asked`: when somebody last did; null if whoever arranges it wants it. `below`: what was put there before this position is
-- yet to be scored; null once all is.
alter table ranks_by add column asked timestamptz, add column below bigint;
create index ranks_by_below on ranks_by (place) where below is not null;
create index ranks_by_asked on ranks_by (asked) where asked is not null;
create or replace function ranks_begin() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.below := 9223372036854775807;
  return new;
end $$;
drop trigger ranks_begin on ranks_by;
create trigger ranks_begin before insert on ranks_by for each row execute function ranks_begin();
create function ranks_end() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from ranked where place = old.place and ranking = old.ranking;
  return null;
end $$;
create trigger ranks_end after delete on ranks_by for each row execute function ranks_end();
-- Goes on with what a ranking that has just begun to be kept has yet to score, the newest first, when nothing else waits.
-- False if there's none.
create function rank_more() returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare b ranks_by; low bigint;
begin
  if exists (select 1 from rank_due) then return false; end if;
  select * into b from ranks_by where below is not null order by place limit 1 for update skip locked;
  if not found then return false; end if;
  with some_ as (select p.thing, p.pos from placed p where p.place = b.place and p.pos < b.below order by p.pos desc limit 500),
    due as (insert into rank_due (thing) select thing from some_)
    select min(pos) into low from some_;
  update ranks_by set below = low where place = b.place and ranking = b.ranking;
  return true;
end $$;
create function rank_asked(place_ bigint, ranking_ text) returns void language sql security definer set search_path = public, pg_temp as $$
  insert into ranks_by (place, ranking, asked) select t.id, r.name, now() from thing t, ranking r where t.id = place_ and r.name = ranking_
    -- Nothing is written if there's nothing new to say, since this comes with every look.
    and not exists (select 1 from ranks_by b where b.place = place_ and b.ranking = ranking_ and (b.asked is null or b.asked >= now() - interval '1 hour'))
  on conflict (place, ranking) do update set asked = now() where ranks_by.asked < now() - interval '1 hour'
$$;
-- Stops keeping what nobody has asked for since; how many.
create function ranks_unasked(for_ interval) returns bigint language sql security definer set search_path = public, pg_temp as $$
  with d as (delete from ranks_by where (place, ranking) in (select b.place, b.ranking from ranks_by b where b.asked < now() - for_ limit 100 for update skip locked) returning 1) select count(*) from d
$$;
create or replace function rank_by(place_ bigint, ranking_ text, yes_ boolean default true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform need('arrange', place_);
  if not yes_ then delete from ranks_by where place = place_ and ranking = ranking_;
  elsif not exists (select 1 from ranking where name = ranking_) then perform refuse('AN404', 'nobody knows how to do that');
  else insert into ranks_by (place, ranking) values (place_, ranking_) on conflict (place, ranking) do update set asked = null; end if;
end $function$
;
create or replace function rank_again(up_to integer default NULL::integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
 SET enable_seqscan TO 'off'
AS $function$
declare r record; new_ boolean; s float8; d bigint; till timestamptz := portion(); k int := 0;
begin
  while (up_to is null or k < up_to) and (k = 0 or clock_timestamp() < till) loop
    delete from rank_due where id = (select id from rank_due order by id limit 1 for update skip locked) returning thing into d;
    if not found then
      exit when not rank_more();
      k := k + 1;
      continue;
    end if;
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
      select p.thing, p.place, p.shares, b.ranking, x.fn, f.proowner as role, o.rolsuper as ours, coalesce(counts_of(p.thing), '{}') as counts, t.made_at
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
        on conflict (thing, place, ranking) do update set score = excluded.score where s is not null and ranked.score <> excluded.score returning xmax = 0 into new_;
      if new_ and not r.shares then insert into rank_due (thing) values (d); end if;
    end loop;
  end loop;
  return k;
end $function$
;

-- What somebody says of themselves by headings, as pronouns or a flair: in a place over what they say everywhere. Up to
-- `most` characters of it, since a list has it for everybody in it; null for all. Null if there's none.
create function details_of(person_ bigint, place_ bigint, most int default 1000) returns jsonb language sql stable parallel safe set search_path = public, pg_temp as $$
  with at_ as materialized (select known_at(person_, place_) as id)
  select jsonb_agg(jsonb_build_object('label', x.label, 'value', x.value) order by x.rank, x.label) from (
    select d.*, sum(length(d.label) + length(d.value)) over (order by d.rank, d.label) as upto from (
      select h.label, h.value, h.rank from known_detail h where h.person = person_ and h.place = (select id from at_)
      union all select o.label, o.value, o.rank from detail o where o.thing = person_
        and not exists (select 1 from known_detail h where h.person = person_ and h.place = (select id from at_) and h.label = o.label)) d) x
  where most is null or x.upto <= most
$$;

-- When a file goes, its row of `media` can be gone before its placements are: what had it went on being found by it.
create or replace function placed_words()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare x placed := case when tg_op = 'DELETE' then old else new end; into_place boolean := is_holding(x.place);
begin
  if tg_op <> 'UPDATE' and into_place and not is_holding(x.thing) and not exists (select 1 from placed where place = x.thing and shares) then
    -- Nearly everything: something said in a place.
    if not x.shares then null;
    elsif tg_op = 'INSERT' then update words set places = places || new.place where thing = new.thing and new.place <> all (places);
    elsif exists (select 1 from placed where thing = old.thing and shares) then perform places_again(array[old.thing]);
    else update words set places = '{}' where thing = old.thing and places <> '{}'; end if;
  elsif (case tg_op when 'INSERT' then new.shares when 'DELETE' then old.shares else new.shares <> old.shares end) then
    perform places_again(reached_by(x.thing));
  end if;
  if tg_op <> 'UPDATE' and not into_place and (exists (select 1 from media where thing = x.thing)
      or tg_op = 'DELETE' and exists (select 1 from words where thing = x.place and 'file' = any (has))) then perform note_having(x.place); end if;
  return null;
end $function$
;

-- A copy that isn't large is whole when it's there: a portion is at least this many rows' work, however slow the machine is.
alter table bound drop constraint bound_what_check, add check (what in ('seconds', 'seconds to stop', 'seconds waiting', 'bytes', 'bytes for sorting', 'tables',
  'connections', 'rules', 'runs an hour', 'steps', 'seconds a portion', 'rows a portion'));
insert into bound (what, n) values ('rows a portion', 1000);
CREATE OR REPLACE FUNCTION public.go_on_copying(id_ bigint, till timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare least_ bigint := limit_of(1, 'rows a portion'); c copying; olds bigint[]; ns bigint[]; bad bigint[]; n_ int; did int := 0; few int := 8; each_ int; begun boolean := false; since_ timestamptz; most interval := (till - clock_timestamp()) / 4; which jsonb; r record;
begin
  select * into c from copying where id = id_ for update;
  if not found then return 0; end if;
  if c.at in ('done', 'asked') then
    -- It was kept so that they could read what was left behind.
    if c.since > now() - interval '1 day' then return 0; end if;
    c.at := 'clearing'; c.since := '-infinity';
  end if;
  if c.what is null and c.at in ('finding', 'looking', 'making', 'kinds', 'facts', 'placing') then
    perform copy_failed(c, 'it is gone');
    c.at := 'undoing';
  end if;
  if c.tables is null and c.at in ('looking', 'kinds', 'facts') then c.tables := copying_tables(); end if;
  loop
    if begun and clock_timestamp() > till and did >= coalesce(least_, 0) then
      update copying set (at, after, found, made, tables, since) = (select c.at, c.after, c.found, c.made, c.tables, c.since) where id = id_;
      insert into later (at, heard) values (clock_timestamp(), jsonb_build_object('copying', id_));
      return did;
    end if;
    begun := true;
    since_ := clock_timestamp();

    if c.at = 'finding' then
      select array_agg(x.n order by x.n) into ns from (select o.n from copying_of o where o.job = id_ and not o.walked order by o.n limit few) x;
      if ns is null then
        -- What was asked for by name and is in something that isn't coming.
        for r in select distinct (v #>> '{}')::bigint as id from jsonb_array_elements(c.pick) p, jsonb_array_elements(coalesce(p -> 'things', '[]') || coalesce(p -> 'in', '[]')) v
            where p -> 'yes' = 'true' and not p ? 'facts' and jsonb_typeof(v) = 'number' loop
          if not exists (select 1 from copying_of o where o.job = id_ and o.old = r.id) and c.what = any (above(r.id)) and can(c.actor, 'see', r.id) then
            perform note_lacks(id_, 'placed', false, array[r.id], array[(select p.place from placed p where p.thing = r.id and p.shares order by p.pos limit 1)]);
          end if;
        end loop;
        c.at := case when c.only_ask then 'looking' else 'making' end; c.after := 0;
        if c.only_ask then c.tables := copying_tables(); end if;
        continue;
      end if;
      each_ := greatest(few / cardinality(ns), 8);
        with q as materialized (select o.n, o.old, o.upto, o.inner_ from copying_of o where o.job = id_ and o.n = any (ns)),
        inside as materialized (select q.n, q.inner_, x.thing, x.pos from q, lateral (select p.thing, p.pos from placed p where p.place = q.old and p.pos > q.upto and p.shares and p.plain
          order by p.pos fetch first (each_) rows with ties) x),
        -- A picture of something is wherever whoever chose it had it.
        pictures as (select q.n, q.inner_, x.picture as thing from q join pictured x on x.thing = q.old where q.upto = -9223372036854775808),
        new_ as materialized (select distinct on (i.thing) i.* from (select n, inner_, thing, pos, false as shown from inside union all select n, inner_, thing, null, true from pictures) i
          where not exists (select 1 from copying_of o where o.job = id_ and o.old = i.thing) order by i.thing, i.shown),
        seen_ as materialized (select x from allowed(c.actor, 'see', array(select thing from new_ where not shown)) x),
        put_ as (insert into copying_of (job, old, inner_, picks)
          select id_, w.thing, k.inner_, k.picks from new_ w, lateral picked(c.pick, w.thing, w.inner_) k
          where k.yes and (w.shown and may_look(c.actor, w.thing) or w.thing in (select x from seen_)) and is_copied(w.thing)
          order by w.n, w.pos nulls first, w.thing on conflict do nothing returning 1),
        done_ as (update copying_of o set upto = coalesce(l.pos, o.upto), walked = coalesce(l.many, 0) < each_
          from q left join (select i.n, max(i.pos) as pos, count(*) as many from inside i group by i.n) l on l.n = q.n where o.job = id_ and o.n = q.n returning 1)
        select (select count(*) from put_) into n_;
      c.found := c.found + n_; did := did + n_;

    elsif c.at = 'making' then
      -- In the order in which they were made, which the newest are found by.
      olds := array(select o.old from copying_of o where o.job = id_ and o.old > c.after order by o.old limit few * 4);
      if olds = '{}' then c.at := 'kinds'; c.after := 0; c.tables := copying_tables(); continue; end if;
      update copying_of o set new = x.new from (select v, nextval(pg_get_serial_sequence('thing', 'id')) as new from (select v from unnest(olds) v order by v) y) x
        where o.job = id_ and o.old = x.v and o.new is null;
      insert into thing (id, key, author, dated) select o.new, uuidv7(), c.actor, t.dated from copying_of o join thing t on t.id = o.old
        where o.job = id_ and o.old = any (olds) and o.new <> c.root order by o.new;
      c.after := olds[cardinality(olds)]; did := did + cardinality(olds);

    elsif c.at in ('looking', 'kinds', 'facts') then
      select array_agg(x.n order by x.n), array_agg(x.old order by x.n) filter (where x.old is not null) into ns, olds from (select o.n, o.old from copying_of o where o.job = id_ and o.n > c.after order by o.n limit few) x;
      if ns is null then
        c.at := case c.at when 'kinds' then 'facts' when 'facts' then 'placing' else 'asked' end; c.after := 0;
        continue when c.at <> 'asked';
        exit;
      end if;
      -- It can have been hidden or removed since.
      select array_agg(o.n), coalesce(array_agg(o.new), '{}') into ns, bad from copying_of o where o.job = id_ and o.n = any (ns)
        and (o.old is null or o.old not in (select a from allowed(c.actor, 'see', olds) a) and not (exists (select 1 from pictured x where x.picture = o.old) and may_look(c.actor, o.old)));
      if ns is not null then
        if c.root = any (bad) or exists (select 1 from copying_of o where o.job = id_ and o.n = any (ns) and o.old = c.what) then
          perform copy_failed(c, 'it is gone');
          c.at := 'undoing'; c.after := 0;
          continue;
        end if;
        olds := array(select x from unnest(olds) x where x not in (select o.old from copying_of o where o.job = id_ and o.n = any (ns) and o.old is not null));
      end if;
      select coalesce(max(x.n), c.after) into c.after from (select o.n from copying_of o where o.job = id_ and o.n > c.after order by o.n limit few) x;
      if ns is not null then
        delete from thing where id = any (bad);
        delete from copying_of where job = id_ and copying_of.n = any (ns);
      end if;
      if c.at = 'looking' then
        perform copy_rows(c, true, true, olds);
        perform copy_rows(c, false, true, olds);
      else
        perform copy_rows(c, c.at = 'kinds', false, olds);
        if c.at = 'facts' then c.made := c.made + cardinality(olds); end if;
      end if;
      did := did + cardinality(olds);

    elsif c.at = 'placing' then
      select array_agg(x.n order by x.n) into ns from (select o.n from copying_of o where o.job = id_ and o.n > c.after order by o.n limit few) x;
      if ns is null then
        perform finish_copying(c);
        c.at := 'clearing'; c.after := 0;
        continue;
      end if;
      each_ := greatest(few / cardinality(ns), 8);
      which := jsonb_path_query_array(c.pick, '$[*] ? (@.facts[*] == "placed")');
      with q as materialized (select o.* from copying_of o where o.job = id_ and o.n = any (ns) and o.new is not null and o.laid < 9223372036854775807),
      inside as materialized (select q.n, q.new as place, q.picks, x.* from q, lateral (select p.thing, p.pos, p.shares, p.quiet, p.rank from placed p where p.place = q.old and p.pos > q.laid and p.plain
        order by p.pos fetch first (each_) rows with ties) x),
      put_ as (insert into placed (thing, place, actor, shares, quiet, rank)
        select coalesce(o.new, i.thing), i.place, c.actor, i.shares and o.new is not null, i.quiet, i.rank from inside i left join copying_of o on o.job = id_ and o.old = i.thing
        -- What's only pointed at stays where it is.
        where (o.new is not null or not i.shares and can(c.actor, 'see', i.thing)) and (i.shares or takes(which, i.picks, '{}'))
          and exists (select 1 from thing t where t.id = coalesce(o.new, i.thing)) order by i.n, i.pos on conflict do nothing)
      update copying_of o set laid = case when coalesce(l.many, 0) < each_ then 9223372036854775807 else l.pos end
        from q left join (select i.n, max(i.pos) as pos, count(*) as many from inside i group by i.n) l on l.n = q.n where o.job = id_ and o.n = q.n;
      select coalesce(min(o.n) filter (where o.laid < 9223372036854775807 and o.new is not null) - 1, max(o.n)) into c.after from copying_of o where o.job = id_ and o.n = any (ns);
      did := did + cardinality(ns);

    elsif c.at = 'undoing' then
      select array_agg(x.n), array_agg(x.new) into ns, olds from (select o.n, o.new from copying_of o where o.job = id_ order by o.n limit few) x;
      if ns is null then
        delete from thing where id = c.root and author = c.actor;
        delete from copying where id = id_;
        return did;
      end if;
      delete from thing where id = any (olds) and author = c.actor;
      delete from copying_of where job = id_ and copying_of.n = any (ns);
      did := did + cardinality(ns);

    else
      delete from copying_of where job = id_ and copying_of.n in (select o.n from copying_of o where o.job = id_ order by o.n limit few * 10);
      if not found then
        if c.since = '-infinity' then
          delete from copying where id = id_;
          return did;
        end if;
        c.at := 'done';
        exit;
      end if;
      did := did + 1;
    end if;
    few := case when clock_timestamp() - since_ < most / 2 then least(few * 2, 500) else greatest(few / 2, 1) end;
  end loop;
  update copying set (at, after, found, made, tables, since) = (select c.at, c.after, c.found, c.made, null::jsonb, now()) where id = id_;
  insert into later (at, heard) values (now() + interval '1 day 1 minute', jsonb_build_object('copying', id_));
  return did;
end $function$

;

-- Up to so many pieces of a text around the words found in it.
create function excerpt(body_ text, words_ tsquery, most int) returns text language sql immutable parallel safe set search_path = public, pg_temp as $$
  select ts_headline('simple', translate(body_, E'\x02\x03', ''), words_,
    format('StartSel=%s, StopSel=%s, MaxFragments=%s, MaxWords=30, MinWords=10, FragmentDelimiter=" … "', E'\x02', E'\x03', case when length(body_) > 300 then most else 0 end))
$$;

grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;
