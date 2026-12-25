-- What building a server on this turned up: things that were wrong, slow or not said.

-- 1. Finding rows.

-- As in 0012. A key in a list of things is looked up as one, by its index, and one that nothing has is refused there too.
create or replace function call_of(fn oid, called text, inout args jsonb, out names text, out source text, out given bigint[]) returns record language plpgsql stable set search_path = public, pg_temp as $$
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
        args := jsonb_set(args, array[k.key], (select jsonb_agg(case when e.key is null then e.v when t.id is null then 'null' else to_jsonb(t.id) end order by e.n)
          from (select v, n, case when v #>> '{}' ~ '^[0-9a-f]{8}-' then (v #>> '{}')::uuid end as key from jsonb_array_elements(k.value) with ordinality x(v, n)) e
            left join thing t on t.key = e.key));
        if jsonb_path_exists(args -> k.key, '$[*] ? (@ == null)') then perform refuse('AN404', 'there is nothing here'); end if;
      end if;
      given := given || array(select (e #>> '{}')::numeric::bigint from jsonb_array_elements(args -> k.key) e where jsonb_typeof(e) = 'number');
    end if;
    names := names || format(', %I => r.%I', k.name, k.key);
    cols := cols || format(', %I %s', k.key, format_type(k.type, null));
  end loop;
  names := substr(names, 3);
  source := case when names = '' then '' else format('jsonb_to_record($1) as r(%s)', substr(cols, 3)) end;
end $$;

-- As in 0012, and two copies of one request at the same moment get the same answer.
create or replace function perform_as(person_ bigint, act_ text, args_ jsonb default '{}'::jsonb, request_ uuid default NULL::uuid) returns jsonb language plpgsql security definer set search_path = public, pg_temp set enable_seqscan = off set enable_hashjoin = off set enable_mergejoin = off as $$
declare p record; c record; sql text; out_ jsonb; d done;
begin
  if request_ is not null then
    -- A copy of it that is being done at this moment is waited for, so that this one finds its answer.
    perform pg_advisory_xact_lock(uuid_hash_extended(request_, 20260117));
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

-- By when a row ends, for whoever looks for what has ended since.
create function ends_by(tbl regclass, col name) returns void language plpgsql set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0] where i.indrelid = tbl and i.indisvalid and a.attname = col) then
    execute format('create index on %s (%I) where %2$I is not null', tbl, col);
  end if;
end $$;
do $$ declare t record; begin
  perform ends_by(x, 'until') from unnest('{may,refuses,mute,hears,invites_paused,invite}'::regclass[]) x;
  for t in select tbl, until_col from standing where until_col is not null loop perform ends_by(t.tbl, t.until_col); end loop;
end $$;
create or replace function add_standing(name_ text, tbl regclass, who_col name, person_col name, until_col name default NULL::name) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform must_own(tbl);
  if name_ in ('self', 'anyone', 'author') then perform refuse('AN409', 'that name is taken'); end if;
  perform ensure_index(tbl, array[who_col, person_col]);
  if until_col is not null then perform ends_by(tbl, until_col); end if;
  insert into standing values (name_, tbl, who_col, person_col, until_col);
  perform stands_again();
end $$;

-- 2. What a server has to know of what somebody else made, said in the schema and not guessed.

-- Columns that hold things and aren't foreign keys: someone's name for what they did once stays when they're gone, and Postgres
-- has no foreign keys for lists.
create table points_at (tbl regclass not null, col name not null, primary key (tbl, col));
insert into points_at select t::regclass, c from (values ('thing', 'id'), ('placed', 'actor'), ('said_edit', 'actor'), ('notice', 'actor'), ('notice', 'item'), ('history', 'thing'), ('history', 'actor'),
  ('deed', 'who'), ('deed', 'thing'), ('deed', 'place'), ('exchange', 'actor'), ('member', 'actor'), ('invited', 'actor'), ('invite', 'actor'), ('pinned', 'actor'), ('epoch_key', 'actor'),
  ('between_us', 'people'), ('connection', 'person'), ('here', 'place'), ('here', 'person'), ('rank_due', 'thing'), ('filter', 'actor'), ('keeping', 'place'), ('done', 'person'),
  ('acting', 'person'), ('acting', 'given'), ('words', 'places'), ('registered', 'maker'), ('maker_role', 'person'), ('removal', 'place'), ('removal', 'page'),
  ('fade', 'thing'), ('fade_walk', 'thing'), ('gone', 'thing'), ('gone', 'author'), ('gone', 'places'), ('gone_from', 'place')) v(t, c);
-- Every column that holds things: those, and whatever points at one of them.
create view holds_things as
  with recursive k as materialized (select c.conrelid as tbl, a.attname as col, c.confrelid as at, b.attname as at_col
      from pg_constraint c cross join unnest(c.conkey, c.confkey) x(col, at_col)
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = x.col join pg_attribute b on b.attrelid = c.confrelid and b.attnum = x.at_col
      where c.contype = 'f'),
  h(tbl, col) as (select tbl::oid, col from points_at union select k.tbl, k.col from h join k on k.at = h.tbl and k.at_col = h.col)
  select tbl::regclass as tbl, col from h;
-- For a maker: this column of a table of mine holds things. A single one becomes a foreign key and goes with what it points at; a list is only known to be one.
create function holds_thing(tbl regclass, col name) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare type_ oid := (select a.atttypid from pg_attribute a where a.attrelid = tbl and a.attname = col and a.attnum > 0 and not a.attisdropped);
begin
  perform must_own(tbl);
  if type_ = 'int8'::regtype then perform points(tbl, col);
  elsif type_ = 'int8[]'::regtype then insert into points_at values (tbl, col) on conflict do nothing;
  else perform refuse('AN403', format('%s.%s needs to be a bigint, or a list of them', tbl, col)); end if;
end $$;
create function forget_points() returns event_trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from points_at p using pg_event_trigger_dropped_objects() d where d.classid = 'pg_class'::regclass and d.objid = p.tbl::oid and (d.objsubid = 0 or d.object_type = 'table column' and d.address_names[3] = p.col);
end $$;
create event trigger forget_points on sql_drop when tag in ('DROP TABLE', 'ALTER TABLE', 'DROP SCHEMA', 'DROP OWNED') execute function forget_points();

-- Whether the number an act answers with is a thing. Null: its maker hasn't said.
alter table act add column gives boolean;
update act a set gives = p.prorettype = 'int8'::regtype and a.name not in ('add_filter', 'add_part', 'when_then', 'do_later', 'buy', 'give_it', 'issue_it') from pg_proc p where p.oid = a.fn;
drop function add_act(text, regproc, text[], text);
create or replace function add_act(name_ text, fn_ regproc, uses text[] default '{}'::text[], about_ text default null, gives_ boolean default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform must_own_fn(fn_);
  insert into act (name, about, fn, gives) values (name_, about_, fn_::oid::regprocedure, gives_) on conflict (name) do update set fn = excluded.fn, gives = excluded.gives, about = coalesce(excluded.about, act.about)
    where (select p.proowner from pg_proc p where p.oid = act.fn) = (select p.proowner from pg_proc p where p.oid = fn_::oid);
  if not found then perform refuse('AN409', 'that name is taken'); end if;
  delete from act_uses where act = name_;
  insert into act_uses select name_, u from unnest(uses) u;
end $$;

-- 3. A block is between two people.

-- Kinds that others go on using whatever they think of whoever made it: places, and what a place is set up with.
alter table kind add column shared boolean not null default false;
update kind set shared = holds or name in ('role', 'label', 'emoji', 'block');
create or replace function add_kind(tbl regclass, holds boolean default false, variadic words name[] default '{}'::name[]) returns integer language plpgsql security definer set search_path = public, pg_temp as $$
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
  insert into kind (name, tbl, holds, words, made_by, shared) values (name_, tbl, holds, expr, owner_, holds) returning id into id_;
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

create function shared_kind(tbl regclass, yes boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform must_own(tbl);
  update kind k set shared = yes where k.tbl = shared_kind.tbl;
end $$;
-- Whether a thing is such a one and in a place with members, or one itself. A page has none, and a list only its keeper.
create function is_shared(thing_ bigint) returns boolean language sql stable parallel safe as $$
  select exists (select 1 from public.is_a i join public.kind k on k.id = i.kind where i.thing = thing_ and k.shared)
    and exists (select 1 from unnest(public.above(thing_)) a(id) where exists (select 1 from public.member m where m.of = a.id)
      and not exists (select 1 from public.list l where l.thing = a.id))
$$;
create or replace function can(me bigint, act_ text, thing_ bigint, inside_ boolean default false) returns boolean language plpgsql stable parallel safe cost 5000 as $$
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

create or replace function allowed(me bigint, act_ text, things bigint[], inside_ boolean default false) returns setof bigint language plpgsql stable parallel safe cost 50000 rows 100 as $$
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
  -- Refused by its author, but perhaps not here, or it's a place.
  if refusing is not null then
    return query select h.id from public.thing h where h.id = any (things) and (h.author = any (refusing) or h.id = any (refusing))
      and (h.author = any (milder) or h.id = any (milder) or public.is_shared(h.id)) and public.can(me, act_, h.id, inside_);
  end if;
end $$;

-- 4. What may not be seen isn't pointed at.

-- As in 0015.
create or replace function shown(me bigint, place_ bigint) returns table(thing bigint, pos bigint, actor bigint, shares boolean, quiet boolean) language sql stable parallel safe as $$
  -- One walk along `placed_in`, so that whoever wants the newest reads no further. Only a row that isn't plain is looked up.
  select p.thing, p.pos, p.actor, p.shares, p.quiet from public.placed p
  where p.place = place_
    and (p.plain or exists (select 1 from public.placed b where b.thing = p.thing and b.place = p.place
      and (not b.held or b.actor = me) and (b.until is null or b.until > now())))
    -- What's only pointed at has rules from elsewhere. Whoever may not see it isn't told that it's here, except by whom it was put here.
    and (case when p.shares then not exists (select 1 from public.may m where m.thing = p.thing) else p.actor = me end or public.can(me, 'see', p.thing))
    and ((select public.refusers(me)) is null
      or coalesce((select t.author from public.thing t where t.id = p.thing) <> all ((select public.refusers(me))::bigint[]), true)
      -- Refused by its author, but perhaps not here.
      or public.can(me, 'see', p.thing))
$$;

-- Of what these things point at (each `from_` at the `to_` beside it), what isn't plain to everyone who sees them, and whether
-- `me` may see that. Plain are people, who are named by what they said or were called to, and what a place is set up with, and
-- whatever is in every place the thing is in, without rules of its own.
create function pointed_at(me bigint, from_ bigint[], to_ bigint[]) returns table("from" bigint, "to" bigint, may boolean) language sql stable parallel safe rows 10 as $$
  with x as materialized (
    select distinct f, t from unnest(from_, to_) u(f, t) where f <> t
      and not exists (select 1 from public.may m where m.thing = t and m.stand = 'self' and m.who = t and m.act = 'manage' and m.yes)
      and not exists (select 1 from public.is_a i join public.kind k on k.id = i.kind where i.thing = t and (k.shared and not k.holds or k.name = 'media'))
      and (exists (select 1 from public.may m where m.thing = t) or not exists (select 1 from public.placed p where p.thing = f and p.shares)
        or exists (select 1 from public.placed p where p.thing = f and p.shares
          and not exists (select 1 from public.placed q where q.thing = t and q.place = p.place and q.shares and q.plain)))),
  s as materialized (select a from public.allowed(me, 'see', array(select t from x)) a)
  select x.f, x.t, x.t in (select a from s) from x
$$;

-- 5. Whoever says "nobody may notice me" means it.
create or replace function allow(thing_ bigint, act_ text, stand_ text, who_ bigint default 1, yes_ boolean default true, reach_ text default 'both'::text, until_ timestamptz default NULL, weight_ integer default 0) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('rule', thing_);
  if not is_everyones(thing_) then perform need(act_, thing_); end if;
  -- The latest word on something is what holds. With one about the thing and one about it with what's in it both there, yes
  -- would win over no, whichever came last.
  if reach_ = 'both' then
    delete from may where thing = thing_ and act = act_ and stand = stand_ and who = who_ and reach <> 'both';
  else
    update may set reach = case reach_ when 'inside' then 'itself' else 'inside' end where thing = thing_ and act = act_ and stand = stand_ and who = who_ and reach = 'both'
      and not exists (select 1 from may o where o.thing = thing_ and o.act = act_ and o.stand = stand_ and o.who = who_ and o.reach not in ('both', reach_));
    delete from may where thing = thing_ and act = act_ and stand = stand_ and who = who_ and reach = 'both';
  end if;
  insert into may (thing, act, stand, who, reach, yes, until, weight) values (thing_, act_, stand_, who_, reach_, yes_, until_, weight_)
    on conflict (thing, act, stand, who, reach) do update set yes = excluded.yes, until = excluded.until, weight = excluded.weight;
  insert into deed (who, did, thing, place, why) values (me(), case when yes_ then 'allowed' else 'refused' end, who_, thing_, act_);
  perform still_run(thing_);
end $$;

-- Said before now, it had no effect.
delete from may a using may b where a.act = 'notice' and a.reach = 'itself' and a.yes and a.until is null and b.thing = a.thing and b.act = a.act and b.stand = a.stand and b.who = a.who and b.reach = 'both' and not b.yes;

-- 6. Keys never change, also when someone is gone and only what they exchanged stays.
create or replace function go_on_removing(id_ bigint, till timestamptz, up_to integer default NULL::integer) returns integer language plpgsql security definer set search_path = public, pg_temp as $$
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
          -- Its key stays as well: whoever wrote it down finds nothing under it, and it never means anything else.
          update thing set made_at = 'epoch', dated = null, author = null where id = r.person;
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

create function keys_stay() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin perform refuse('AN403', 'a key never changes'); end $$;
create trigger keys_stay before update of key on thing for each row when (new.key is distinct from old.key) execute function keys_stay();

-- 7. Plans.

-- The steps up from a thing, `offset 0` so that each is looked up: a join may go through all placements there are.
create or replace function is_attended(thing_ bigint, place_ bigint default NULL::bigint) returns boolean language plpgsql stable set search_path = public, pg_temp set enable_seqscan = off as $$
begin
  return exists (with recursive up(id) as (values (thing_), (place_), (1::bigint) union select p.place from up, lateral (select x.place from placed x where x.thing = up.id and x.shares offset 0) p)
    select 1 from up where (select true from attended a where a.place = up.id limit 1));
end $$;

create or replace function ours(thing_ bigint) returns void language plpgsql stable security definer set search_path = public, pg_temp set enable_seqscan = off as $$
begin
  if exists (
      with recursive up(t) as (select thing_ union select p.place from up, lateral (select x.place from placed x where x.thing = up.t and x.shares offset 0) p
        where (select true from decided d where d.thing = up.t limit 1) is null)
      select 1 from up where (select true from decided d where d.thing = up.t and d.decider <> 1 limit 1)) then
    perform refuse('AN307', 'this is decided elsewhere');
  end if;
end $$;

create or replace function above(thing_ bigint) returns bigint[] language plpgsql stable parallel safe as $$
begin
  return (with recursive up(id) as (select thing_ union select p.place from up, lateral (select x.place from public.placed x where x.thing = up.id and x.shares offset 0) p) select array_agg(id) from up);
end $$;

-- A connection keeps the plans it made, also those from when a table had ten rows and reading all of it was quickest, until the
-- next automatic analyze. Everything on the way of an act or a permission looks up a few rows by an index, so it's told to: in a
-- world that grew from nothing to 6,000 things, `can` took 1.6 ms before and 0.4 ms after. Hash and merge joins read a whole index likewise.
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('can', 'allowed', 'is_attended', 'ours', 'wants', 'rank_again', 'rank_of') loop
    execute format('alter function %s set enable_seqscan = off set enable_hashjoin = off set enable_mergejoin = off', f);
  end loop;
end $$;

grant execute on function add_act(text, regproc, text[], text, boolean), holds_thing(regclass, name), shared_kind(regclass, boolean) to maker;
grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;
