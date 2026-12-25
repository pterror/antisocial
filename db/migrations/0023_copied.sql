-- Copying, as one act: a page, a channel, a whole community; as an empty preset or with its history. What comes along is
-- said by a list of picks, and it's done in portions.

-- What goes along with a copy is what `travels` has as copied, whatever kind or fact that is.
alter table travels add column needs text not null default 'see' references act on delete cascade, add column inside boolean not null default false;
comment on column travels.needs is 'what one must be allowed on the thing to copy these rows about it';
comment on column travels.inside is 'a row means nothing without what it points at in the same copy';
insert into travels (tbl, about, shown, copied, needs, inside) values
  ('role', 'thing', false, true, 'members', false), ('label', 'thing', false, true, 'see', false), ('emoji', 'thing', false, true, 'see', true),
  ('may', 'thing', false, true, 'members', false), ('includes', 'of', false, true, 'members', false), ('filter', 'place', false, true, 'rule', false),
  ('pinned', 'place', false, true, 'see', true), ('starts_with', 'place', false, true, 'see', true), ('asks', 'place', false, true, 'see', true),
  ('welcome', 'place', false, true, 'see', false), ('guideline', 'place', false, true, 'see', false), ('ranks_by', 'place', false, true, 'see', false),
  ('sheet', 'place', false, true, 'see', false), ('keeping', 'place', false, true, 'see', false)
  on conflict (tbl) do update set copied = true, needs = excluded.needs, inside = excluded.inside;
update travels set copied = true where tbl in ('labeled'::regclass, 'forwarded'::regclass);
-- There's one of each of these. Any other kind is copied unless its maker says otherwise (`travels`).
insert into travels (tbl, about, shown, copied) values ('offer', 'thing', false, false), ('profile', 'thing', false, false), ('between_us', 'thing', false, false)
  on conflict (tbl) do update set copied = false;
create view goes_along as
  select t.tbl, t.about, t.needs, t.inside, short_name(t.tbl) as name, k.id as kind from travels t left join kind k on k.tbl = t.tbl where t.copied
  union all select k.tbl, 'thing', 'see', false, short_name(k.tbl), k.id from kind k where k.name <> 'said' and not exists (select 1 from travels t where t.tbl = k.tbl);
create function is_copied(thing_ bigint) returns boolean language sql stable set search_path = public, pg_temp as $$
  select not is_person(thing_) and not exists (select 1 from is_a i join kind k on k.id = i.kind join travels t on t.tbl = k.tbl where i.thing = thing_ and not t.copied)
    -- Words that only those with a key can read are nothing without it.
    and not exists (select 1 from sealed s where s.thing = thing_)
$$;

create table copying (
  id bigint primary key generated always as identity,
  key uuid not null unique,
  actor bigint not null references thing on delete cascade,
  what bigint references thing on delete set null,
  into_place boolean not null,
  place bigint references thing on delete set null,
  name text,
  rank text,
  pick jsonb not null,
  only_ask boolean not null,
  at text not null default 'finding' check (at in ('finding', 'looking', 'asked', 'making', 'kinds', 'facts', 'placing', 'clearing', 'done', 'undoing')),
  after bigint not null default 0,
  root bigint,
  found bigint not null default 1,
  made bigint not null default 0,
  tables jsonb,
  since timestamptz not null default now()
);
comment on table copying is 'copies being made, those only asked about, and for a day those that are done';
comment on column copying.key is 'the key of what is made, from the start';
comment on column copying.after is 'how far the current step is';
create index copying_actor on copying (actor);
create index copying_what on copying (what);
create index copying_place on copying (place);
create table copying_of (
  job bigint not null references copying on delete cascade,
  n bigint not null generated always as identity,
  old bigint references thing on delete set null,
  new bigint,
  -- How far what's in it was gone through, to find it and to put it in the copy.
  upto bigint not null default -9223372036854775808,
  walked boolean not null default false,
  laid bigint not null default -9223372036854775808,
  -- Which picks name something it is or is in, and which speak about it.
  inner_ int[] not null default '{}',
  picks int[] not null default '{}',
  closed boolean not null default false,
  primary key (job, n),
  unique (job, old)
);
create index copying_of_old on copying_of (old);
create index copying_of_left on copying_of (job, n) where not walked;
create index copying_of_closed on copying_of (job) where closed;
create table copying_lacks (
  job bigint not null references copying on delete cascade,
  fact text not null,
  needs bigint references thing on delete cascade,
  opens boolean not null,
  thing bigint references thing on delete set null,
  n bigint not null,
  unique nulls not distinct (job, fact, needs, opens)
);
comment on table copying_lacks is 'what is left behind because what it needs is';
comment on column copying_lacks.needs is 'null where the copier may not see it';
comment on column copying_lacks.opens is 'without it, more people may see or do something in the copy than in what was copied';
comment on column copying_lacks.thing is 'one it is said about';
create index copying_lacks_needs on copying_lacks (needs);
create index copying_lacks_thing on copying_lacks (thing);
alter table copying replica identity full;
alter table copying_lacks replica identity full;
insert into points_at values ('copying', 'root'), ('copying_of', 'new') on conflict do nothing;

