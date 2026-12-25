-- What a site for notes needs: search as it's typed and at any depth, and text that costs what an edit is long.


-- Words as people type them, where the last may be only the start of one: "in quotes", -not, or.
-- Immutable, so that a search is planned for how common these words are.
create function looking_for(words_ text) returns tsquery language plpgsql immutable parallel safe set search_path = public, pg_temp set client_min_messages = warning as $$
declare whole tsquery := websearch_to_tsquery('simple', words_); cut text[]; start_ tsquery; rest tsquery;
begin
  -- What comes before the last word, and that word, unless it's said not to be there or a quote ends after it.
  cut := regexp_match(words_, '^(|.*[^[:alnum:]_])([[:alnum:]_]+)$');
  if cut is null or cut[1] ~ '(^|\s)-"?$' then return whole; end if;
  start_ := (quote_literal(lower(cut[2])) || ':*')::tsquery;
  if cut[1] = '' then return start_; end if;
  rest := websearch_to_tsquery('simple', regexp_replace(cut[1], '\sor\s+$', ' ', 'i'));
  if numnode(rest) = 0 then return whole || start_; end if;
  return whole || case when cut[1] ~* '\sor\s+$' then rest || start_ else rest && start_ end;
end $$;

-- What a text says around these words, which are between U+0002 and U+0003, or its start if they aren't in it. Pieces that
-- don't follow each other have an ellipsis between them.
create function excerpt(body_ text, words_ tsquery) returns text language sql immutable parallel safe set search_path = public, pg_temp as $$
  select ts_headline('simple', translate(body_, E'\x02\x03', ''), words_,
    format('StartSel=%s, StopSel=%s, MaxFragments=%s, MaxWords=30, MinWords=10, FragmentDelimiter=" … "', E'\x02', E'\x03', case when length(body_) > 300 then 2 else 0 end))
$$;

-- The places in places: a community's channels, a page's pages, and threads about something said there, which are in
-- the nearest place around that. `placed` has everything else among them.
create table inner_place (
  place bigint not null references thing on delete cascade,
  thing bigint not null references thing on delete cascade,
  primary key (place, thing)
);
create index inner_place_thing on inner_place (thing);

create function is_holding(thing_ bigint) returns boolean language sql stable parallel safe as $$
  select exists (select 1 from public.is_a i join public.kind k on k.id = i.kind and k.holds where i.thing = thing_)
$$;
-- Where something is shared: in what, and if that's no place but something said or made, where that is, and so on.
create function reaches(thing_ bigint) returns bigint[] language plpgsql stable parallel safe set search_path = public, pg_temp as $$
begin
  return array(with recursive up(id) as (
    select p.place from placed p where p.thing = thing_ and p.shares
    union select p.place from up, lateral (select x.place from placed x where x.thing = up.id and x.shares and not is_holding(up.id) offset 0) p)
    select id from up);
end $$;
-- Everything that's found by where this is, itself included: what's in it, unless it's a place, and so on.
create function reached_by(thing_ bigint) returns bigint[] language plpgsql stable parallel safe set search_path = public, pg_temp as $$
begin
  return array(with recursive down(id) as (
    select thing_ union select p.thing from down, lateral (select x.thing from placed x where x.place = down.id and x.shares and not is_holding(down.id) offset 0) p)
    select id from down);
end $$;
create function places_again(things bigint[]) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare t bigint; at_ bigint[];
begin
  foreach t in array things loop
    at_ := reaches(t);
    update words set places = at_ where thing = t and not (places @> at_ and places <@ at_);
    if is_holding(t) then
      delete from inner_place where thing = t and place <> all (at_);
      insert into inner_place select p, t from unnest(at_) p on conflict do nothing;
    else delete from inner_place where thing = t; end if;
  end loop;
end $$;
comment on column words.places is 'where it is shared (`reaches`), so that words and places are looked up in one index';

create or replace function placed_words() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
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
  if tg_op <> 'UPDATE' and not into_place and exists (select 1 from media where thing = x.thing) then perform note_having(x.place); end if;
  return null;
end $$;
-- What says its words puts down only the places it's directly in.
create function words_reach() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.places := reaches(new.thing);
  return new;
end $$;
create trigger words_reach before insert on words for each row execute function words_reach();
-- Something can become a place after it was put somewhere.
create function holds_now() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare t bigint;
begin
  for t in select c.thing from changed c join kind k on k.id = c.kind and k.holds loop
    if exists (select 1 from thing where id = t) then
      perform places_again(array(select t union select u from placed p, unnest(reached_by(p.thing)) u where p.place = t and p.shares));
    end if;
  end loop;
  return null;
