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
  primary key (thing, act, stand, who, reach)
);
create index may_who on may (who);
create index may_act on may (act);

-- A view that depends on nothing yet; `stands_again` replaces it.
create view stands as select null::text collate "C" as stand, null::bigint as who, null::bigint as person where false;

create function stands_again() returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare body text;
begin
  select string_agg(format('select %L::text collate "C" as stand, x.%I as who, x.%I as person from %s x%s',
      s.name, s.who_col, s.person_col, s.tbl,
      case when s.until_col is null then '' else format(' where x.%I is null or x.%1$I > now()', s.until_col) end),
    ' union all ' order by s.name) into body from standing s;
  if body is not null then execute 'create or replace view public.stands as ' || body; end if;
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
      else exists (select 1 from public.stands s where s.stand = g.stand and s.who = g.who and s.person = person_) end);
end $$;

-- Whether `me` may do `act_` to a thing, or to what's inside it without saying which. `me` is null for
-- someone not signed in.
--
-- From the thing up through the places it shares itself with, the nearest rule decides; among rules
-- in one place, yes beats no. Rules about one person in particular are looked for first, all the way
-- up, so a ban holds in rooms that say everyone may, and an owner isn't locked out of a private one.
-- Through several places, any one is enough. Someone the author refuses is refused first.
create function can(me bigint, act_ text, thing_ bigint, inside_ boolean default false) returns boolean
language plpgsql stable parallel safe as $$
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
  up bigint[];
  u bigint;
  -- Places passed with yes said and nothing against it, and whether any was come to twice.
  passed bigint[] := '{}';
  met boolean := false;
begin
  select array_agg(m.act) into acts from public.implies m where m.also = act_;
  select h.author into author_ from public.thing h where h.id = thing_;
  if acts is null or not found then return false; end if;
  if me is not null and exists (select 1 from public.refuses r where r.who = me and r.person in (author_, thing_)
      and r.act = any (acts) and (r.until is null or r.until > now())) then
    return false;
  end if;
  loop
    t := todo[i];
    g := told[i];
    select bool_or(m.yes) filter (where m.stand = 'self'), bool_or(m.yes) filter (where m.stand <> 'self'),
        (select array_agg(p.place) from public.placed p where p.thing = t and p.shares
          and (p.plain or ((not p.held or p.actor = me) and (p.until is null or p.until > now()))))
      into personal, general, up
      from public.may m
      where m.thing = t and m.act = any (acts) and (m.until is null or m.until > now())
        and m.reach <> case when i = 1 and not inside_ then 'inside' else 'itself' end
        and case m.stand
          when 'self' then m.who = me
          when 'anyone' then true
          when 'author' then me = author_ and not inside_
          else exists (select 1 from public.stands s where s.stand = m.stand and s.who = m.who and s.person = me)
            or (m.stand = 'member' and exists (select 1 from public.includes n where n.of = m.who) and public.belongs(me, m.who))
          end;
    if personal then return true; end if;
    if personal is null then
      g := coalesce(g, general);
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
          if exists (select 1 from unnest(todo, told) d(x, y) where d.x = u and d.y is not distinct from g) then
            met := true;
          else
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
  select p.thing, p.pos, p.actor, p.shares, p.quiet from (
    select a.thing, a.pos, a.actor, a.shares, a.quiet from public.placed a where a.place = place_ and a.plain
    union all
    select b.thing, b.pos, b.actor, b.shares, b.quiet from public.placed b where b.place = place_ and not b.plain
      and (not b.held or b.actor = me) and (b.until is null or b.until > now())) p
  where (not p.shares or not exists (select 1 from public.may m where m.thing = p.thing) or public.can(me, 'see', p.thing))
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