-- Keys of things in a pick, as numbers.
create function numbered(v jsonb) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select case jsonb_typeof(v)
    when 'array' then coalesce((select jsonb_agg(numbered(e) order by n) from jsonb_array_elements(v) with ordinality x(e, n)), '[]')
    when 'object' then coalesce((select jsonb_object_agg(k, numbered(e)) from jsonb_each(v) x(k, e)), '{}')
    when 'string' then case when v #>> '{}' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      then coalesce((select to_jsonb(id) from thing where key = (v #>> '{}')::uuid), 'null') else v end
    else v end
$$;
-- What was asked for, made sure of. Null is what a copy of one thing is without saying: all of it, but not who may what.
create function read_pick(pick_ jsonb) returns jsonb language plpgsql stable set search_path = public, pg_temp as $$
declare p jsonb; out_ jsonb := '[]'; k text; n int := 0;
begin
  if pick_ is null then
    pick_ := '[{"yes": false, "kinds": ["role"]}, {"yes": false, "facts": ["may", "includes", "filter", "keeping"]}]';
  end if;
  if jsonb_typeof(pick_) <> 'array' then perform refuse('AN400', '"pick" is a list'); end if;
  for p in select * from jsonb_array_elements(pick_) loop
    n := n + 1;
    if jsonb_typeof(p) <> 'object' then perform refuse('AN400', 'a pick is an object'); end if;
    for k in select jsonb_object_keys(p) loop
      if k not in ('yes', 'in', 'things', 'kinds', 'facts', 'fits', 'by', 'since', 'until') then perform refuse('AN400', format('a pick has no "%s"', k)); end if;
      if k in ('in', 'things', 'kinds', 'facts', 'by') and jsonb_typeof(p -> k) <> 'array' or k = 'fits' and jsonb_typeof(p -> k) <> 'object' or k = 'yes' and jsonb_typeof(p -> k) <> 'boolean' then
        perform refuse('AN400', format('"%s" in a pick is something else', k));
      end if;
    end loop;
    for k in select jsonb_array_elements_text(p -> 'kinds') loop
      if not exists (select 1 from kind where name = k) then perform refuse('AN404', format('there is no kind "%s"', k)); end if;
    end loop;
    for k in select jsonb_array_elements_text(p -> 'facts') loop
      if k not in ('said', 'refers', 'placed', 'part') and not exists (select 1 from goes_along where name = k) then perform refuse('AN404', format('"%s" does not go along with a copy', k)); end if;
    end loop;
    begin
      perform (p ->> 'since')::timestamptz, (p ->> 'until')::timestamptz;
    exception when others then perform refuse('AN400', 'a pick has a time that is none'); end;
    out_ := out_ || jsonb_build_array(numbered(p) || jsonb_build_object('n', n, 'yes', coalesce(p -> 'yes', 'true')));
  end loop;
  return out_;
