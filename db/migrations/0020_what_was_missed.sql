-- What was found by leaving the tests running: likes missed while something is ranked for the first time, someone sent away
-- who still decided about a channel they had made, and pictures given away by a search for what has one.

-- Whether one who made a thing decides about it by that. A channel is its community's: whoever made it has left it there
-- when they go. A community is whoever's it was made to be (`create_community` says so), whoever made it.
create function still_theirs(me bigint, thing_ bigint) returns boolean language sql stable parallel safe as $$
  select not exists (select 1 from public.community c where c.thing = thing_) and (not exists (select 1 from public.channel c where c.thing = thing_)
    or not exists (select 1 from unnest(public.above(thing_)) a(id) join public.community c on c.thing = a.id
      where not exists (select 1 from public.member m where m.of = a.id and m.person = me and (m.until is null or m.until > now()))))
$$;
create or replace function can(me bigint, act_ text, thing_ bigint, inside_ boolean default false)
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
        and (p.plain or ((not p.held or p.actor = me) and (p.until is null or p.until > now())));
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
create or replace function allowed(me bigint, act_ text, things bigint[], inside_ boolean default false)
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
      and (p.plain or ((not p.held or p.actor = me) and (p.until is null or p.until > now())));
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
    from (select x.id, x.author, coalesce(x.author = me, false) and not inside_ and (not exists (select 1 from public.channel c where c.thing = x.id)
          and not exists (select 1 from public.community c where c.thing = x.id) or public.still_theirs(me, x.id)) as mine
        from public.thing x where x.id = any (things) offset 0) h
      left join first o on o.thing = h.id left join inner_ i on i.thing = h.id
    where h.id = any (things) and (refusing is null or coalesce(h.author <> all (refusing), true) and h.id <> all (refusing))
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
    return query select h.id from public.thing h where h.id = any (things) and (h.author = any (refusing) or h.id = any (refusing))
      and (h.author = any (milder) or h.id = any (milder) or public.is_shared(h.id)) and public.can(me, act_, h.id, inside_);
  end if;
end $function$
;
create or replace function put(thing_ bigint, place_ bigint, shares_ boolean default true, rank_ text default NULL::text, quiet_ boolean default false, until_ timestamp with time zone default NULL::timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare me bigint; held_ boolean := false;
begin
  me := consent('add');
  if not can(me, 'add', place_) then
    me := need('suggest', place_);
    held_ := true;
  end if;
  perform ours(place_);
  if shares_ and ((select author from thing where id = thing_) is distinct from me or not still_theirs(me, thing_)) then perform need('manage', thing_);
  elsif not shares_ then perform need('see', thing_); end if;
  if exists (select 1 from role where thing = thing_) then perform refuse('AN400', 'a role belongs to one place'); end if;
  -- Held back by whoever it's in something of.
  if (select true from refuses r where r.who = me and r.act = 'openly' and (r.until is null or r.until > now())
      and r.person in (select x from unnest(above(place_)) a(id) join thing t on t.id = a.id, unnest(array[t.id, t.author]) x) limit 1) then held_ := true; end if;
  insert into placed (thing, place, actor, shares, quiet, held, until, rank) values (thing_, place_, me, shares_, quiet_, held_, until_, rank_)
    on conflict (thing, place) do nothing;
  if not found then perform refuse('AN409', 'it is already there'); end if;
end $function$
;
create or replace function mine_to_say(thing_ bigint, stand_ text, who_ bigint)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare me bigint := me(); home bigint; rank_ int;
begin
  if (select author from thing where id = thing_) = me and still_theirs(me, thing_) then return; end if;
  select p.place, r.rank into home, rank_ from role r join placed p on p.thing = r.thing and p.shares where r.thing = who_ limit 1;
  if home is not null then
    if home = any (above(thing_)) and rank_of(me, home) >= rank_ then perform refuse('AN403', 'that role is not below yours'); end if;
  elsif stand_ <> 'self' then return;
  elsif who_ <> me then
    if not is_below(who_, me, thing_) and not (has_no_rank(who_, thing_) and has_no_rank(me, thing_)) then perform refuse('AN403', 'they are not below you here'); end if;
  elsif not has_no_rank(me, thing_) and -2147483648 <> all (ranks_of(me, thing_))
    and exists (select 1 from may m where m.thing = thing_ and m.stand = 'self' and m.who = me and not m.yes) then
    perform refuse('AN403', 'that was decided about you by someone else');
  end if;
end $function$
;
-- Whether something is ranked is asked of the places it's in: what was ranked just now for the first time isn't in
-- `ranked` yet to anyone else, and what changed about it meanwhile was missed for good. Where things only point at it can
-- be a million places, so those are asked for as before, and `rank_again` looks twice.
create or replace function tally_moves_rank() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into rank_due (thing) select distinct c.thing from changed c where exists (select 1 from ranked r where r.thing = c.thing)
    or exists (select 1 from placed p join ranks_by b on b.place = p.place where p.thing = c.thing and p.shares);
  return null;
end $$;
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
-- Whether they may see what makes it one that has this (`what_it_has`): not so for a picture that's kept from them.
create function sees_it_has(me bigint, thing_ bigint, has_ text[]) returns boolean language sql stable parallel safe set search_path = public, pg_temp as $$
  select not exists (select 1 from unnest(has_) h(x), lateral (
    select bool_or(may_look(me, p.thing)) as any_ from placed p join media m on m.thing = p.thing join file f on f.hash = m.file
    where p.place = thing_ and x in ('file', case split_part(f.type, '/', 1) when 'audio' then 'sound' else split_part(f.type, '/', 1) end)) s where not s.any_)
$$;

grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;
