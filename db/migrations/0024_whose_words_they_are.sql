-- 1. Whoever wrote something that was copied decides as well who doesn't get to see it, as if they had said it there. To
-- whoever copied it that's only about seeing it: they can still take their copy away.
create function wrote(thing_ bigint) returns bigint language sql stable parallel safe as $$ select author from public.copied where thing = thing_ $$;
-- Whether both of them are among the people of something that it's in.
create function both_there(thing_ bigint, one bigint, other bigint) returns boolean language sql stable parallel safe as $$
  select exists (select 1 from unnest(public.above(thing_)) a(id)
    where exists (select 1 from public.member m where m.of = a.id and m.person = one and (m.until is null or m.until > now()))
      and exists (select 1 from public.member m where m.of = a.id and m.person = other and (m.until is null or m.until > now())))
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
create or replace function shown(me bigint, place_ bigint)
 RETURNS TABLE(thing bigint, pos bigint, actor bigint, shares boolean, quiet boolean)
 LANGUAGE sql
 STABLE PARALLEL SAFE
AS $function$
  -- One walk along `placed_in`, so that whoever wants the newest reads no further. Only a row that isn't plain is looked up.
  select p.thing, p.pos, p.actor, p.shares, p.quiet from public.placed p
  where p.place = place_
    and (p.plain or exists (select 1 from public.placed b where b.thing = p.thing and b.place = p.place
      and (not b.held or b.actor = me) and (b.until is null or b.until > now())))
    -- What's only pointed at has rules from elsewhere. Whoever may not see it isn't told that it's here, except by whom it was put here.
    and (case when p.shares then not exists (select 1 from public.may m where m.thing = p.thing) else p.actor = me end or public.can(me, 'see', p.thing))
    and ((select public.refusers(me)) is null
      or not exists (select 1 from public.thing t where t.id = p.thing and (t.author = any ((select public.refusers(me))::bigint[]) or public.wrote(t.id) = any ((select public.refusers(me))::bigint[])))
      -- Refused by its author, but perhaps not here.
      or public.can(me, 'see', p.thing))
$function$
;

grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;
