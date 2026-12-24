-- What people can do with a place without being makers: run a group together, filter what's said in it, have something
-- happen when something else does, and appear as one.

-- 1. Groups whose people run them.

-- Whether nobody stands above those in a place: nobody made it or was given all of it, as with a group chat.
create function is_everyones(place_ bigint) returns boolean language sql stable set search_path = public, pg_temp as $$
  select not exists (select 1 from unnest(above(place_)) a(id) join thing t on t.id = a.id
    where t.author is not null or exists (select 1 from may m where m.thing = a.id and m.stand = 'self' and m.act = 'manage' and m.yes))
$$;
-- Refuses a change of a place's rules after which nobody could change them back.
create function still_run(place_ bigint) returns void language plpgsql stable set search_path = public, pg_temp as $$
begin
  if is_everyones(place_) and not can(me(), 'rule', place_) then perform refuse('AN409', 'nobody could change this back'); end if;
end $$;

-- As in 0009. Where nobody stands above, whoever may say who may do what isn't held to what they may do themselves:
-- nobody else could give it.
create or replace function allow(thing_ bigint, act_ text, stand_ text, who_ bigint default 1, yes_ boolean default true, reach_ text default 'both', until_ timestamptz default null,
  weight_ int default 0) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('rule', thing_);
  if not is_everyones(thing_) then perform need(act_, thing_); end if;
  insert into may (thing, act, stand, who, reach, yes, until, weight) values (thing_, act_, stand_, who_, reach_, yes_, until_, weight_)
    on conflict (thing, act, stand, who, reach) do update set yes = excluded.yes, until = excluded.until, weight = excluded.weight;
  insert into deed (who, did, thing, place, why) values (me(), case when yes_ then 'allowed' else 'refused' end, who_, thing_, act_);
  perform still_run(thing_);
end $$;
create or replace function no_rule(thing_ bigint, act_ text, stand_ text, who_ bigint default 1, reach_ text default 'both') returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('rule', thing_);
  delete from may where thing = thing_ and act = act_ and stand = stand_ and who = who_ and reach = reach_;
  perform still_run(thing_);
end $$;

