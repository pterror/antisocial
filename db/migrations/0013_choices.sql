-- Choices that belong to people and places, each with a default that is how it was before.

-- 1. Whether a rule counts in the private parts of what it's about.
--
-- The nearest place that says something decides, so a channel for a few is closed to those who run the whole by a
-- role, and open to whoever runs it by name. `through` says otherwise for one rule: true, and it is looked for all
-- the way up, like rules about one person; false, and something nearer can shut it out, like rules about groups.
alter table may add column through boolean;
alter table may add constraint may_through check (through is not true or stand <> 'author');
comment on column may.through is 'null: true for stand ''self'', false for the rest';

-- What a place decided for everyone who runs it, now and later. Without a row each rule has its default.
create table oversight (
  place bigint primary key references thing on delete cascade,
  sees boolean not null
);
create function may_oversight() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  select sees into new.through from oversight where place = new.thing;
  return new;
end $$;
create trigger may_oversight before insert on may for each row when (new.act = 'manage' and new.yes and new.through is null and new.stand <> 'author')
  execute function may_oversight();
-- `yes_`: running this place includes seeing its private parts; no: it doesn't, for its owner either; null: only for its
-- owner. Whoever runs a place can always change its rules, so this keeps nobody out who is set on it. It shows, in `deed`.
create function oversee(place_ bigint, yes_ boolean) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('manage', place_);
begin
  perform need('rule', place_);
  if yes_ is null then delete from oversight where place = place_;
  else insert into oversight values (place_, yes_) on conflict (place) do update set sees = excluded.sees; end if;
  update may set through = yes_ where thing = place_ and act = 'manage' and yes and stand <> 'author' and through is distinct from yes_;
  insert into deed (who, did, thing, place, why) values (me, 'changed who sees private parts', place_, place_, coalesce(yes_::text, 'only the owner'));
end $$;

-- 2. Whether blocking someone also hides me from them where we both are.
alter table refuses add column shared boolean not null default true;
comment on column refuses.shared is 'Refusing `see`: also in places we share. False: they see what I say there, and only there.';

-- Whether a thing is somewhere that isn't only its author's: in a place someone else made or nobody did, or that `me` is a member of.
create function we_share(me bigint, thing_ bigint, author_ bigint) returns boolean language sql stable parallel safe as $$
  select exists (select 1 from unnest(public.above(thing_)) a(id) join public.thing t on t.id = a.id where a.id is distinct from author_
    and ((a.id <> thing_ and t.author is distinct from author_)
      or exists (select 1 from public.member m where m.of = a.id and m.person = me and (m.until is null or m.until > now()))))
$$;

-- As in 0003, with `through` and `shared`.
create or replace function can(me bigint, act_ text, thing_ bigint, inside_ boolean default false) returns boolean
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
  hidden boolean;
begin
  select array_agg(m.act) into acts from public.implies m where m.also = act_;
  select h.author into author_ from public.thing h where h.id = thing_;
  if acts is null or not found then return false; end if;
  if me is not null then
    select bool_or(f.shared) into hidden from public.refuses f where f.who = me and f.person in (author_, thing_)
      and f.act = any (acts) and (f.until is null or f.until > now());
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
        if r.stand in ('self', 'anyone') or (r.stand = 'author' and me = author_ and not inside_) or public.stands(r.stand, r.who, me)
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
end $$;

create or replace function allowed(me bigint, act_ text, things bigint[], inside_ boolean default false) returns setof bigint
language plpgsql stable parallel safe cost 50000 rows 100 as $$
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
    select m.thing, m.stand, m.who, m.reach, m.yes, coalesce(m.through, m.stand = 'self') as through, m.weight::bigint * 2 + m.yes::int as says from public.may m
    where m.thing = any (nodes || 1::bigint) and m.act = any (acts) and (m.until is null or m.until > now()) and (m.stand <> 'self' or m.who = me)),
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
  if milder is not null then
    return query select h.id from public.thing h where h.id = any (things) and (h.author = any (milder) or h.id = any (milder)) and public.can(me, act_, h.id, inside_);
  end if;
