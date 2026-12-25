-- What others said outlives what it was said about, and what's removed keeps its place while something hangs from it
-- (README, "Removing").

-- 1. `gone` has everything that was removed. While the thing is still there, only its place is kept: nothing of what it said,
-- nor by whom. It's no longer listed (`placed.until` is '-infinity'), and what's in it is where it was.
alter table gone add column own boolean;
comment on column gone.own is 'whether whoever made it removed it; null where that isn''t known';

-- Which ways of pointing at something need it to be there: an answer without what it answers doesn't.
create table keeps_place (how text collate "C" primary key);
comment on table keeps_place is 'a thing that something points at in one of these ways keeps its place when it''s removed';
insert into keeps_place values ('reply');

create function is_empty(thing_ bigint) returns boolean language sql stable parallel safe set search_path = public, pg_temp as $$
  select exists (select 1 from gone g join thing t on t.id = g.thing where g.thing = thing_)
$$;
create function points_there(things_ bigint[]) returns boolean language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from unnest(things_) t(id) cross join keeps_place k join refers r on r.target = t.id and r.how = k.how where r.thing <> all (things_))
$$;
-- These, and what is in them and nowhere else, at any depth. What somebody has stays theirs.
create function only_in(things_ bigint[]) returns bigint[] language plpgsql stable set search_path = public, pg_temp as $$
declare all_ bigint[] := things_; more bigint[] := things_;
begin
  loop
    select array_agg(distinct p.thing) into more from placed p where p.place = any (more) and p.shares and p.thing <> all (all_)
      and not exists (select 1 from placed q where q.thing = p.thing and q.shares and q.place <> all (all_))
      and not exists (select 1 from holds h where h.thing = p.thing);
    if more is null then return all_; end if;
    all_ := all_ || more;
  end loop;
end $$;
-- Whether anybody else said something in it, at any depth.
create function others_in(thing_ bigint, author_ bigint) returns boolean language plpgsql stable set search_path = public, pg_temp as $$
declare all_ bigint[] := array[thing_]; next_ bigint[] := all_; t bigint;
begin
  loop
    foreach t in array next_ loop
      if (select true from placed p where p.place = t and p.shares and (select h.author is null or h.author is distinct from author_ from thing h where h.id = p.thing) limit 1) then return true; end if;
    end loop;
    select array_agg(distinct p.thing) into next_ from placed p where p.place = any (next_) and p.shares and p.thing <> all (all_);
    if next_ is null then return false; end if;
    all_ := all_ || next_;
  end loop;
end $$;

create function note_gone(thing_ bigint, author_ bigint, own_ boolean) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare lasts_ interval;
begin
  insert into gone (thing, author, places, own) values (thing_, author_, array(select place from placed where thing = thing_ and shares), own_) on conflict do nothing;
  insert into gone_from select place, thing_ from placed where thing = thing_ and shares on conflict do nothing;
  if is_attended(thing_) then
    lasts_ := kept_for(thing_, 'removed');
    if lasts_ < 'infinity' then
      insert into fade values (thing_, now() + lasts_) on conflict (thing) do update set at = least(fade.at, excluded.at);
    end if;
  end if;
end $$;
create or replace function thing_goes() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform note_gone(old.id, old.author, me() is not distinct from old.author);
  return old;
end $$;

-- Takes away what a thing said and what was said of it by its author, and leaves the thing.
create function empty_out(thing_ bigint, own_ boolean) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare t record;
begin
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
end $$;