-- As in 0009, for whoever may `expel` (which `moderate` gives). Those with no rank can send away each other.
create or replace function send_away(place_ bigint, person_ bigint, ban_ boolean default false, until_ timestamptz default null, sweep_ interval default null, why_ text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('expel', place_); mine int := rank_of(me, place_); theirs int := rank_of(person_, place_);
begin
  if mine > theirs or (mine = theirs and mine < 2147483647) then perform refuse('AN403', 'they are not below you here'); end if;
  if sweep_ is not null then perform need('arrange', place_); end if;
  perform part_from(person_, place_);
  delete from may where thing = place_ and stand = 'self' and who = person_ and yes;
  if ban_ then
    insert into may (thing, act, stand, who, yes, until) select place_, a, 'self', person_, false, until_ from unnest('{enter,join,ask}'::text[]) a
      on conflict (thing, act, stand, who, reach) do update set yes = false, until = excluded.until;
  end if;
  if sweep_ is not null then
    delete from placed p using thing t where t.id = p.thing and t.author = person_ and p.pos > (extract(epoch from now() - sweep_) * 1000000)::bigint
      and (p.place = place_ or p.place in (select c.thing from placed c join channel h on h.thing = c.thing where c.place = place_));
  end if;
  insert into deed (who, did, thing, place, why) values (me, case when ban_ then 'banned' else 'sent away' end, person_, place_, why_);
end $$;

drop function start_group(text, bigint[], uuid);
-- `run_by_`: who can send people away and change its rules. Everyone in it, unless it's said; the rules can be changed later.
create function start_group(name_ text, people_ bigint[], key_ uuid default uuidv7(), run_by_ bigint[] default null) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('add'); id_ bigint; w bigint;
begin
  foreach w in array people_ loop if w <> me then perform need('reach', w); end if; end loop;
  if not run_by_ <@ (people_ || me) then perform refuse('AN400', 'only someone in it can run it'); end if;
  insert into thing (key) values (key_) returning id into id_;
  if name_ is not null then insert into named values (id_, name_); end if;
  insert into channel values (id_, null, 'group');
  insert into member (of, person, actor) select id_, p, me from unnest(people_ || me) p on conflict do nothing;
  -- Taking part is each other's; one's own words stay one's own.
  insert into may (thing, act, stand, who, reach) values (id_, 'enter', 'member', id_, 'both'), (id_, 'style', 'member', id_, 'both'),
    (id_, 'edit', 'member', id_, 'itself'), (id_, 'invite', 'member', id_, 'both');
  insert into may (thing, act, stand, who, reach)
    select id_, a, case when run_by_ = '{}' or run_by_ is null then 'member' else 'self' end, p, 'itself'
    from unnest('{expel,rule}'::text[]) a, unnest(coalesce(nullif(run_by_, '{}'), array[id_])) p on conflict do nothing;
  return id_;
end $$;
update act set fn = 'start_group(text, bigint[], uuid, bigint[])' where name = 'start_group';
insert into may (thing, act, stand, who, reach) select c.thing, a, 'member', c.thing, 'itself' from channel c join thing t on t.id = c.thing, unnest('{expel,rule}'::text[]) a
  where c.style = 'group' and t.author is null on conflict do nothing;

-- 2. A place's own filter on what's said in it, by whatever kind of thing with words.

-- The words of a row of a kind, as text.
alter table kind add column text text generated always as
  (nullif(regexp_replace(words, 'setweight\(to_tsvector\(''simple'', (coalesce\(.*?, ''''\))\), ''[AB]''\)', '\1 || E''\\n''', 'g'), '')) stored;

create table filter (
  id bigint generated always as identity primary key,
  place bigint not null references thing on delete cascade,
  -- 'words': as in a search ("a phrase", or, -without). 'text': these letters, in any case. 'pattern': a regular expression.
  how text not null check (how in ('words', 'text', 'pattern')),
  what text not null check (what <> ''),
  -- 'refuse' it, 'hold' it until someone who arranges the place lets it stay, or 'tell' whoever made the filter.
  does text not null check (does in ('refuse', 'hold', 'tell')),
  -- Said to whoever it stops.
  why text,
  -- Those who may do this here aren't filtered. Null: everyone is.
  spares text collate "C" references act on delete cascade,
  actor bigint
);
create index filter_place on filter (place);
create index filter_spares on filter (spares);

create function filtered(thing_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare places_ bigint[] := (above(thing_))[2:]; f filter; k record; me bigint := me(); all_ text; more text; hit boolean;
begin
  for f in select * from filter where place = any (places_) order by does = 'refuse' desc, id loop
    continue when me is not null and f.spares is not null and can(me, f.spares, f.place);
    if f.how = 'words' then
      select w.tsv @@ websearch_to_tsquery('simple', f.what) into hit from words w where w.thing = thing_;
    else
      if all_ is null then
        all_ := '';
        for k in select x.tbl, x.text from is_a i join kind x on x.id = i.kind where i.thing = thing_ and x.text is not null loop
          execute format('select %s from %s x where x.thing = $1', k.text, k.tbl) into more using thing_;
          all_ := all_ || coalesce(more, '');
        end loop;
      end if;
      hit := case f.how when 'text' then strpos(lower(all_), lower(f.what)) > 0 else all_ ~* f.what end;
    end if;
    continue when hit is not true;
    if f.does = 'refuse' then perform refuse('AN403', coalesce(f.why, 'this can''t be said here'));
    elsif f.does = 'hold' then
      update placed p set held = true where p.thing = thing_ and p.shares and not p.held and f.place = any (above(p.place));
      if found then insert into deed (who, did, thing, place, why) values (me, 'was held by a filter', thing_, f.place, f.why); end if;
    end if;
    perform tell(f.actor, 'filter', me, f.place, thing_);
  end loop;
end $$;
-- Words come after a thing is somewhere, or before.
create function words_filtered() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from filter) and (tg_table_name = 'words' or exists (select 1 from words where thing = new.thing)) then perform filtered(new.thing); end if;
  return null;
end $$;
create trigger words_filtered after insert or update of tsv on words for each row execute function words_filtered();
-- The first words of a new thing are written before it's known what kind it is, which `text` and `pattern` go by.
create function kinds_filtered() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from filter where how <> 'words') then
    perform filtered(x.thing) from (select distinct a.thing from added a join kind k on k.id = a.kind and k.text is not null) x;
  end if;
  return null;