end $$;

create or replace function shown(me bigint, place_ bigint)
returns table (thing bigint, pos bigint, actor bigint, shares boolean, quiet boolean) language sql stable parallel safe as $$
  -- One walk along `placed_in`, so that whoever wants the newest reads no further. Only a row that isn't plain is looked up.
  select p.thing, p.pos, p.actor, p.shares, p.quiet from public.placed p
  where p.place = place_
    and (p.plain or exists (select 1 from public.placed b where b.thing = p.thing and b.place = p.place
      and (not b.held or b.actor = me) and (b.until is null or b.until > now())))
    and (not p.shares or not exists (select 1 from public.may m where m.thing = p.thing) or public.can(me, 'see', p.thing))
    and ((select public.refusers(me)) is null
      or coalesce((select t.author from public.thing t where t.id = p.thing) <> all ((select public.refusers(me))::bigint[]), true)
      -- Refused by its author, but perhaps not here.
      or public.can(me, 'see', p.thing))
$$;

drop function block(bigint, boolean, text[], timestamptz);
-- `acts_`: what they may not do to anything of mine. The default is what most places call blocking.
-- `shared_`: whether that hides me from them in places we share too.
create function block(who_ bigint, yes_ boolean default true, acts_ text[] default '{enter,reach}', until_ timestamptz default null, shared_ boolean default true) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('manage');
begin
  delete from refuses where person = me and who = who_;
  if yes_ then
    insert into refuses select me, who_, a, until_, shared_ from unnest(acts_) a;
    delete from follow where (person = who_ and place = me) or (person = me and place = who_);
    delete from approved where (person = me and who = who_) or (person = who_ and who = me);
  end if;
end $$;
update act set fn = 'block(bigint, boolean, text[], timestamptz, boolean)' where name = 'block';

