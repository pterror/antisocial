-- Who may do what.

-- Things that can be allowed. Anyone can add one. `fn` is the function that does it, for acts that
-- can be asked for by name (`perform`).
create table act (
  name text collate "C" primary key,
  about text,
  fn regprocedure,
  -- Not something that managing a place gives: putting words in someone's mouth.
  apart boolean not null default false
);
-- Being allowed (or refused) `act` is being allowed (or refused) `also`. Every act implies itself, and
-- the pairs that follow from others are here too, so one lookup answers.
create table implies (
  act text collate "C" not null references act on delete cascade,
  also text collate "C" not null references act on delete cascade,
  primary key (also, act)
);
create index implies_act on implies (act);
create function act_implies() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  insert into implies values (new.name, new.name) on conflict do nothing;
  if not new.apart and exists (select 1 from act where name = 'manage') then
    insert into implies values ('manage', new.name) on conflict do nothing;
  end if;
  return null;
end $$;
create trigger act_implies after insert on act for each row execute function act_implies();
create function implies_close() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  insert into implies
    select a.act, b.also from implies a, implies b where a.also = new.act and b.act = new.also
  on conflict do nothing;
  return null;
end $$;
create trigger implies_close after insert on implies for each row when (new.act <> new.also) execute function implies_close();

-- Acts a function may do in someone's name, for acts whose function this schema didn't bring.
create table act_uses (
  act text collate "C" not null references act on delete cascade,
  uses text collate "C" not null references act on delete cascade,
  primary key (act, uses)
);
create index act_uses_uses on act_uses (uses);

-- Whoever stands so to `who` may, or may not, do `act` to `thing`.
--   stand: 'self' (is who), 'anyone', 'author' (of the thing asked about), or a `standing`.
--   reach: the thing itself, what's inside it at any depth, or both.
-- Where 'anyone' and 'author' need no `who`, it is the world.
create table may (
  thing bigint not null references thing on delete cascade,
  act text collate "C" not null references act on delete cascade,
  stand text collate "C" not null,
  who bigint not null default 1 references thing on delete cascade,
  reach text not null default 'both' check (reach in ('both', 'itself', 'inside')),
  yes boolean not null default true,
  until timestamptz,
  -- Of the rules one place has about an act, the heaviest that apply decide: "everyone may, but not the muted".
  weight int not null default 0,
  primary key (thing, act, stand, who, reach)
);
create index may_who on may (who);
create index may_act on may (act);

-- Whether a person stands so to something. A branch for each `standing`, so asking one costs the same
-- however many there are.
create function stands(stand text, who_ bigint, person_ bigint) returns boolean language plpgsql stable parallel safe as $$ begin return false; end $$;