-- What goes when something is removed: all of it, if nobody else's hangs from it. Otherwise it's emptied, with those of
-- its pieces (a picture, a poll's answers) from which nothing hangs either.
create function going(thing_ bigint, inout doomed bigint[], inout emptied bigint[]) language plpgsql set search_path = public, pg_temp as $$
declare author_ bigint := (select author from thing where id = thing_); all_ bigint[]; p bigint;
begin
  if not others_in(thing_, author_) then
    all_ := only_in(array[thing_]);
    if not points_there(all_) then doomed := doomed || all_; return; end if;
  end if;
  -- A place somebody else is in, such as a thread, isn't a piece.
  if is_holding(thing_) then return; end if;
  emptied := emptied || thing_;
  for p in select x.thing from placed x join thing h on h.id = x.thing where x.place = thing_ and x.shares and x.quiet and h.author is not distinct from author_
      and x.thing <> all (doomed || emptied) and not exists (select 1 from placed q where q.thing = x.thing and q.shares and q.place <> thing_)
      and not exists (select 1 from holds o where o.thing = x.thing) loop
    select g.doomed, g.emptied into doomed, emptied from going(p, doomed, emptied) g;
  end loop;
end $$;

create or replace function remove(thing_ bigint, why_ text default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('delete', thing_); doomed bigint[] := '{}'; emptied bigint[] := '{}'; author_ bigint; place_ bigint; e bigint;
begin
  if is_empty(thing_) then perform refuse('AN409', 'it was removed already'); end if;
  -- A place goes with all that's in it.
  if is_holding(thing_) then doomed := only_in(array[thing_]);
  else select g.doomed, g.emptied into doomed, emptied from going(thing_, doomed, emptied) g; end if;
  select author into author_ from thing where id = thing_;
  select place into place_ from placed where thing = thing_ and shares order by pos limit 1;
  insert into deed (who, did, thing, place, why, called)
    select me, 'removed', thing_, place_, why_,
      (select n.name from named n where n.thing = thing_ and not exists (select 1 from may m where m.thing = thing_));
  if place_ is not null then perform tell(author_, 'removed', me, place_, thing_); end if;
  foreach e in array emptied loop perform empty_out(e, me is not distinct from author_); end loop;
  delete from thing where id = any (doomed);
end $$;

-- 2. What keeps only a place goes too once nothing hangs from it.
create function goes_too(thing_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Whoever is putting something in it is waited for.
  perform 1 from thing where id = thing_ for update;
  if not found or exists (select 1 from placed where place = thing_ and shares) or points_there(array[thing_]) then return; end if;
  -- It may be the last that hung from another, and that from another.
  if pg_trigger_depth() > 40 then insert into later (at, heard) values (now(), jsonb_build_object('empty', thing_));
  else delete from thing where id = thing_; end if;
end $$;
create function left_empty() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare t bigint;
begin
  if tg_table_name = 'placed' then
    for t in select distinct r.place from removed r join gone g on g.thing = r.place join thing h on h.id = r.place where r.shares loop perform goes_too(t); end loop;
  else
    for t in select distinct r.target from removed r join gone g on g.thing = r.target join thing h on h.id = r.target where r.how in (select how from keeps_place) loop perform goes_too(t); end loop;
  end if;
  return null;
end $$;
create trigger left_empty after delete on placed referencing old table as removed for each statement execute function left_empty();
create trigger left_empty after delete on refers referencing old table as removed for each statement execute function left_empty();

-- A thread's channel can go without the thread, if that is about something that's elsewhere as well.
alter table channel drop constraint channel_under_fkey, add constraint channel_under_fkey foreign key (under) references thing on delete set null;

-- 3. The same for what somebody removes of all they said, except that nothing of it is kept.
create or replace function public.remove_words(person_ bigint, place_ bigint, ids bigint[], setup_ boolean)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare t bigint; doomed bigint[] := '{}'; emptied bigint[] := '{}'; others boolean; setup boolean;
begin
  foreach t in array ids loop
    setup := exists (select 1 from role where thing = t) or exists (select 1 from is_a i join kind x on x.id = i.kind where i.thing = t and x.holds);
    continue when setup <> setup_ or (place_ is not null and not was_in(t, place_));
    others := has_others(t, person_);
    if not setup then
      if not others and not points_there(array[t]) then doomed := doomed || t;
      else emptied := emptied || t; end if;
    -- Channels, roles and the like are how a place is set up: they are only somebody's own where nobody else is.
    elsif not others and not exists (select 1 from unnest(above(t)) a(id) join thing h on h.id = a.id
        where a.id not in (t, person_) and (h.author is distinct from person_ or has_others(a.id, person_))) then doomed := doomed || t; end if;
  end loop;
  doomed := only_in(doomed);
  if doomed <> '{}' then delete from thing where id = any (doomed); end if;
  if emptied <> '{}' then
    foreach t in array emptied loop perform empty_out(t, true); end loop;
  end if;
  if doomed || emptied <> '{}' then
    delete from history where thing = any (doomed || emptied);
    update deed set why = null where thing = any (doomed || emptied) and why is not null;
    update gone set author = null where thing = any (doomed || emptied);
  end if;
  return cardinality(doomed) + cardinality(emptied);
end $function$

;
create or replace function public.can(me bigint, act_ text, thing_ bigint, inside_ boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE PARALLEL SAFE COST 5000
 SET enable_seqscan TO 'off'
AS $function$
declare
  acts text[];
  author_ bigint;
  mine boolean;
  todo bigint[] := array[thing_];
  -- What a nearer rule about groups already said on the way to todo[i].
  told boolean[] := array[null::boolean];
  i int := 1;
  t bigint;
  g boolean;
  personal boolean;
  general boolean;
  heaviest int;
  r record;
  up bigint[];
  u bigint;
  -- Each place come to and what was said on the way, as one number, so that none is looked at twice.
  code bigint;
  come bigint[] := '{}';
  -- Places passed with yes said and nothing against it, and whether any was come to twice.
  passed bigint[] := '{}';
  met boolean := false;
  hidden boolean;
  writer bigint;
begin
  select array_agg(m.act) into acts from public.implies m where m.also = act_;
  select h.author into author_ from public.thing h where h.id = thing_;
  if acts is null or not found then return false; end if;
  mine := me = author_ and not inside_ and (not exists (select 1 from public.channel c where c.thing = thing_) and not exists (select 1 from public.community c where c.thing = thing_)
    or public.still_theirs(me, thing_));
  if me is not null then
    select bool_or(f.shared) into hidden from public.refuses f where f.who = me and f.person in (author_, thing_)
      and f.act = any (acts) and (f.until is null or f.until > now());
    -- What two people think of each other says nothing about a place that others are in as well.
    if hidden is not null and author_ is not null and public.is_shared(thing_)
        and not exists (select 1 from public.refuses f where f.who = me and f.person = thing_) then
      hidden := null;
    end if;
    if hidden or (hidden is not null and (act_ <> 'see' or not public.we_share(me, thing_, author_))) then return false; end if;
    select c.author into writer from public.copied c where c.thing = thing_;
    if writer is not null and (act_ = 'see' or me is distinct from author_) then
      select bool_or(f.shared) into hidden from public.refuses f where f.who = me and f.person = writer and f.act = any (acts) and (f.until is null or f.until > now());
      if hidden or (hidden is not null and (act_ <> 'see' or not public.both_there(thing_, me, writer))) then return false; end if;
    end if;
  end if;
  loop
    t := todo[i];
    g := told[i];
    personal := null;
    general := null;
    for r in select m.yes, m.stand, m.who, m.weight, coalesce(m.through, m.stand = 'self') as through from public.may m
        where m.thing = t and m.act = any (acts) and (m.until is null or m.until > now())
          and m.reach <> case when i = 1 and not inside_ then 'inside' else 'itself' end
          and (m.stand <> 'self' or m.who = me) and (g is null or coalesce(m.through, m.stand = 'self')) loop
      if (case when r.through then personal is null or r.yes and not personal
          else general is null or r.weight > heaviest or r.weight = heaviest and r.yes and not general end) then
        if r.stand in ('self', 'anyone') or (r.stand = 'author' and mine) or public.stands(r.stand, r.who, me)
            or (r.stand = 'member' and exists (select 1 from public.includes n where n.of = r.who) and public.belongs(me, r.who)) then
          if r.through then personal := r.yes;
          else
            general := r.yes;
            heaviest := r.weight;
          end if;
        end if;
      end if;
    end loop;
    if personal then return true; end if;
    if personal is null then
      g := coalesce(g, general);
      select array_agg(p.place) into up from public.placed p where p.thing = t and p.shares
        and (p.plain or ((not p.held or p.actor = me) and (p.until is null or p.until > now() or p.until = '-infinity')));
      if g then passed := passed || t; end if;
      if up is null then
        if t = 1 then
          if g then return true; end if;
        else
          up := array[1];
        end if;
      end if;
      if up is not null then
        foreach u in array up loop
          code := u * 4 + case when g then 1 when not g then 2 else 0 end;
          if code = any (come) then
            met := true;
          else
            come := come || code;
            todo := todo || u;
            told := told || g;
          end if;
        end loop;
      end if;
    end if;
    i := i + 1;
    exit when i > cardinality(todo);
  end loop;
  -- Places inside each other have no top to reach. Take away those with nowhere further to go until
  -- none are left, or only a ring.
  while met and passed <> '{}' loop
    select coalesce(array_agg(x), '{}') into up from unnest(passed) x where exists (
      select 1 from public.placed p where p.thing = x and p.place = any (passed) and p.shares and p.plain);
    if cardinality(up) = cardinality(passed) then return true; end if;
    passed := up;
  end loop;
  return false;
end $function$

;
create or replace function public.allowed(me bigint, act_ text, things bigint[], inside_ boolean DEFAULT false)
 RETURNS SETOF bigint
 LANGUAGE plpgsql
 STABLE PARALLEL SAFE COST 50000 ROWS 100
 SET enable_seqscan TO 'off'
AS $function$
declare
  acts text[];
  refusing bigint[];
  -- Those who refuse, but not in places shared with `me`.
  milder bigint[];
  -- Every place on the way up, and the steps between them.
  nodes bigint[] := things;
  edge_from bigint[] := '{}';
  edge_to bigint[] := '{}';
  next bigint[] := things;
  f bigint[];
  t bigint[];
  yes_ bigint[];
  unsure bigint[];
begin
  select array_agg(m.act) into acts from public.implies m where m.also = act_;
  if acts is null or things is null then return; end if;
  while next is not null loop
    select array_agg(p.thing), array_agg(p.place) into f, t from public.placed p where p.thing = any (next) and p.shares
      and (p.plain or ((not p.held or p.actor = me) and (p.until is null or p.until > now() or p.until = '-infinity')));
    exit when f is null;
    edge_from := edge_from || f;
    edge_to := edge_to || t;
    select array_agg(distinct x) into next from unnest(t) x where x <> all (nodes);
    nodes := nodes || next;
  end loop;
  select array_agg(r.person), array_agg(r.person) filter (where act_ = 'see' and not r.shared) into refusing, milder from public.refuses r
    where r.who = me and r.act = any (acts) and (r.until is null or r.until > now());
  with recursive
  said as materialized (
    -- Looked up one by one. Asked for all at once, Postgres may read everyone's rules about an act, by its index.
    select m.* from (select distinct unnest(nodes || 1::bigint) as id) n, lateral (
      select m.thing, m.stand, m.who, m.reach, m.yes, coalesce(m.through, m.stand = 'self') as through, m.weight::bigint * 2 + m.yes::int as says from public.may m
      where m.thing = n.id and m.act = any (acts) and (m.until is null or m.until > now()) and (m.stand <> 'self' or m.who = me) offset 0) m),
  -- Each way to stand is asked about once, however many places name it.
  holds as materialized (
    select d.stand, d.who, public.stands(d.stand, d.who, me)
        or (d.stand = 'member' and exists (select 1 from public.includes n where n.of = d.who) and public.belongs(me, d.who)) as yes
    from (select distinct s.stand, s.who from said s where s.stand not in ('self', 'anyone', 'author')) d),
  -- What each place says: of itself and of what's in it; to me whatever is nearer, in general, and to an author. The last
  -- two as weight * 2, and 1 more for yes, so that the greatest decides.
  verdict as materialized (
    select s.thing, s.reach = 'inside' as deep, s.reach = 'itself' as shallow,
      bool_or(s.yes) filter (where s.through) as personal,
      max(s.says) filter (where not s.through and s.stand <> 'author') as general,
      max(s.says) filter (where s.stand = 'author') as author
    from said s left join holds h on h.stand = s.stand and h.who = s.who
    where s.stand in ('self', 'anyone', 'author') or h.yes group by 1, 2, 3),
  first as materialized (
    select v.thing, bool_or(v.personal) as personal, max(v.general) as general, max(v.author) as author from verdict v where not v.deep group by 1),
  inner_ as materialized (
    select v.thing, bool_or(v.personal) as personal, max(v.general) as general, max(v.author) as author from verdict v where not v.shallow group by 1),
  edge as materialized (select distinct x.a, x.b from unnest(edge_from, edge_to) x(a, b)),
  -- A way up from each thing: where it has come to, and what was said about it by there, that place included.
  way as (
    select h.id as root, h.id as at, h.mine,
      case when inside_ then i.personal else o.personal end as personal,
      (case when inside_ then i.general when h.mine then greatest(o.general, o.author) else o.general end & 1) = 1 as general
    from (select x.id, x.author, case when refusing is not null and (act_ = 'see' or x.author is distinct from me) then public.wrote(x.id) end as writer, coalesce(x.author = me, false) and not inside_ and (not exists (select 1 from public.channel c where c.thing = x.id)
          and not exists (select 1 from public.community c where c.thing = x.id) or public.still_theirs(me, x.id)) as mine
        from public.thing x where x.id = any (things) offset 0) h
      left join first o on o.thing = h.id left join inner_ i on i.thing = h.id
    where h.id = any (things) and (refusing is null or coalesce(h.author <> all (refusing), true) and h.id <> all (refusing) and coalesce(h.writer <> all (refusing), true))
    union
    select w.root, u.at, w.mine, i.personal,
      coalesce(w.general, (case when w.mine then greatest(i.general, i.author) else i.general end & 1) = 1)
    from way w left join edge e on e.a = w.at cross join lateral (select coalesce(e.b, 1) as at) u left join inner_ i on i.thing = u.at
    where w.personal is null and w.at <> 1)
  select array_agg(distinct w.root) filter (where w.personal or (w.personal is null and w.general and w.at = 1)),
    array_agg(distinct w.root) filter (where w.personal is null and w.general and w.at <> 1)
    into yes_, unsure from way w;
  return query select unnest(yes_);
  -- Said yes to on the way, and never arrived: refused higher up, or in places inside each other. `can` knows.
  return query select x from unnest(unsure) x where x <> all (coalesce(yes_, '{}')) and public.can(me, act_, x, inside_);
  -- Refused by its author, but perhaps not here, or it's a place.
  if refusing is not null then
    return query select h.id from public.thing h where h.id = any (things) and (h.author = any (refusing) or h.id = any (refusing) or public.wrote(h.id) = any (refusing))
      and (h.author = any (milder) or h.id = any (milder) or public.wrote(h.id) = any (milder) or public.is_shared(h.id)) and public.can(me, act_, h.id, inside_);
  end if;
end $function$

;
create or replace function public.run_later(up_to integer DEFAULT NULL::integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
      elsif l.heard ? 'empty' then perform goes_too((l.heard ->> 'empty')::bigint);
      elsif l.heard ? 'copying' then
        perform act_as((select actor from copying where id = (l.heard ->> 'copying')::bigint));
        perform go_on_copying((l.heard ->> 'copying')::bigint, till);
      elsif l.heard is not null then perform meet(l.heard, l.depth, till);
      else
        perform act_as(l.person);
        update acting set depth = l.depth where pid = pg_backend_pid();
        perform perform_as(l.person, l.act, l.args);
      end if;
    exception when query_canceled or assert_failure or others then
      if l.person is not null then
        insert into notice (person, why, about) values (l.person, 'not done: ' || l.act || ': ' || sqlerrm, l.person) on conflict do nothing;
      elsif l.heard ? 'removal' or l.heard ? 'empty' then
        -- Somebody was in the way. It has to be done some time.
        insert into later (at, heard) values (now() + interval '1 minute', l.heard);
      elsif l.heard ? 'copying' then
        if coalesce((l.heard ->> 'tries')::int, 0) < 5 then
          -- It can also be a table that has changed since.
          update copying set tables = null where id = (l.heard ->> 'copying')::bigint;
          insert into later (at, heard) values (now() + interval '1 minute', l.heard || jsonb_build_object('tries', coalesce((l.heard ->> 'tries')::int, 0) + 1));
        else
          perform copy_failed(c, sqlerrm) from copying c where c.id = (l.heard ->> 'copying')::bigint;
          update copying set at = 'undoing', after = 0 where id = (l.heard ->> 'copying')::bigint;
          insert into later (at, heard) values (now(), jsonb_build_object('copying', l.heard -> 'copying'));
        end if;
      end if;
    end;
    perform pg_advisory_unlock_shared(20260106, mark_);
  end loop;
  update acting set depth = 0 where pid = pg_backend_pid();
  delete from whenever_ran where hour < now() - interval '1 day';
  return n;
end $function$

;
create or replace function public.forget(thing_ bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare me bigint := consent('delete');
begin
  if exists (select 1 from thing where id = thing_) and not is_empty(thing_) then
    perform need('manage', thing_);
  elsif not exists (select 1 from deed where thing = thing_ and who = me and did = 'removed') then
    perform refuse('AN404', 'there is nothing here');
  end if;
  delete from history where thing = thing_;
  update deed set why = null, called = null where thing = thing_;
end $function$

;
-- What keeps only its place in a place, for whoever may see in it.
create function empty_in(me bigint, place_ bigint) returns table (thing bigint, pos bigint, actor bigint, shares boolean, quiet boolean) language sql stable parallel safe as $$
  select p.thing, p.pos, p.actor, p.shares, p.quiet from public.placed p
  where p.place = place_ and not p.plain and p.until = '-infinity' and p.shares and not p.held and exists (select 1 from public.gone g where g.thing = p.thing)
    and (select public.can(me, 'see', place_, true)) and (not exists (select 1 from public.may m where m.thing = p.thing) or public.can(me, 'see', p.thing))
$$;

grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;