end $$;
create trigger holds_now after insert on is_a referencing new table as changed for each statement execute function holds_now();
create trigger holds_no_more after delete on is_a referencing old table as changed for each statement execute function holds_now();
insert into inner_place select r, i.thing from (select distinct i.thing from is_a i join kind k on k.id = i.kind and k.holds) i, unnest(reaches(i.thing)) r;
select places_again(array(select distinct p.thing from placed p join words w on w.thing = p.thing where p.shares and not is_holding(p.place)
  and exists (select 1 from placed q where q.thing = p.place and q.shares)));

-- These places, and those in them at any depth.
create function within(places_ bigint[]) returns setof bigint language sql stable parallel safe rows 100 as $$
  with recursive down(id) as (select unnest(places_) union select i.thing from down d join public.inner_place i on i.place = d.id) select id from down
$$;
-- Where someone finds a thing in these places when it isn't directly in one: in something that is, at any depth.
create function found_in(me bigint, thing_ bigint, places_ bigint[], since_ timestamptz, until_ timestamptz) returns table (place bigint, pos bigint)
language sql stable parallel safe rows 1 as $$
  with recursive up(id, place, pos, far) as (
    select p.thing, p.place, p.pos, 1 from public.placed p where p.thing = thing_ and p.shares and p.plain
    union select p.thing, p.place, p.pos, u.far + 1 from up u join public.placed p on p.thing = u.place and p.shares and p.plain where not public.is_holding(u.place) and u.far < 20)
  select u.place, u.pos from up u where u.place = any (places_) and (since_ is null or u.pos >= extract(epoch from since_) * 1000000)
    and (until_ is null or u.pos < extract(epoch from until_) * 1000000) order by u.far, u.pos limit 1
$$;