create function stands_again() returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare body text;
begin
  perform pg_advisory_xact_lock(20260103);
  select string_agg(format('if stand = %L then return exists (select 1 from %s x where x.%I = who_ and x.%I = person_%s);',
      s.name, (select format('%I.%I', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = s.tbl), s.who_col, s.person_col,
      case when s.until_col is null then '' else format(' and (x.%I is null or x.%1$I > now())', s.until_col) end), ' els' order by s.name)
    into body from standing s;
  execute format('create or replace function public.stands(stand text, who_ bigint, person_ bigint) returns boolean language plpgsql stable parallel safe as %L',
    'begin ' || body || ' end if; return false; end');
end $$;

-- Whether a person is in a group through the groups and standings it includes, to any depth.
create function belongs(person_ bigint, grp bigint) returns boolean language plpgsql stable parallel safe as $$
begin
  return exists (
    with recursive g(stand, who) as (
      select i.stand, i.who from public.includes i where i.of = grp
      union
      select i.stand, i.who from g join public.includes i on g.stand = 'member' and i.of = g.who)
    select 1 from g where
      case g.stand when 'anyone' then true when 'self' then g.who = person_
      else public.stands(g.stand, g.who, person_) end);
end $$;

-- Whether `me` may do `act_` to a thing, or to what's inside it without saying which. `me` is null for
-- someone not signed in.
--
-- From the thing up through the places it shares itself with, the nearest rule decides; among rules
-- in one place, the heaviest, and among those yes beats no. Rules about one person in particular are looked for first, all the way
-- up, so a ban holds in rooms that say everyone may, and an owner isn't locked out of a private one.
-- Through several places, any one is enough. Someone the author refuses is refused first.
-- The cost is about what it measures at, so that plans check few rows late and not many early.
create function can(me bigint, act_ text, thing_ bigint, inside_ boolean default false) returns boolean
language plpgsql stable parallel safe cost 5000 as $$
declare
  acts text[];
  author_ bigint;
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
begin
  select array_agg(m.act) into acts from public.implies m where m.also = act_;
  select h.author into author_ from public.thing h where h.id = thing_;
  if acts is null or not found then return false; end if;
  if me is not null and exists (select 1 from public.refuses f where f.who = me and f.person in (author_, thing_)
      and f.act = any (acts) and (f.until is null or f.until > now())) then
    return false;
  end if;
  loop
    t := todo[i];
    g := told[i];
    personal := null;
    general := null;
    for r in select m.yes, m.stand, m.who, m.weight from public.may m
        where m.thing = t and m.act = any (acts) and (m.until is null or m.until > now())
          and m.reach <> case when i = 1 and not inside_ then 'inside' else 'itself' end
          and (m.stand = 'self' and m.who = me or m.stand <> 'self' and g is null) loop
      if r.stand = 'self' then
        personal := r.yes or coalesce(personal, false);
      elsif general is null or r.weight > heaviest or r.weight = heaviest and r.yes and not general then
        if r.stand = 'anyone' or (r.stand = 'author' and me = author_ and not inside_) or public.stands(r.stand, r.who, me)
            or (r.stand = 'member' and exists (select 1 from public.includes n where n.of = r.who) and public.belongs(me, r.who)) then
          general := r.yes;
          heaviest := r.weight;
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
end $$;

-- The same question about many things at once: those of `things` that `can` says yes to. For lists, whose
-- things mostly share their places, so that each place is looked at once. Call it in `from`: called in a select list it runs once per row.
create function allowed(me bigint, act_ text, things bigint[], inside_ boolean default false) returns setof bigint
language plpgsql stable parallel safe cost 50000 rows 100 as $$
declare
  acts text[];
  refusing bigint[];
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
  select array_agg(r.person) into refusing from public.refuses r
    where r.who = me and r.act = any (acts) and (r.until is null or r.until > now());
  with recursive
  said as materialized (
    select m.thing, m.stand, m.who, m.reach, m.yes, m.weight::bigint * 2 + m.yes::int as says from public.may m
    where m.thing = any (nodes || 1::bigint) and m.act = any (acts) and (m.until is null or m.until > now()) and (m.stand <> 'self' or m.who = me)),
  -- Each way to stand is asked about once, however many places name it.
  holds as materialized (
    select d.stand, d.who, public.stands(d.stand, d.who, me)
        or (d.stand = 'member' and exists (select 1 from public.includes n where n.of = d.who) and public.belongs(me, d.who)) as yes
    from (select distinct s.stand, s.who from said s where s.stand not in ('self', 'anyone', 'author')) d),
  -- What each place says: of itself and of what's in it; to me in particular, in general, and to an author. The last two
  -- as weight * 2, and 1 more for yes, so that the greatest decides.
  verdict as materialized (
    select s.thing, s.reach = 'inside' as deep, s.reach = 'itself' as shallow,
      bool_or(s.yes) filter (where s.stand = 'self') as personal,
      max(s.says) filter (where s.stand not in ('self', 'author')) as general,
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
    select h.id as root, h.id as at, coalesce(h.author = me and not inside_, false) as mine,
      case when inside_ then i.personal else o.personal end as personal,
      (case when inside_ then i.general when h.author = me then greatest(o.general, o.author) else o.general end & 1) = 1 as general
    from public.thing h left join first o on o.thing = h.id left join inner_ i on i.thing = h.id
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
end $$;

-- Whose things `me` may not see, wherever they are. Null for nobody, which is almost always.
create function refusers(me bigint) returns bigint[] language sql stable parallel safe as $$
  select array_agg(r.person) from public.refuses r
  where r.who = me and (r.until is null or r.until > now())
    and r.act in (select m.act from public.implies m where m.also = 'see')
$$;

-- What `me` sees in a place they may see into. Every listing, count and unread reads this or `contents`,
-- so they agree. It is one plain query so the planner can fold it into the caller's.
create function shown(me bigint, place_ bigint)
returns table (thing bigint, pos bigint, actor bigint, shares boolean, quiet boolean) language sql stable parallel safe as $$
  -- One walk along `placed_in`, so that whoever wants the newest reads no further. Only a row that isn't plain is looked up.
  select p.thing, p.pos, p.actor, p.shares, p.quiet from public.placed p
  where p.place = place_
    and (p.plain or exists (select 1 from public.placed b where b.thing = p.thing and b.place = p.place
      and (not b.held or b.actor = me) and (b.until is null or b.until > now())))
    and (not p.shares or not exists (select 1 from public.may m where m.thing = p.thing) or public.can(me, 'see', p.thing))
    and ((select public.refusers(me)) is null
      or coalesce((select t.author from public.thing t where t.id = p.thing) <> all ((select public.refusers(me))::bigint[]), true))
$$;
create function contents(me bigint, place_ bigint)
returns table (thing bigint, pos bigint, actor bigint, shares boolean, quiet boolean) language sql stable parallel safe as $$
  select s.* from public.shown(me, place_) s where (select public.can(me, 'see', place_, true))
$$;

-- Who this transaction acts as. Set by the server only. A setting (GUC) wouldn't do: any code that runs
-- in the session could change it.
create unlogged table acting (
  pid int primary key,
  started timestamptz not null,
  person bigint,
  -- What the code now running may do in their name; null for everything they may.
  only_ text[]
) with (fillfactor = 50);

create function act_as(person_ bigint, only__ text[] default null) returns void language sql volatile
set search_path = public, pg_temp as $$
  insert into acting values (pg_backend_pid(), now(), person_, only__)
  on conflict (pid) do update set started = excluded.started, person = excluded.person, only_ = excluded.only_
$$;
create function me() returns bigint language sql stable security definer set search_path = public, pg_temp as $$
  select person from acting where pid = pg_backend_pid() and started = now()
$$;

-- Refusals carry a code, and the words are for people. AN403 not allowed, AN404 nothing there (or nothing
-- this person may know of; the two look the same), AN307 someone else decides (0001, `decided`), AN409 taken or changed since, AN410 over.
create function refuse(code text, words text) returns void language plpgsql as $$
begin raise exception using errcode = code, message = words; end $$;

create function consent(act_ text) returns bigint language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a acting;
begin
  select * into a from acting where pid = pg_backend_pid() and started = now();
  if a.person is null then perform refuse('AN403', 'nobody is signed in'); end if;
  if a.only_ is not null and not act_ = any (a.only_) then
    perform refuse('AN403', format('this was not given leave to %s for you', act_));
  end if;
  return a.person;
end $$;
-- Stops an act on what this server doesn't decide for. The server then sends it on, as a `proposal`.
create function ours(thing_ bigint) returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from decided where decider <> 1) and exists (
      with recursive up(t) as (select thing_ union select p.place from up join placed p on p.thing = up.t and p.shares
        where not exists (select 1 from decided d where d.thing = up.t))
      select 1 from up join decided d on d.thing = up.t and d.decider <> 1) then
    perform refuse('AN307', 'this is decided elsewhere');
  end if;
end $$;
-- The person acting, once it's sure they may do this.
create function need(act_ text, thing_ bigint) returns bigint language plpgsql stable security definer set search_path = public, pg_temp as $$
declare who bigint := consent(act_);
begin
  if not can(who, act_, thing_) then
    if can(who, 'see', thing_) then
      perform refuse('AN403', format('you may not %s this', act_));
    else
      perform refuse('AN404', 'there is nothing here');
    end if;
  end if;
  if act_ <> 'see' then perform ours(thing_); end if;
  return who;
end $$;
create function may_i(act_ text, thing_ bigint) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select can(me(), act_, thing_)
$$;