end $$;
-- Which picks speak about a thing or what's said about it, and whether it comes itself: what the last of them says.
create function picked(pick jsonb, thing_ bigint, around int[], out inner_ int[], out picks int[], out yes boolean) language plpgsql stable set search_path = public, pg_temp as $$
declare p jsonb; t record; kinds_ text[];
begin
  inner_ := '{}'; picks := '{}'; yes := true;
  if pick = '[]' then return; end if;
  select case when c.thing is null then h.author else c.author end as author, coalesce(h.dated, c.made_at, h.made_at) as at into t
    from thing h left join copied c on c.thing = h.id where h.id = thing_;
  kinds_ := array(select k.name from is_a i join kind k on k.id = i.kind where i.thing = thing_);
  for p in select * from jsonb_array_elements(pick) loop
    if p ? 'in' then
      if (p ->> 'n')::int = any (around) or p -> 'in' @> to_jsonb(thing_) then inner_ := inner_ || (p ->> 'n')::int; else continue; end if;
    end if;
    continue when p ? 'things' and not p -> 'things' @> to_jsonb(thing_) or p ? 'kinds' and not p -> 'kinds' ?| kinds_ or p ? 'by' and (p -> 'by' @> to_jsonb(t.author)) is not true
      or t.at < (p ->> 'since')::timestamptz or t.at >= (p ->> 'until')::timestamptz;
    if p ? 'facts' then picks := picks || (p ->> 'n')::int;
    elsif not p ? 'fits' or exists (select 1 from rows_of(array[thing_]) r where (not p ? 'kinds' or p -> 'kinds' ? r.kind) and r.row_ @> (p -> 'fits')) then
      yes := (p ->> 'yes')::boolean;
    end if;
  end loop;
end $$;
-- Whether a row comes: `which` has the picks about its table.
create function takes(which jsonb, picks int[], row_ jsonb) returns boolean language sql stable as $$
  select coalesce((select (p ->> 'yes')::boolean from jsonb_array_elements(which) p where (p ->> 'n')::int = any (picks) and (not p ? 'fits' or row_ @> (p -> 'fits'))
    order by (p ->> 'n')::int desc limit 1), true)
$$;

-- What something that points at `v` points at in the copy: its copy, or the same if it's elsewhere and may be seen, or if
-- it belongs to where the copy goes. Null if it has to be left behind.
create function copied_as(job_ bigint, v bigint, inside_ boolean) returns bigint language plpgsql stable set search_path = public, pg_temp as $$
declare o copying_of; c copying; there bigint[];
begin
  select * into o from copying_of where job = job_ and old = v;
  if found then return coalesce(o.new, v); end if;
  if v = 1 then return v; end if;
  if v is null or inside_ or is_person(v) then return null; end if;
  select * into c from copying where id = job_;
  there := above(c.place);
  if c.place is null or not (v = any (there) or exists (select 1 from placed p where p.thing = v and p.shares and p.place = any (there) and p.place <> 1)) then
    -- Left out of the copy, or of what was around it; or something of one place, such as a role, elsewhere.
    if c.what is null or v = any (above(c.what)) or c.what = any (above(v))
      or exists (select 1 from is_a i join kind k on k.id = i.kind and k.shared and not k.holds and k.name <> 'block' where i.thing = v) then return null; end if;
  end if;
  return case when can(c.actor, 'see', v) then v end;