-- 3. How long what something was before is kept, by place. The nearest place that says so decides, and among several
-- as near, the longest. Without any it's kept.
create table keeping (
  -- Stays when the place goes: it's about what was removed too.
  place bigint not null,
  what text not null check (what in ('changed', 'removed')),
  -- From the change, or the removal.
  lasts interval not null check (lasts >= '0'),
  primary key (place, what)
);
create function keep_for(place_ bigint, what_ text, lasts_ interval default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('rule', place_);
begin
  if lasts_ is null then delete from keeping where place = place_ and what = what_;
  else insert into keeping values (place_, what_, lasts_) on conflict (place, what) do update set lasts = excluded.lasts; end if;
  insert into deed (who, did, thing, place, why) values (me, 'changed how long it keeps what is ' || what_, place_, place_, lasts_::text);
end $$;

-- Where something was, and whose, once it's gone: for `keeping`, and for its author to erase.
create table gone (
  thing bigint primary key,
  author bigint,
  places bigint[] not null,
  at timestamptz not null default now()
);
create index gone_author on gone (author) where author is not null;
create function thing_goes() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into gone values (old.id, old.author, array(select place from placed where thing = old.id and shares)) on conflict do nothing;
  return old;
end $$;
create trigger thing_goes before delete on thing for each row execute function thing_goes();

create function kept_for(thing_ bigint, what_ text) returns interval language plpgsql stable set search_path = public, pg_temp as $$
declare at_ bigint[] := array[thing_]; seen_ bigint[] := '{}'; out_ interval;
begin
  while at_ is not null loop
    select max(k.lasts) into out_ from keeping k where k.place = any (at_) and k.what = what_;
    if out_ is not null then return out_; end if;
    seen_ := seen_ || at_;
    select array_agg(distinct x) into at_ from (
      select p.place from placed p where p.thing = any (at_) and p.shares union select unnest(g.places) from gone g where g.thing = any (at_)) u(x) where x <> all (seen_);
  end loop;
  return coalesce((select lasts from keeping where place = 1 and what = what_), 'infinity');
end $$;

create table swept (one boolean primary key default true check (one), upto bigint not null);
insert into swept values (true, 0);
-- Deletes what has been kept for long enough, looking at the next `up_to` rows of `history`. True once it has been
-- through all of them. The server calls it every so often; how long a round takes is how much longer than asked something
-- can last.
create function forget_old(up_to int default 1000) returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare from_ bigint; last_ bigint; n int;
begin
  if not exists (select 1 from keeping where lasts < 'infinity') then return true; end if;
  select upto into from_ from swept for update;
  with next as materialized (select h.id, h.thing, h.at, h.op, g.at as gone from history h left join gone g on g.thing = h.thing where h.id > from_ order by h.id limit up_to),
    -- Once for each thing.
    things as materialized (select x.thing, kept_for(x.thing, 'changed') as changed, case when x.gone is not null then kept_for(x.thing, 'removed') end as removed
      from (select distinct thing, gone from next) x),
    old as (delete from history h using next x, things t where h.id = x.id and t.thing is not distinct from x.thing
      and case when x.gone is not null and x.op = 'delete' then x.gone + t.removed < now()
        else x.at + t.changed < now() or x.gone + t.removed < now() end),
    -- Why something was removed can say what it was.
    why as (update deed d set why = null from things t join gone g on g.thing = t.thing where d.thing = t.thing and d.did = 'removed' and d.why is not null and g.at + t.removed < now())
    select max(id), count(*) into last_, n from next;
  update swept set upto = case when n < up_to then 0 else last_ end;
  return n < up_to;
end $$;

-- 4. What becomes of someone's words.

-- Whether something of others would go with it: things in it, or members.
create function has_others(thing_ bigint, me bigint) returns boolean language plpgsql stable set search_path = public, pg_temp as $$
declare all_ bigint[] := array[thing_]; next_ bigint[] := all_;
begin
  loop
    if exists (select 1 from thing where id = any (next_) and id <> thing_ and author is distinct from me)
      or exists (select 1 from member where of = any (next_) and person <> me)
      or exists (select 1 from holds where thing = any (next_) and holder <> me)
      or exists (select 1 from amount where unit = any (next_))
      or exists (select 1 from passed where unit = any (next_)) then return true; end if;
    select array_agg(distinct p.thing) into next_ from placed p where p.place = any (next_) and p.shares and p.thing <> all (all_);
    if next_ is null then return false; end if;
    all_ := all_ || next_;
  end loop;
end $$;

-- Whether something is, or was before it was removed, in a place at any depth.
create function was_in(thing_ bigint, place_ bigint) returns boolean language sql stable set search_path = public, pg_temp as $$
  with recursive up(id) as (select thing_ union select x.place from up, lateral (
    select p.place from placed p where p.thing = up.id and p.shares union all select unnest(g.places) from gone g where g.thing = up.id) x)
  select exists (select 1 from up where id = place_ and id <> thing_)
$$;
-- What of someone's `remove_mine` is about, and whether others have something in it. Channels, roles and the like are
-- how a place is set up: they are only somebody's own where nobody else is.
create function written_by(person_ bigint, place_ bigint, up_to_ int) returns table (thing bigint, others boolean) language sql stable set search_path = public, pg_temp as $$
  select t.id, o.others from thing t
    cross join lateral (select exists (select 1 from role r where r.thing = t.id) or exists (select 1 from is_a i join kind k on k.id = i.kind where i.thing = t.id and k.holds) as setup) s
    cross join lateral (select has_others(t.id, person_) as others) o
  where t.author = person_ and (place_ is null or was_in(t.id, place_))
    and case when s.setup then not o.others and not exists (select 1 from unnest(above(t.id)) a(id) join thing h on h.id = a.id
        where a.id not in (t.id, person_) and (h.author is distinct from person_ or has_others(a.id, person_)))
      else not o.others or exists (select 1 from is_a i join kind k on k.id = i.kind where i.thing = t.id and not k.holds) end
  limit up_to_
$$;

-- Removes and erases what I wrote, in one place or everywhere, and what I removed there before. A post with others'
-- replies in it stays as an empty one. Returns how many it dealt with: with `up_to_`, call it until that's 0.
create function remove_mine(place_ bigint default null, up_to_ int default null) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('remove_mine'); doomed bigint[]; more bigint[]; emptied bigint[]; before bigint[]; k record;
begin
  select array_agg(w.thing) filter (where not w.others), array_agg(w.thing) filter (where w.others) into doomed, emptied from written_by(me, place_, up_to_) w;
  more := doomed;
  while more is not null loop
    select array_agg(distinct p.thing) into more from placed p where p.place = any (more) and p.shares and p.thing <> all (doomed)
      and not exists (select 1 from placed q where q.thing = p.thing and q.shares and q.place <> all (doomed));
    doomed := doomed || more;
  end loop;
  delete from thing where id = any (doomed);
  for k in select distinct x.tbl from is_a i join kind x on x.id = i.kind where i.thing = any (emptied) and not x.holds loop
    execute format('delete from %s where thing = any ($1)', k.tbl) using emptied;
  end loop;
  delete from sealed where thing = any (emptied);
  select array_agg(g.thing) into before from (select x.thing from gone x where x.author = me and (place_ is null or was_in(x.thing, place_)) limit up_to_) g;
  delete from history where thing = any (doomed || emptied || before);
  update deed set why = null where thing = any (doomed || emptied || before) and why is not null;
  update gone set author = null where thing = any (doomed || before);
  return coalesce(cardinality(doomed), 0) + coalesce(cardinality(emptied), 0) + (select count(*) from unnest(before) b where b <> all (coalesce(doomed, '{}')));
end $$;

-- Takes away everything there is about something and leaves the bare row, for what must go on adding up.
create function strip(thing_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare c record;
begin
  for c in select k.conrelid::regclass as tbl, a.attname as col, k.confdeltype as how from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
      where k.contype = 'f' and k.confrelid = 'public.thing'::regclass and k.confdeltype in ('c', 'n') loop
    if c.how = 'c' then execute format('delete from %s where %I = $1', c.tbl, c.col) using thing_;
    else execute format('update %s set %I = null where %2$I = $1', c.tbl, c.col) using thing_; end if;
  end loop;
  update thing set key = gen_random_uuid(), made_at = 'epoch', dated = null where id = thing_;
end $$;

-- The end of who I am here. `words_stay_`: what I wrote stays with nobody's name to it, or it is all removed and erased. Neither can be undone.
-- Others' words on my page stay in either case. What I have goes with me: give it away first.
create function delete_me(words_stay_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('delete_me'); page bigint; r record;
begin
  if words_stay_ then
    update placed p set actor = null from thing t where t.author = me and p.thing = t.id and p.actor = me;
  else perform remove_mine(); end if;
  if exists (select 1 from placed where place = me and shares) then
    insert into thing (author) values (null) returning id into page;
    insert into may (thing, act, stand, who, reach, yes, until, weight) select page, act, stand, who, reach, yes, until, weight from may where thing = me and stand = 'anyone';
    update placed set place = page where place = me and shares;
  end if;
  delete from holds where holder = me;
  select role::regrole::text as role into r from maker_role where person = me;
  if found then execute format('alter role %s nologin', r.role); end if;
  if exists (select 1 from passed where me in ("from", "to")) or exists (select 1 from amount where holder = me) then
    perform strip(me);
  else delete from thing where id = me; end if;
  delete from history where thing = me;
  delete from gone where thing = me;
  update gone set author = null where author = me;
  delete from deed where thing = me;
  update deed set who = null where who = me;
end $$;

insert into act (name, about, apart) values ('present', 'appear as it', false), ('expel', 'send people away', false);
insert into implies values ('moderate', 'expel') on conflict do nothing;
insert into act (name, fn, apart) values ('oversee', 'oversee(bigint, boolean)', false), ('keep_for', 'keep_for(bigint, text, interval)', false),
  ('remove_mine', 'remove_mine(bigint, int)', true), ('delete_me', 'delete_me(boolean)', true);