-- What moves from someone's page moves with all that is found by it.
create or replace function go_on_removing(id_ bigint, till timestamp with time zone, up_to integer default NULL::integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
      perform places_again(array(select distinct u from unnest(ids) i, unnest(reached_by(i)) u));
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
end $function$
;

-- Text written together costs what an edit is long. An edit is only added to `said_edit`; `said.body`, its search and its
-- history follow when whoever merges it calls `settle_text`, a while after it was written.

alter table said_edit add column whole boolean not null default false;
comment on column said_edit.whole is 'all there was up to this version, in place of the edits it came from';
comment on column said.version is 'how many merged edits (`said_edit`) the body has taken in, or how many there were when it was replaced';
-- Texts whose edits `said.body` doesn't have yet.
create table text_due (thing bigint primary key references said on delete cascade, since timestamptz not null default now());
select points('text_due', 'thing');

-- `body_` is null where the text follows later. It's given where a filter has to read it before it counts.
create or replace function take_edit(thing_ bigint, version_ int, format_ text, edit_ bytea, body_ text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('write', thing_); last int;
begin
  select s.version into last from said s where s.thing = thing_ for no key update;
  if not found then perform refuse('AN404', 'there are no words in it'); end if;
  last := greatest(last, (select max(e.version) from said_edit e where e.thing = thing_));
  if body_ is null and is_attended(thing_) then perform refuse('AN409', 'what it says is needed here'); end if;
  if version_ <> last + 1 then perform refuse('AN409', 'someone else''s edit came first'); end if;
  insert into said_edit (thing, version, actor, format, edit) values (thing_, version_, me, format_, edit_);
  if body_ is null then insert into text_due (thing) values (thing_) on conflict do nothing;
  else
    update said set body = body_, version = version_, edited_at = now() where thing = thing_;
    delete from text_due where thing = thing_;
  end if;
end $$;

-- Writes down what a text says as of a version. `all_`, if it's given, is every edit up to it as one, and takes their place:
-- giving it whenever the edits have grown as long as the last such one keeps what's kept, and what this costs, in
-- proportion to what was written. For the server, which merges them.
create function settle_text(thing_ bigint, version_ int, body_ text, format_ text default null, all_ bytea default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare was said; last said_edit;
begin
  select * into was from said s where s.thing = thing_ for no key update;
  if not found then return; end if;
  select * into last from said_edit e where e.thing = thing_ and e.version = version_;
  if found and was.version <= version_ then
    if was.version < version_ then
      update said set body = body_, version = version_, edited_at = case when body is distinct from body_ then last.at else edited_at end where thing = thing_;
    end if;
    if all_ is not null then
      delete from said_edit where thing = thing_ and version <= version_;
      insert into said_edit (thing, version, actor, at, format, edit, whole) values (thing_, version_, last.actor, last.at, format_, all_, true);
    end if;
  end if;
  delete from text_due where thing = thing_ and not exists (select 1 from said s join said_edit e on e.thing = s.thing and e.version > s.version where s.thing = thing_);
end $$;

-- Of text that's being written, a version is remembered when as much was written since the last as it is long, or an hour
-- after it (`bound`: 'minutes a version'); of text that's replaced, always.
create function said_remembers() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare last timestamptz;
begin
  if exists (select 1 from said_edit e where e.thing = new.thing and e.version = new.version) then
    if old.body = '' or old.body = new.body then return null; end if;
    select h.at into last from history h where h.thing = new.thing and h.tbl = 'said'::regclass order by h.id desc limit 1;
    if last > now() - make_interval(mins => coalesce(limit_of(1, 'minutes a version'), 60)::int)
      and (select coalesce(sum(octet_length(e.edit)), 0) from said_edit e where e.thing = new.thing and not e.whole and e.at > last) < octet_length(old.body) then return null; end if;
  end if;
  insert into history (thing, tbl, op, actor, was) values (old.thing, 'said'::regclass, 'update',
    coalesce(me(), (select e.actor from said_edit e where e.thing = new.thing and e.version = new.version)), to_jsonb(old));
  return null;
end $$;
drop trigger history_changed on said;
create trigger history_changed after update on said for each row when (old.* is distinct from new.*) execute function said_remembers();
create or replace function edit(thing_ bigint, text_ text, mentions_ bigint[] default NULL::bigint[], tell_ boolean default true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare m bigint; place_ bigint;
begin
  perform need('write', thing_);
  -- What was written together and isn't in the body yet is replaced with the rest of it.
  perform 1 from said where thing = thing_ for no key update;
  insert into said (thing, body) values (thing_, text_) on conflict (thing) do update set body = excluded.body, edited_at = now(),
      version = greatest(said.version, (select max(e.version) from said_edit e where e.thing = said.thing)) + 1
    where said.body is distinct from excluded.body or exists (select 1 from text_due d where d.thing = said.thing);
  delete from text_due where thing = thing_;
  if mentions_ is null then return; end if;
  delete from refers where thing = thing_ and how = 'mention' and target <> all (mentions_);
  select p.place into place_ from placed p where p.thing = thing_ and p.shares order by p.pos limit 1;
  for m in select x from unnest(mentions_) x where not exists (select 1 from refers r where r.thing = thing_ and r.how = 'mention' and r.target = x) loop
    perform mention(thing_, coalesce(place_, thing_), m, tell_);
  end loop;
end $function$
;

-- A copy of text written together goes on from the same edits, which say more than the words: what's a heading, what's bold.
create or replace function copy_to(thing_ bigint, place_ bigint, how_ text, deep_ boolean, rank_ text, key_ uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare me bigint := need('see', thing_); olds bigint[] := array[thing_]; news bigint[]; next_ bigint[] := olds; t record; cols text;
begin
  loop
    select array_agg(distinct p.thing) into next_ from placed p where p.place = any (next_) and p.shares and p.plain and p.thing <> all (olds) and (deep_ or p.quiet)
      and not exists (select 1 from role r where r.thing = p.thing) and (deep_ or not exists (select 1 from is_a i join kind k on k.id = i.kind and k.holds where i.thing = p.thing));
    exit when next_ is null;
    select array_agg(a) into next_ from allowed(me, 'see', next_) a;
    exit when next_ is null;
    olds := olds || next_;
  end loop;
  select array_agg(nextval(pg_get_serial_sequence('thing', 'id')) order by n) into news from unnest(olds) with ordinality x(o, n);
  insert into thing (id, key, author) select x.id, case when x.n = 1 then key_ else uuidv7() end, me from unnest(news) with ordinality x(id, n) on conflict (key) do nothing;
  if not exists (select 1 from thing where id = news[1]) then perform refuse('AN409', 'this was already made'); end if;
  for t in select v.tbl, v.about from travels v where v.copied order by v.tbl loop
    select string_agg(quote_ident(a.attname), ', ') into cols from pg_attribute a where a.attrelid = t.tbl and a.attnum > 0 and not a.attisdropped and a.attname <> t.about and a.attgenerated = '' and a.attidentity = '';
    execute format('insert into %1$s (%2$I%3$s) select m.new%4$s from %1$s x join unnest($1, $2) m(old, new) on m.old = x.%2$I', t.tbl, t.about, coalesce(', ' || cols, ''),
      coalesce((select string_agg(', x.' || c, '') from unnest(string_to_array(cols, ', ')) c), '')) using olds, news;
  end loop;
  insert into said (thing, body, version) select m.new, s.body, s.version from said s join unnest(olds, news) m(old, new) on m.old = s.thing;
  insert into said_edit (thing, version, actor, at, format, edit, whole) select m.new, e.version, e.actor, e.at, e.format, e.edit, e.whole
    from said_edit e join unnest(olds, news) m(old, new) on m.old = e.thing;
  insert into text_due (thing) select m.new from text_due d join unnest(olds, news) m(old, new) on m.old = d.thing;
  update media x set poster = m.new from unnest(olds, news) m(old, new) where x.thing = any (news) and x.poster = m.old;
  insert into refers (thing, how, target, quiet) select m.new, r.how, coalesce(o.new, r.target), true from refers r join unnest(olds, news) m(old, new) on m.old = r.thing
    left join unnest(olds, news) o(old, new) on o.old = r.target
    where r.how not in ('mention', 'copy', 'forward') and (o.new is not null or r.how <> 'reply') on conflict do nothing;
  insert into refers (thing, how, target, quiet) values (news[1], how_, thing_, true) on conflict do nothing;
  insert into placed (thing, place, actor, shares, quiet, rank)
    select coalesce(o.new, p.thing), m.new, me, o.new is not null, p.quiet, p.rank from placed p join unnest(olds, news) m(old, new) on m.old = p.place
      left join unnest(olds, news) o(old, new) on o.old = p.thing
    where p.plain and (o.new is not null or (not p.shares and can(me, 'see', p.thing))) order by p.pos on conflict do nothing;
  perform put(news[1], place_, true, rank_, deep_);
  return news[1];
end $function$
;

-- Who wrote something that was copied, and when, for as long as it says what they wrote. The copy itself is its copier's
-- (`thing.author`), who decides about it. Null is someone who's gone.
create table copied (
  thing bigint primary key references thing on delete cascade,
  author bigint references thing on delete set null,
  made_at timestamptz not null,
  actor bigint references thing on delete set null,
  at timestamptz not null default now()
);
create index copied_author on copied (author, thing);
create index copied_actor on copied (actor);
alter table copied replica identity full;
insert into points_at values ('copied', 'author'), ('copied', 'actor') on conflict do nothing;
create function not_theirs_now() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from copied where thing = new.thing;
  return null;
end $$;
create trigger not_theirs_now after update of body on said for each row when (old.body <> new.body) execute function not_theirs_now();
create trigger not_theirs_now after update of name on named for each row when (old.name <> new.name) execute function not_theirs_now();
-- Whatever else has words in it, also what's added later.
create trigger not_theirs_now after update of tsv on words for each row when (old.tsv <> new.tsv) execute function not_theirs_now();
create or replace function card(me bigint, thing_ bigint, place_ bigint)
 RETURNS TABLE(key uuid, author bigint, author_name text, made_at timestamp with time zone, dated timestamp with time zone, name text, body text, kinds integer[], counts jsonb, mine jsonb, profile bigint, edited_at timestamp with time zone)
 LANGUAGE sql
 STABLE PARALLEL SAFE
AS $function$
  -- How its author is known is looked up here and not joined: with more tables in one `from` than `join_collapse_limit`,
  -- Postgres stops looking for the order that starts with the few things a list is about, and reads all there are.
  select t.key, t.by_, coalesce(
      (select coalesce(k.name, (select x.name from public.named x where x.thing = k.profile)) from public.known_as k where k.person = t.by_ and k.place = public.known_at(t.by_, place_)),
      (select coalesce(w.name, (select x.name from public.named x where x.thing = w.profile)) from public.known_as w where w.person = t.by_ and w.place = 1), a.name), t.at_, t.dated, n.name, s.body,
    array(select i.kind from public.is_a i where i.thing = t.id),
    public.counts_of(t.id),
    public.marks_of(me, t.id, array(select distinct y.what from public.tally y where y.thing = t.id)),
    coalesce((select k.profile from public.known_as k where k.person = t.by_ and k.place = public.known_at(t.by_, place_)), (select w.profile from public.known_as w where w.person = t.by_ and w.place = 1)),
    s.edited_at
  from (select h.id, h.key, h.dated, case when c.thing is null then h.author else c.author end as by_, coalesce(c.made_at, h.made_at) as at_
      from public.thing h left join public.copied c on c.thing = h.id where h.id = thing_ offset 0) t
    left join public.named n on n.thing = t.id
    left join public.said s on s.thing = t.id
    left join public.named a on a.thing = t.by_
$function$
;


grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;