end $$;
create trigger kinds_filtered after insert on is_a referencing new table as added for each statement execute function kinds_filtered();
create trigger placed_filtered after insert on placed for each row when (new.shares) execute function words_filtered();

create function add_filter(place_ bigint, what_ text, does_ text default 'refuse', how_ text default 'words', why_ text default null, spares_ text default 'moderate') returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('rule', place_); id_ bigint;
begin
  if how_ = 'pattern' then
    begin perform '' ~* what_;
    exception when invalid_regular_expression then perform refuse('AN400', 'that is not a pattern'); end;
  end if;
  insert into filter (place, how, what, does, why, spares, actor) values (place_, how_, what_, does_, why_, spares_, me) returning id into id_;
  insert into deed (who, did, thing, place, why) values (me, 'added a filter', place_, place_, what_);
  return id_;
end $$;
create function no_filter(id_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare f filter;
begin
  select * into f from filter where id = id_;
  if not found then perform refuse('AN404', 'there is nothing here'); end if;
  insert into deed (who, did, thing, place, why) values (need('rule', f.place), 'removed a filter', f.place, f.place, f.what);
  delete from filter where id = id_;
end $$;

-- 3. A name, picture and words that several people appear as: a shop, a character, a band.
--
-- It's a thing with these like any other (`named`, `pictured`, `said`, `detail`), whose members may appear as it.
-- Whose words are whose isn't hidden: `thing.author` is still the person.
create table profile (thing bigint primary key);
select add_kind('profile', true);
-- As this, in a place; in the world, wherever they aren't known otherwise. Its own columns go before what the profile says.
alter table known_as add column profile bigint references profile on delete set null;
create index known_as_profile on known_as (profile);

-- How someone is known in a place.
create function known(person_ bigint, place_ bigint) returns table (name text, picture bigint, about text, profile bigint) language sql stable parallel safe as $$
  select coalesce(h.name, hn.name, w.name, wn.name, n.name), coalesce(h.picture, hp.picture, w.picture, wp.picture), coalesce(h.about, hs.body, w.about, ws.body, s.body), coalesce(h.profile, w.profile)
  from (select person_ as id) p
    left join public.named n on n.thing = p.id left join public.said s on s.thing = p.id
    left join public.known_as h on h.person = p.id and h.place = place_
    left join public.named hn on hn.thing = h.profile left join public.said hs on hs.thing = h.profile
    left join public.known_as w on w.person = p.id and w.place = 1
    left join public.named wn on wn.thing = w.profile left join public.said ws on ws.thing = w.profile
    left join lateral (select x.picture from public.pictured x where x.thing = h.profile order by x.use limit 1) hp on true
    left join lateral (select x.picture from public.pictured x where x.thing = w.profile order by x.use limit 1) wp on true
$$;

create function create_profile(name_ text, about_ text default null, people_ bigint[] default '{}', key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('add'); id_ bigint := new_thing(key_); w bigint;
begin
  insert into profile values (id_);
  insert into named values (id_, name_);
  if about_ is not null then insert into said (thing, body) values (id_, about_); end if;
  insert into member (of, person, actor) values (id_, me, me);
  insert into may (thing, act, stand, who, reach) values (id_, 'manage', 'self', me, 'both'), (id_, 'see', 'anyone', 1, 'both'), (id_, 'present', 'member', id_, 'itself'),
    (id_, 'edit', 'member', id_, 'itself'), (id_, 'style', 'member', id_, 'itself'), (id_, 'write', 'member', id_, 'itself');
  foreach w in array people_ loop if w <> me then perform let_in(id_, w); end if; end loop;
  return id_;
end $$;
-- `profile_`: null to appear as oneself again.
create function appear_as(profile_ bigint, place_ bigint default 1) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('present');
begin
  if profile_ is null then
    update known_as set profile = null where person = me and place = place_;
    delete from known_as where person = me and place = place_ and name is null and picture is null and about is null;
    return;
  end if;
  perform need('present', profile_);
  if place_ <> 1 then perform need('see', place_); end if;
  insert into known_as (person, place, profile) values (me, place_, profile_) on conflict (person, place) do update set profile = excluded.profile;
end $$;
-- Someone no longer one of them doesn't go on appearing so.
create function member_goes() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update known_as set profile = null where profile = old.of and person = old.person;
  return null;
end $$;
create trigger member_goes after delete on member for each row execute function member_goes();

drop function card(bigint, bigint, bigint);
create function card(me bigint, thing_ bigint, place_ bigint)
returns table (key uuid, author bigint, author_name text, made_at timestamptz, dated timestamptz, name text, body text, kinds int[], counts jsonb, mine jsonb, profile bigint)
language sql stable parallel safe as $$
  -- How its author is known is looked up here and not joined: with more tables in one `from` than `join_collapse_limit`,
  -- Postgres stops looking for the order that starts with the few things a list is about, and reads all there are.
  select t.key, t.author, coalesce(
      (select coalesce(k.name, (select x.name from public.named x where x.thing = k.profile)) from public.known_as k where k.person = t.author and k.place = place_),
      (select coalesce(w.name, (select x.name from public.named x where x.thing = w.profile)) from public.known_as w where w.person = t.author and w.place = 1), a.name), t.made_at, t.dated, n.name, s.body,
    array(select i.kind from public.is_a i where i.thing = t.id),
    public.counts_of(t.id),
    public.marks_of(me, t.id, array(select distinct y.what from public.tally y where y.thing = t.id)),
    coalesce((select k.profile from public.known_as k where k.person = t.author and k.place = place_), (select w.profile from public.known_as w where w.person = t.author and w.place = 1))
  from public.thing t
    left join public.named n on n.thing = t.id
    left join public.said s on s.thing = t.id
    left join public.named a on a.thing = t.author
  where t.id = thing_
$$;

-- 4. When this happens, do that.

-- What can be waited for: rows of these tables coming or going. Every fact has it as soon as it's registered.
create table heard_of (
  what text collate "C" primary key,
  tbl regclass not null unique
);
create table whenever (
  id bigint generated always as identity primary key,
  -- Whose it is: it acts as them, with what they may do at that moment, and hears only of what they may see.
  person bigint not null references thing on delete cascade,
  -- Of anything about this place or in it at any depth.
  place bigint not null references thing on delete cascade,
  what text collate "C" not null references heard_of on delete cascade,
  -- When such a row goes, not when it comes.
  ends boolean not null default false,
  -- Only if the row has these: {"emoji": "⭐"}.
  fits jsonb not null default '{}',
  -- Only if a search for this would find the thing.
  words text,
  -- Only once these counts have come to so many: {"liked": 5}.
  at_least jsonb not null default '{}',
  -- Not again for the same thing.
  once boolean not null default false,
  act text collate "C" not null references act on delete cascade,
  -- "$thing", "$by" and "$place" stand for the thing it's about, who did it, and where; {name} in a text for that person's name.
  args jsonb not null default '{}'
);
create index whenever_place on whenever (what, place);
create index whenever_whose_place on whenever (place);
create index whenever_person on whenever (person);
create index whenever_act on whenever (act);
create table whenever_done (
  whenever bigint not null references whenever on delete cascade,
  thing bigint not null references thing on delete cascade,
  primary key (whenever, thing)
);
create index whenever_done_thing on whenever_done (thing);
create table whenever_ran (
  person bigint not null references thing on delete cascade,
  hour timestamptz not null,
  n int not null,
  primary key (person, hour)
);
create index whenever_ran_hour on whenever_ran (hour);

-- What happened waits in `later` until `run_later` finds whose rules it meets, so whoever did it waits for none of them.
alter table later add column depth int not null default 0, add column heard jsonb, alter person drop not null, alter act drop not null,
  add constraint later_what check (heard is not null or (person is not null and act is not null));
-- How many rules led to what is being done now.
alter table acting add column depth int not null default 0;
create or replace function act_as(person_ bigint, only__ text[] default null) returns void language sql volatile
set search_path = public, pg_temp as $$
  insert into acting values (pg_backend_pid(), now(), person_, only__)
  on conflict (pid) do update set started = excluded.started, person = excluded.person, only_ = excluded.only_, given = '{}',
    depth = case when acting.started = excluded.started then acting.depth else 0 end
$$;

-- Its arguments: the name of what happened, and the columns with the thing, who did it, and where.
create function heard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; thing_ bigint; place_ bigint; places_ bigint[]; depth_ int;
begin
  if not exists (select 1 from whenever where what = tg_argv[0]) then return null; end if;
  if tg_op = 'DELETE' then r := to_jsonb(old); else r := to_jsonb(new); end if;
  thing_ := (r ->> tg_argv[1])::bigint;
  place_ := coalesce((r ->> nullif(tg_argv[3], ''))::bigint, (select p.place from placed p where p.thing = thing_ and p.shares limit 1));
  places_ := above(thing_) || coalesce(above(place_), '{}') || 1::bigint;
  if not exists (select 1 from whenever where what = tg_argv[0] and place = any (places_) and ends = (tg_op = 'DELETE')) then return null; end if;
  depth_ := coalesce((select depth from acting where pid = pg_backend_pid() and started = now()), 0);
  if depth_ >= limit_of(1, 'steps') then return null; end if;
  insert into later (at, depth, heard) values (now(), depth_ + 1, jsonb_build_object('what', tg_argv[0], 'ends', tg_op = 'DELETE', 'row', r,
    'thing', thing_, 'by', case when tg_argv[2] = '' then me() else (r ->> tg_argv[2])::bigint end, 'place', place_, 'places', places_));
  return null;
end $$;
create function listens(tbl_ regclass, about_ name, by_ name default '', place_ name default '') returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into heard_of values (short_name(tbl_), tbl_);
  execute format('create trigger heard after insert or delete on %s for each row execute function public.heard(%L, %L, %L, %L)', tbl_, short_name(tbl_), about_, by_, place_);
end $$;
select listens('placed', 'thing', 'actor', 'place'), listens('member', 'of', 'person', 'of'), listens('is_a', 'thing'), listens('deed', 'thing', 'who', 'place'), listens('pinned', 'thing', 'actor', 'place');
select listens(m.tbl, m.about, 'person') from mark m where m.tbl not in (select tbl from heard_of);

-- As in 0004.
create or replace function add_fact(tbl regclass, about name, variadic others name[] default '{}') returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare c name;
begin
  perform must_own(tbl);
  foreach c in array about || others loop perform points(tbl, c); end loop;
  perform guarded(tbl, about);
  perform fact_marks(tbl, about);
  perform listens(tbl, about, case when exists (select 1 from pg_attribute where attrelid = tbl and attname = 'person' and atttypid = 'int8'::regtype and not attisdropped) then 'person' else '' end);
end $$;

create function when_then(place_ bigint, what_ text, act_ text, args_ jsonb default '{}', fits_ jsonb default '{}', words_ text default null,
  at_least_ jsonb default '{}', once_ boolean default false, ends_ boolean default false) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('see', place_); id_ bigint;
begin
  if (select only_ from acting where pid = pg_backend_pid() and started = now()) is not null then
    perform refuse('AN403', 'this was not given leave to act later for you');
  end if;
  if not exists (select 1 from heard_of where what = what_) or not exists (select 1 from act where name = act_ and fn is not null) then
    perform refuse('AN404', 'nobody knows what that is');
  end if;
  if (select count(*) from whenever where person = me) >= limit_of(me, 'rules') then perform refuse('AN403', 'you have as many of these as you may'); end if;
  insert into whenever (person, place, what, act, args, fits, words, at_least, once, ends) values (me, place_, what_, act_, args_, fits_, words_, at_least_, once_, ends_) returning id into id_;
  return id_;
end $$;
-- One's own, or anyone's in a place one says the rules of.
create function no_when(id_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('rule'); w whenever;
begin
  select * into w from whenever where id = id_;
  if not found then perform refuse('AN404', 'there is nothing here'); end if;
  if w.person <> me then perform need('rule', w.place); end if;
  delete from whenever where id = id_;
end $$;

-- Whose rules something that happened meets: puts what they do in `later`.
create function meet(h jsonb, depth_ int) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare w whenever; thing_ bigint := (h ->> 'thing')::bigint; by_ bigint := (h ->> 'by')::bigint; place_ bigint := (h ->> 'place')::bigint; n_ int; most numeric; a text; counts_ jsonb;
begin
  for w in select x.* from whenever x where x.what = h ->> 'what' and x.ends = (h ->> 'ends')::boolean and x.place in (select e::bigint from jsonb_array_elements_text(h -> 'places') e)
      and h -> 'row' @> x.fits order by x.id loop
   begin
    -- Something gone can't be asked about: then whether they see where it was.
    continue when not can(w.person, 'see', case when exists (select 1 from thing where id = thing_) then thing_ else place_ end);
    continue when w.words is not null and not exists (select 1 from words where thing = thing_ and tsv @@ websearch_to_tsquery('simple', w.words));
    if w.at_least <> '{}' then
      counts_ := coalesce(counts_, counts_of(thing_), '{}');
      continue when exists (select 1 from jsonb_each(w.at_least) m where coalesce((case jsonb_typeof(counts_ -> m.key) when 'array' then counts_ -> m.key ->> 0 else counts_ ->> m.key end)::numeric, 0) < (m.value #>> '{}')::numeric);
    end if;
    if w.once then
      insert into whenever_done values (w.id, thing_) on conflict do nothing;
      continue when not found;
    end if;
    insert into whenever_ran values (w.person, date_trunc('hour', now()), 1) on conflict (person, hour) do update set n = whenever_ran.n + 1 returning n into n_;
    most := limit_of(w.person, 'runs an hour');
    if n_ > most then
      if n_ = floor(most) + 1 then insert into notice (person, why, about) values (w.person, 'not done: more in an hour than you may', w.place) on conflict do nothing; end if;
      continue;
    end if;
    a := replace(replace(replace(w.args::text, '"$thing"', coalesce(thing_::text, 'null')), '"$by"', coalesce(by_::text, 'null')), '"$place"', coalesce(place_::text, 'null'));
    -- Last, so that nothing in a name is taken for one of the others.
    a := replace(a, '{name}', (select substr(q, 2, length(q) - 2) from to_json(coalesce((select name from known(by_, place_)), 'someone')) j, lateral (select j::text) t(q)));
    insert into later (at, person, act, args, depth) values (now(), w.person, w.act, a::jsonb, depth_);
   -- One that makes no sense holds up nobody else's.
   exception when query_canceled or assert_failure or others then
    insert into notice (person, why, about) values (w.person, 'not done: ' || w.act || ': ' || sqlerrm, w.place) on conflict do nothing;
   end;
  end loop;
end $$;

-- As in 0009, and what happened finds whose rules it meets. Those do their part the next time it's called.
create or replace function run_later(up_to int default null) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare l later; n int := 0; mark_ int;
begin
  for l in delete from later where id in (select id from later where at <= now() order by at limit up_to for update skip locked) returning * loop
    n := n + 1;
    mark_ := (l.id & 2147483647)::int;
    delete from stopped where what = 'later' and id = mark_;
    if found then
      insert into notice (person, why, about) values (l.person, 'not done: ' || l.act || ': it took too long', l.person) on conflict do nothing;
      continue;
    end if;
    perform pg_advisory_lock_shared(20260106, mark_);
    begin
      if l.heard is not null then perform meet(l.heard, l.depth);
      else
        perform act_as(l.person);
        update acting set depth = l.depth where pid = pg_backend_pid();
        perform perform_as(l.person, l.act, l.args);
      end if;
    exception when query_canceled or assert_failure or others then
      if l.person is not null then
        insert into notice (person, why, about) values (l.person, 'not done: ' || l.act || ': ' || sqlerrm, l.person) on conflict do nothing;
      end if;
    end;
    perform pg_advisory_unlock_shared(20260106, mark_);
  end loop;
  update acting set depth = 0 where pid = pg_backend_pid();
  delete from whenever_ran where hour < now() - interval '1 day';
  return n;
end $$;

insert into act (name, fn) values ('add_filter', 'add_filter(bigint, text, text, text, text, text)'), ('no_filter', 'no_filter(bigint)'),
  ('create_profile', 'create_profile(text, text, bigint[], uuid)'), ('appear_as', 'appear_as(bigint, bigint)'),
  ('when_then', 'when_then(bigint, text, text, jsonb, jsonb, text, jsonb, boolean, boolean)'), ('no_when', 'no_when(bigint)');

grant execute on function add_fact(regclass, name, name[]) to maker;
grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;