end $$;
-- The same for the keys of things in what somebody's module keeps.
create function repointed(job_ bigint, v jsonb) returns jsonb language plpgsql stable set search_path = public, pg_temp as $$
declare s text := v::text; r record;
begin
  for r in select t.key as was, n.key as now from (select distinct m[1]::uuid as key from regexp_matches(s, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') m) k
      join thing t on t.key = k.key join copying_of o on o.job = job_ and o.old = t.id join thing n on n.id = o.new loop
    s := replace(s, r.was::text, r.now::text);
  end loop;
  return s::jsonb;
end $$;

create function note_lacks(job_ bigint, fact_ text, opens_ boolean, about bigint[], needs_ bigint[]) returns void language sql set search_path = public, pg_temp as $$
  insert into copying_lacks (job, fact, needs, opens, thing, n)
    select job_, fact_, x.needs, opens_, min(x.about), count(*) from (
      select a as about, case when can((select actor from copying where id = job_), 'see', v) then v end as needs from unnest(about, needs_) u(a, v)) x group by x.needs
  on conflict (job, fact, needs, opens) do update set n = copying_lacks.n + excluded.n
$$;

-- For each table that goes along: how its rows are copied, and how those are found that point at something left behind.
-- $1 job, $2 things, $3 picks about it.
create function copying_tables() returns jsonb language plpgsql stable set search_path = public, pg_temp as $$
declare t record; a record; cols text; vals text; joined text; must text; lacks text; out_ jsonb := '[]'; f text;
  -- Asked once: it goes through every foreign key there is.
  held jsonb := (select jsonb_agg(h.tbl::oid || '.' || h.col) from holds_things h);
begin
  for t in select v.* from goes_along v order by v.tbl loop
    cols := ''; vals := ''; joined := ''; must := ''; lacks := '';
    for a in select x.attname, x.attnotnull, held ? (x.attrelid || '.' || x.attname) and x.attname <> 'actor' as holds, x.attname = 'actor' and held ? (x.attrelid || '.' || x.attname) as actor, x.atttypid = 'bigint[]'::regtype as many
        from pg_attribute x where x.attrelid = t.tbl and x.attnum > 0 and not x.attisdropped and x.attname <> t.about and x.attgenerated = '' and x.attidentity = '' order by x.attnum loop
      cols := cols || format(', %I', a.attname);
      if a.actor then vals := vals || ', (select c.actor from copying c where c.id = $1)';
      elsif a.holds and a.many then
        vals := vals || format(', array(select y from (select copied_as($1, v, %L) as y, n from unnest(x.%I) with ordinality u(v, n)) z where y is not null order by n)', t.inside, a.attname);
      elsif a.holds then
        vals := vals || format(', r.%I', a.attname);
        joined := joined || format(', copied_as($1, x.%1$I, %2$L) as %1$I', a.attname, t.inside);
        if a.attnotnull then must := must || format(' and r.%I is not null', a.attname); end if;
        lacks := lacks || format(' union all select x.%1$I, x.%2$I from %3$s x join copying_of m on m.job = $1 and m.old = x.%1$I where x.%1$I = any ($2) and takes($3, m.picks, to_jsonb(x)) and x.%2$I is not null
          and copied_as($1, x.%2$I, %4$L) is null and not is_person(x.%2$I)', t.about, a.attname, t.tbl, t.inside);
      else vals := vals || format(', x.%I', a.attname); end if;
    end loop;
    f := format('from %s x join copying_of m on m.job = $1 and m.old = x.%I', t.tbl, t.about);
    out_ := out_ || jsonb_build_array(jsonb_build_object('name', t.name, 'kind', t.kind, 'needs', t.needs,
      'about', format('select array(select distinct x.%1$I from %2$s x where x.%1$I = any ($1))', t.about, t.tbl),
      'copy', format('insert into %s (%I%s) select m.new%s %s%s where x.%I = any ($2) and m.new is not null and takes($3, m.picks, to_jsonb(x))%s on conflict do nothing', t.tbl, t.about, cols, vals, f,
        case when joined = '' then '' else ', lateral (select ' || substr(joined, 3) || ') r' end, t.about, must),
      'lacks', nullif(substr(lacks, 12), '')));
  end loop;
  return out_;
end $$;

-- What some of the things say and what's said about them, or only what of that would be left behind.
create function copy_rows(c copying, kinds_ boolean, dry boolean, olds bigint[]) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare t jsonb; which jsonb; about_ bigint[]; may_ bigint[]; a bigint[]; b bigint[]; r record;
begin
  for t in select x from jsonb_array_elements(c.tables) x where (jsonb_typeof(x -> 'kind') = 'number') = kinds_ loop
    if kinds_ and not exists (select 1 from is_a where thing = any (olds) and kind = (t ->> 'kind')::int) then continue; end if;
    execute t ->> 'about' into about_ using olds;
    if about_ = '{}' then continue; end if;
    which := jsonb_path_query_array(c.pick, '$[*] ? (@.facts[*] == $f)', jsonb_build_object('f', t -> 'name'));
    may_ := about_;
    if t ->> 'needs' <> 'see' then may_ := array(select allowed(c.actor, t ->> 'needs', about_)); end if;
    if t ->> 'name' = 'may' then
      -- Without these, more people come in.
      select array_agg(x.thing), array_agg(null::bigint) into a, b from may x join copying_of m on m.job = c.id and m.old = x.thing
        where x.thing = any (about_) and not x.yes and (x.until is null or x.until > now()) and copied_as(c.id, x.who, false) is not null
          and not (x.thing = any (may_) and takes(which, m.picks, to_jsonb(x)));
      if a is not null then perform note_lacks(c.id, 'may', true, a, b); end if;
    end if;
    if may_ = '{}' then continue; end if;
    if t ->> 'lacks' is not null then
      execute format('select array_agg(l.a), array_agg(l.v) from (%s) l(a, v)', t ->> 'lacks') into a, b using c.id, may_, which;
      if a is not null then perform note_lacks(c.id, t ->> 'name', false, a, b); end if;
    end if;
    if not dry then
      execute t ->> 'copy' using c.id, may_, which;
      if t ->> 'name' = 'may' then
        update copying_of m set closed = true where m.job = c.id and m.old = any (may_) and exists (select 1 from may x where x.thing = m.new and not x.yes);
      end if;
    end if;
  end loop;

  if kinds_ then
    if dry then return; end if;
    which := jsonb_path_query_array(c.pick, '$[*] ? (@.facts[*] == "said")');
    about_ := array(select m.old from copying_of m join said s on s.thing = m.old where m.job = c.id and m.old = any (olds) and takes(which, m.picks, '{}'));
    insert into said (thing, body, version) select m.new, s.body, s.version from said s join copying_of m on m.job = c.id and m.old = s.thing where s.thing = any (about_);
    insert into said_edit (thing, version, actor, at, format, edit, whole) select m.new, e.version, e.actor, e.at, e.format, e.edit, e.whole
      from said_edit e join copying_of m on m.job = c.id and m.old = e.thing where e.thing = any (about_);
    insert into text_due (thing) select m.new from text_due d join copying_of m on m.job = c.id and m.old = d.thing where d.thing = any (about_);
    return;
  end if;

  which := jsonb_path_query_array(c.pick, '$[*] ? (@.facts[*] == "refers")');
  select array_agg(x.thing) into a from refers x join copying_of m on m.job = c.id and m.old = x.thing
    where x.thing = any (olds) and x.how in ('reply', 'text') and takes(which, m.picks, to_jsonb(x)) and not exists (select 1 from copying_of o where o.job = c.id and o.old = x.target);
  if a is not null then perform note_lacks(c.id, 'refers', false, a, array_fill(null::bigint, array[cardinality(a)])); end if;
  which := jsonb_path_query_array(c.pick, '$[*] ? (@.facts[*] == "part")');
  if dry then return; end if;
  -- Another's part of a layout is theirs.
  for r in select x.place from part x where x.place = any (olds) and x.person is null group by x.place loop
    with p as materialized (select x.*, m.new, nextval(pg_get_serial_sequence('part', 'id')) as nid from part x join copying_of m on m.job = c.id and m.old = x.place
      where x.place = r.place and x.person is null and takes(which, m.picks, to_jsonb(x)))
    insert into part (id, place, within, rank, module, options, layout) overriding system value
      select p.nid, p.new, (select q.nid from p q where q.id = p.within), p.rank, p.module, repointed(c.id, p.options), p.layout from p;
  end loop;
  which := jsonb_path_query_array(c.pick, '$[*] ? (@.facts[*] == "refers")');
  insert into refers (thing, how, target, quiet)
    select m.new, x.how, coalesce(o.new, x.target), true from refers x join copying_of m on m.job = c.id and m.old = x.thing left join copying_of o on o.job = c.id and o.old = x.target
    where x.thing = any (olds) and x.how not in ('mention', 'copy', 'forward') and takes(which, m.picks, to_jsonb(x))
      and (o.new is not null or x.how not in ('reply', 'text') and can(c.actor, 'see', x.target)) on conflict do nothing;
  -- Who wrote it, and when. Not of what only makes up a place.
  insert into copied (thing, author, made_at, actor)
    select m.new, case when w.thing is null then t.author else w.author end, coalesce(w.made_at, t.made_at), c.actor
    from copying_of m join thing t on t.id = m.old left join copied w on w.thing = m.old
    where m.job = c.id and m.old = any (olds) and m.new is not null
      and exists (select 1 from is_a i join kind k on k.id = i.kind where i.thing = m.old and not k.shared and k.name <> 'named')
    on conflict do nothing;
end $$;

-- Goes on with a copy for a portion.
create function go_on_copying(id_ bigint, till timestamptz) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare c copying; olds bigint[]; ns bigint[]; bad bigint[]; n_ int; did int := 0; few int := 8; each_ int; begun boolean := false; since_ timestamptz; most interval := (till - clock_timestamp()) / 4; which jsonb; r record;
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
    if begun and clock_timestamp() > till then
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
end $$;
create function copy_failed(c copying, why text) returns void language sql set search_path = public, pg_temp as $$
  insert into notice (person, why, about) values (c.actor, 'not done: copy: ' || why, c.actor) on conflict do nothing
$$;

-- It's all there. From here on it can be seen by others, and is run by whoever copied it.
create function finish_copying(c copying) returns void language plpgsql set search_path = public, pg_temp as $$
declare r record;
begin
  for r in select o.new as thing from copying_of o join community x on x.thing = o.new where o.job = c.id
      and (select count(*) from is_a i where i.kind = (select id from kind where name = 'community') and i.thing = o.new) > 0 loop
    insert into may (thing, act, stand, who) values (r.thing, 'manage', 'self', c.actor), (r.thing, 'enter', 'member', r.thing) on conflict do nothing;
    insert into member (of, person, actor) values (r.thing, c.actor, c.actor) on conflict do nothing;
  end loop;
  if c.name is not null then insert into named values (c.root, c.name) on conflict (thing) do update set name = excluded.name; end if;
  insert into refers (thing, how, target, quiet) values (c.root, 'copy', c.what, true) on conflict do nothing;
  if c.into_place then
    begin
      if c.place is null then perform refuse('AN404', 'there is nothing here'); end if;
      perform put(c.root, c.place, true, c.rank, true);
    exception when sqlstate 'AN403' or sqlstate 'AN404' then
      -- They may not put anything there any more. It's made, and theirs.
      perform copy_failed(c, sqlerrm);
    end;
  end if;
  -- Those let in by name, or by a role they have, were others.
  insert into may (thing, act, stand, who) select o.new, 'enter', 'self', c.actor from copying_of o where o.job = c.id and o.closed and not can(c.actor, 'enter', o.new, true) on conflict do nothing;
end $$;

drop function copy_thing(bigint, bigint, text, text, uuid);
create function copy_thing(thing_ bigint, place_ bigint default null, name_ text default null, rank_ text default null, key_ uuid default uuidv7(), pick_ jsonb default null, ask_ boolean default false) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('see', thing_); job_ bigint; root_ bigint; pick jsonb := read_pick(pick_);
begin
  if thing_ = 1 or not is_copied(thing_) then perform refuse('AN400', 'this is not copied'); end if;
  if exists (select 1 from role where thing = thing_) then perform refuse('AN400', 'a role belongs to one place'); end if;
  if place_ is not null and not can(me, 'add', place_) then perform need('suggest', place_); end if;
  delete from copying where key = key_ and actor = me and at = 'asked';
  if exists (select 1 from thing where key = key_) then perform refuse('AN409', 'this was already made'); end if;
  insert into copying (key, actor, what, into_place, place, name, rank, pick, only_ask) values (key_, me, thing_, place_ is not null, place_, name_, rank_, pick, ask_)
    on conflict (key) do nothing returning id into job_;
  if job_ is null then perform refuse('AN409', 'this was already made'); end if;
  if not ask_ then
    insert into thing (key, author, dated) select key_, me, dated from thing where id = thing_ returning id into root_;
    update copying set root = root_ where id = job_;
    update acting set given = given || root_ where pid = pg_backend_pid() and only_ is not null;
  end if;
  insert into copying_of (job, old, new, inner_, picks) select job_, thing_, root_, k.inner_, k.picks from picked(pick, thing_, '{}') k;
  perform go_on_copying(job_, portion());
  return root_;
end $$;
update act set fn = 'copy_thing'::regproc::oid::regprocedure where name = 'copy';
-- Gives up a copy that isn't finished, or one that was only asked about.
create function stop_copying(key_ uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('copy'); id_ bigint;
begin
  update copying set at = 'undoing', after = 0 where key = key_ and actor = me and at not in ('clearing', 'done', 'undoing') returning id into id_;
  if id_ is null then perform refuse('AN404', 'there is nothing here'); end if;
  insert into later (at, heard) values (clock_timestamp(), jsonb_build_object('copying', id_));
end $$;
insert into act (name, about, fn, gives) values ('stop_copying', 'gives up a copy that is being made', 'stop_copying'::regproc::oid::regprocedure, false);

create or replace function run_later(up_to integer default NULL::integer)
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
      elsif l.heard ? 'removal' then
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

grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;
