-- What people can do in the apps that had no act here.
--
-- An act that changes a list says what it changes and leaves the rest; one that says the whole of something says so.

-- Who did what, for a place's record (`deeds.sql`): in `place_`, or else where the thing is, or the thing itself.
create function note_deed(did_ text, thing_ bigint, place_ bigint default null, why_ text default null) returns void language sql volatile set search_path = public, pg_temp as $$
  insert into deed (who, did, thing, place, why) values (me(), did_, thing_, coalesce(place_, (select p.place from placed p where p.thing = thing_ and p.shares limit 1), thing_), why_)
$$;

-- Facts that go along with a thing wherever it's shown, and what comes along when a thing is copied. For facts and kinds alike.
create table travels (
  tbl regclass primary key,
  -- The column with the thing a row is about.
  about name not null,
  shown boolean not null default false,
  copied boolean not null default false
);
-- `shown_`: its rows about a thing are given with every list the thing is in, so there should be few of them about any
-- one. (A kind's row always is.) `copied_`: a copy of the thing has them too.
create function travels(tbl_ regclass, shown_ boolean default true, copied_ boolean default true) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare about_ name;
begin
  perform must_own(tbl_);
  select 'thing' into about_ from kind where tbl = tbl_;
  if not found then
    -- The policy `see` names the column whose thing decides who may read a row.
    select a.attname into about_ from pg_policy p join pg_depend d on d.classid = 'pg_policy'::regclass and d.objid = p.oid and d.refobjid = tbl_ and d.refobjsubid > 0
      join pg_attribute a on a.attrelid = tbl_ and a.attnum = d.refobjsubid where p.polrelid = tbl_ and p.polname = 'see' limit 1;
    if about_ is null then perform refuse('AN400', format('%s is not registered', tbl_)); end if;
  end if;
  insert into travels values (tbl_, about_, shown_, copied_) on conflict (tbl) do update set shown = excluded.shown, copied = excluded.copied;
end $$;
-- As `rows_of`, for facts. The caller has made sure the things may be seen.
create function facts_of(things bigint[]) returns table (thing bigint, fact text, row_ jsonb) language plpgsql stable set search_path = public, pg_temp as $$
declare t record;
begin
  for t in select x.tbl, x.about, short_name(x.tbl) as name from travels x where x.shown and not exists (select 1 from kind k where k.tbl = x.tbl) loop
    return query execute format('select x.%1$I, %2$L::text, to_jsonb(x) - %1$L from %3$s x where x.%1$I = any ($1)', t.about, t.name, t.tbl) using things;
  end loop;
end $$;

-- 1. Files.

-- What's in it in words, for whoever can't see or hear it. What's said about it (`said`) is its caption.
alter table media add column alt text,
  -- A picture to show before it plays.
  add column poster bigint references thing on delete set null,
  -- How loud it is along its length, each 0 to 1, to draw.
  add column waveform float4[];
create index media_poster on media (poster);

-- `file_`: the hash of bytes the store has or is getting, in hexadecimal.
create function add_media(file_ text, width_ int default null, height_ int default null, seconds_ float8 default null, key_ uuid default uuidv7(), name_ text default null,
  alt_ text default null, poster_ bigint default null, waveform_ float4[] default null) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint := new_thing(key_); hash_ bytea := decode(file_, 'hex');
begin
  if not exists (select 1 from file f where f.hash = hash_) then perform refuse('AN404', 'there is no such file'); end if;
  insert into media (thing, file, width, height, seconds, alt, poster, waveform) values (id_, hash_, width_, height_, seconds_, alt_, poster_, waveform_);
  if name_ is not null then insert into named values (id_, name_); end if;
  -- Whoever sees the recording sees its picture.
  if poster_ is not null then perform put(poster_, id_, true, null, true); end if;
  return id_;
end $$;
create function describe_media(thing_ bigint, alt_ text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('write', thing_);
  update media set alt = nullif(alt_, '') where thing = thing_;
  if not found then perform refuse('AN404', 'there is nothing here'); end if;
end $$;

-- A person's or place's picture for a use: 'avatar', 'banner', 'icon', an event's 'cover'. Null takes it away.
create function set_picture(thing_ bigint, use_ text, picture_ bigint default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('edit', thing_);
  if picture_ is null then delete from pictured where thing = thing_ and use = use_;
  else
    -- It's opened to whoever sees this, which only whoever made it may do.
    perform need('manage', picture_);
    insert into pictured values (thing_, use_, picture_) on conflict (thing, use) do update set picture = excluded.picture;
  end if;
  perform note_deed('changed a picture', thing_, null, use_);
end $$;
-- Whether someone may look at a file: by what may be seen of it, or because it's the picture of something they may see.
create function may_look(me bigint, media_ bigint) returns boolean language sql stable parallel safe as $$
  select public.can(me, 'see', media_)
    or exists (select 1 from public.pictured p where p.picture = media_ and public.can(me, 'see', p.thing))
    or exists (select 1 from public.known_as k where k.picture = media_ and public.can(me, 'members', k.place))
$$;

-- 2. What's said about someone or something under a heading: pronouns, a link, where it is.

-- `value_`: null or '' takes it away.
create function set_detail(thing_ bigint, label_ text, value_ text default null, rank_ text default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('edit', thing_);
  if coalesce(value_, '') = '' then delete from detail where thing = thing_ and label = label_;
  else insert into detail values (thing_, label_, value_, rank_) on conflict (thing, label) do update set value = excluded.value, rank = coalesce(excluded.rank, detail.rank); end if;
end $$;

-- How I am in one place, over how I am elsewhere.
create table known_detail (
  person bigint not null,
  place bigint not null references thing on delete cascade,
  label text not null,
  value text not null,
  rank text collate "C",
  primary key (person, place, label),
  foreign key (person, place) references known_as on delete cascade
);
create index known_detail_place on known_detail (place);
create policy see on known_detail for select using (may_i('members', place));
alter table known_detail enable row level security, force row level security;
grant select on known_detail to maker;

-- Whom an act is about: me, or someone below me in a place where I keep order.
create function whom(person_ bigint, place_ bigint) returns bigint language plpgsql set search_path = public, pg_temp as $$
declare me bigint := consent('present');
begin
  if place_ <> 1 then perform need('see', place_); end if;
  if person_ is null or person_ = me then return me; end if;
  perform need('moderate', place_);
  if rank_of(me, place_) >= rank_of(person_, place_) then perform refuse('AN403', 'they are not below you here'); end if;
  if not exists (select 1 from member where of = place_ and person = person_) then perform refuse('AN404', 'they are not here'); end if;
  perform note_deed('changed how someone is known', person_, place_);
  return person_;
end $$;
-- All of what I'm called and look like in a place; what's null is as elsewhere. Whoever keeps order there can say it of others.
create function be_known_as(place_ bigint, name_ text default null, picture_ bigint default null, about_ text default null, person_ bigint default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare who_ bigint := whom(person_, place_);
begin
  if picture_ is not null and not exists (select 1 from known_as where person = who_ and place = place_ and picture = picture_) then perform need('manage', picture_); end if;
  insert into known_as (person, place, name, picture, about) values (who_, place_, nullif(name_, ''), picture_, nullif(about_, ''))
    on conflict (person, place) do update set name = excluded.name, picture = excluded.picture, about = excluded.about;
  perform known_goes(who_, place_);
end $$;
create function known_goes(person_ bigint, place_ bigint) returns void language sql volatile set search_path = public, pg_temp as $$
  delete from known_as k where k.person = person_ and k.place = place_ and k.name is null and k.picture is null and k.about is null and k.profile is null
    and not exists (select 1 from known_detail d where d.person = k.person and d.place = k.place)
$$;
create function set_detail_here(place_ bigint, label_ text, value_ text default null, rank_ text default null, person_ bigint default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare who_ bigint := whom(person_, place_);
begin
  if coalesce(value_, '') = '' then
    delete from known_detail where person = who_ and place = place_ and label = label_;
    perform known_goes(who_, place_);
  else
    insert into known_as (person, place) values (who_, place_) on conflict do nothing;
    insert into known_detail values (who_, place_, label_, value_, rank_) on conflict (person, place, label) do update set value = excluded.value, rank = coalesce(excluded.rank, known_detail.rank);
  end if;
end $$;
-- As in 0014, and a row with details in it stays.
create or replace function appear_as(profile_ bigint, place_ bigint default 1) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('present');
begin
  if profile_ is null then
    update known_as set profile = null where person = me and place = place_;
    perform known_goes(me, place_);
    return;
  end if;
  perform need('present', profile_);
  if place_ <> 1 then perform need('see', place_); end if;
  insert into known_as (person, place, profile) values (me, place_, profile_) on conflict (person, place) do update set profile = excluded.profile;
end $$;

-- 3. What reaches someone.

alter table hears add column until timestamptz,
  -- Only from those they follow.
  add column followed boolean not null default false;
comment on column hears.place is 'A place, a group (for mentions of it, why `call`), a thing, or a person: what that person does';
drop function hear(bigint, text, boolean);
create function hear(place_ bigint, why_ text, yes_ boolean default true, until_ timestamptz default null, followed_ boolean default false) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if yes_ is null then delete from hears where person = consent('see') and place = place_ and why = why_;
  else insert into hears values (consent('see'), place_, why_, yes_, until_, followed_)
    on conflict (person, place, why) do update set yes = excluded.yes, until = excluded.until, followed = excluded.followed; end if;
end $$;

-- Whether someone wants to be told that `by_` did this. The nearest thing they said something about decides: what `by_` does,
-- then the thing it's about and what happened, then where that is, up to the world. Someone or somewhere muted isn't heard at all.
create function wants(person_ bigint, why_ text, by_ bigint, about_ bigint, item_ bigint) returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare at_ bigint[] := array_remove(array[about_, item_], null); seen_ bigint[]; want boolean; muted_ boolean; hears_ boolean;
begin
  if (select true from mute where person = person_ and who = by_ and (until is null or until > now())) then return false; end if;
  -- Held back by whom it's for (`restrict`).
  if (select true from refuses where who = by_ and person = person_ and act = 'openly' and (until is null or until > now())) then return false; end if;
  muted_ := exists (select 1 from mute where person = person_ and (until is null or until > now()));
  hears_ := exists (select 1 from hears where person = person_ and (until is null or until > now()));
  if not muted_ and not hears_ then return true; end if;
  if hears_ then
    select h.yes and (not h.followed or exists (select 1 from follow f where f.person = person_ and f.place = by_)) into want
      from hears h where h.person = person_ and h.place = by_ and h.why in (why_, '*') and (h.until is null or h.until > now()) order by h.why = '*' limit 1;
  end if;
  seen_ := at_;
  while cardinality(at_) > 0 loop
    if muted_ and exists (select 1 from mute m where m.person = person_ and m.who = any (at_) and (m.until is null or m.until > now())) then return false; end if;
    if want is null and hears_ then
      select h.yes and (not h.followed or exists (select 1 from follow f where f.person = person_ and f.place = by_)) into want
        from hears h where h.person = person_ and h.place = any (at_) and h.why in (why_, '*') and (h.until is null or h.until > now()) order by h.why = '*', h.yes desc limit 1;
    end if;
    exit when 1 = any (at_);
    select coalesce(array_agg(distinct p.place), '{}') into at_ from placed p where p.thing = any (at_) and p.shares and p.place <> all (seen_);
    if at_ = '{}' then at_ := '{1}'; end if;
    seen_ := seen_ || at_;
  end loop;
  return coalesce(want, true);
end $$;
create or replace function tell(person_ bigint, why_ text, by_ bigint, about_ bigint, item_ bigint default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if person_ is null or person_ is not distinct from by_ or not wants(person_, why_, by_, about_, item_) then return; end if;
  insert into notice (person, why, actor, about, item) values (person_, why_, by_, about_, item_) on conflict do nothing;
end $$;

-- A reply, quote or mention that whom it's about isn't told of.
alter table refers add column quiet boolean not null default false;
do $$ declare h text;
begin
  foreach h in array '{reply,quote,mention}'::text[] loop
    execute format('drop trigger %I on refers', 'tell_' || h);
    execute format('drop function kept.%I()', 'tell refers ' || h);
    perform tells_where('refers', h, 'author of item', 'target', case when h = 'mention' then 'target' end, 'thing', format('x.how = %L and not x.quiet', h));
  end loop;
end $$;

-- 4. Saying more at once.

-- Whoever says something in it is a member from then on: a thread.
alter table channel add column joins boolean not null default false,
  -- What it's a side conversation in, when it isn't placed there itself but in something said there.
  add column under bigint references thing on delete cascade,
  -- Closed until something is said in it again. And by itself, once nothing has been for so long.
  add column closed_at timestamptz, add column idle interval, add column opened_at timestamptz;
create index channel_under on channel (under);

drop function say(bigint, text, text, bigint, bigint, bigint[], bigint[], boolean, timestamptz, timestamptz, text, uuid);
-- `here_`: also tells those of the place who are here now. `tell_`: whether whom it replies to, quotes and mentions are told.
create function say(place_ bigint, text_ text default null, name_ text default null, reply_to_ bigint default null, quotes_ bigint default null,
  mentions_ bigint[] default '{}', with_ bigint[] default '{}', quiet_ boolean default false, until_ timestamptz default null,
  dated_ timestamptz default null, rank_ text default null, key_ uuid default uuidv7(), here_ boolean default false, tell_ boolean default true) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint; m bigint; n int := 0;
begin
  id_ := new_thing(key_, dated_);
  perform put(id_, place_, true, rank_, quiet_, until_);
  if name_ is not null then insert into named values (id_, name_); end if;
  if text_ is not null then insert into said (thing, body) values (id_, text_); end if;
  if reply_to_ is not null then
    perform need('see', reply_to_);
    insert into refers values (id_, 'reply', reply_to_, not tell_);
  end if;
  if quotes_ is not null then
    perform need('see', quotes_);
    insert into refers values (id_, 'quote', quotes_, not tell_);
  end if;
  foreach m in array mentions_ loop
    if exists (select 1 from member where of = m) and not exists (select 1 from role where thing = m and mentionable) then
      perform need('call', place_);
    end if;
    insert into refers values (id_, 'mention', m, not tell_) on conflict do nothing;
  end loop;
  foreach m in array with_ loop
    n := n + 1;
    -- Someone else's picture stays theirs to show: it is pointed at, not opened.
    perform put(m, id_, (select author from thing where id = m) is not distinct from me(), lpad(n::text, 9, '0'), true);
  end loop;
  -- Those here can be many, and are told once this is said.
  if here_ then insert into later (at, person, act, args) values (now(), need('call', place_), 'call_here', jsonb_build_object('thing', id_)); end if;
  insert into member (of, person, actor) select place_, me(), me() from channel where thing = place_ and joins on conflict do nothing;
  return id_;
end $$;
create function call_here(thing_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('write', thing_); p bigint; places_ bigint[] := (above(thing_))[2:];
begin
  select x into p from unnest(places_) x where can(me, 'call', x) limit 1;
  if p is null then perform refuse('AN403', 'you may not call this'); end if;
  perform tell(m.person, 'call', me, thing_, thing_) from (select distinct m.person from member m join connection c on c.person = m.person
    where m.of = any (places_) and (m.until is null or m.until > now()) and not exists (select 1 from role r where r.thing = m.of)) m where can(m.person, 'see', thing_);
end $$;

drop function open_poll(bigint, text, text[], int, timestamptz, boolean, uuid);
-- `text_`: more to say than the question, which is then its name. `emojis_`: one for each option, '' for none.
create function open_poll(place_ bigint, question_ text, options_ text[], answers_ int default 1, ends_ timestamptz default null,
  secret_ boolean default false, key_ uuid default uuidv7(), text_ text default null, emojis_ text[] default '{}', reply_to_ bigint default null, quotes_ bigint default null,
  mentions_ bigint[] default '{}', with_ bigint[] default '{}') returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare o text; a bigint; n int := 0;
  id_ bigint := say(place_, coalesce(text_, question_), case when text_ is not null then question_ end, reply_to_, quotes_, mentions_, with_, key_ => key_);
begin
  insert into poll values (id_, answers_, ends_, secret_);
  foreach o in array options_ loop
    a := new_thing();
    n := n + 1;
    insert into named values (a, o);
    if emojis_[n] <> '' then insert into detail values (a, 'emoji', emojis_[n]); end if;
    insert into placed (thing, place, actor, quiet, rank) values (a, id_, me(), true, lpad((1000 + n)::text, 9, '0'));
  end loop;
  return id_;
end $$;
create function end_poll(poll_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('edit', poll_);
  update poll set ends = now() where thing = poll_ and (ends is null or ends > now());
end $$;

-- A conversation about something said, or beside it. `on_`: a message, or a place.
create function start_thread(on_ bigint, name_ text, text_ text default null, idle_ interval default null, style_ text default 'thread', key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('add'); id_ bigint := new_thing(key_);
begin
  perform put(id_, on_, true, null, true);
  insert into named values (id_, name_);
  insert into channel (thing, style, joins, idle, under) values (id_, style_, true, idle_,
    (select p.place from placed p where p.thing = on_ and p.shares and not exists (select 1 from is_a i join kind k on k.id = i.kind and k.holds where i.thing = on_) limit 1));
  insert into member (of, person, actor) values (id_, me, me);
  if text_ is not null then perform say(id_, text_); end if;
  return id_;
end $$;
-- Whoever may take part somewhere may be a member of it.
insert into implies values ('enter', 'join') on conflict do nothing;
create function close_channel(channel_ bigint, yes_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('add', channel_);
  update channel set closed_at = case when yes_ then clock_timestamp() end, opened_at = case when yes_ then opened_at else clock_timestamp() end where thing = channel_;
  if not found then perform refuse('AN404', 'there is nothing here'); end if;
end $$;
-- When something last happened in it, for whether it's closed and for an order.
create function last_in(place_ bigint) returns timestamptz language sql stable parallel safe as $$
  select greatest((select to_timestamp(p.pos / 1000000.0) from public.placed p where p.place = place_ order by p.pos desc limit 1),
    (select c.opened_at from public.channel c where c.thing = place_), (select t.made_at from public.thing t where t.id = place_))
$$;
create function is_closed(channel_ bigint) returns boolean language sql stable parallel safe as $$
  select coalesce(c.closed_at >= l.at, false) or coalesce(l.at + c.idle < now(), false) from public.channel c, public.last_in(c.thing) l(at) where c.thing = channel_
$$;

-- 5. Places, after they're made.

-- What a place is for. Null leaves the topic or the style as it was; '' empties the topic.
create function describe(place_ bigint, about_ text default null, style_ text default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare found_ boolean := false;
begin
  if about_ is not null then
    perform need('edit', place_);
    update community set about = nullif(about_, '') where thing = place_;
    found_ := found;
    update channel set topic = nullif(about_, '') where thing = place_;
    found_ := found_ or found;
    update list set about = nullif(about_, '') where thing = place_;
    if not found_ and not found then perform refuse('AN404', 'there is nothing here'); end if;
  end if;
  if style_ is not null then
    perform need('style', place_);
    update channel set style = style_ where thing = place_;
    if not found then perform refuse('AN404', 'there is nothing here'); end if;
  end if;
  perform note_deed('changed what it is for', place_);
end $$;
-- As in 0009, in the place's record.
create or replace function rename(thing_ bigint, name_ text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from role where thing = thing_) then
    perform change_role(thing_, name_);
    return;
  end if;
  -- A place's name is its managers' to change; a post's title is its author's words.
  if exists (select 1 from is_a i join kind k on k.id = i.kind where i.thing = thing_ and k.holds) then
    perform need('edit', thing_);
    perform note_deed('renamed', thing_, null, (select name from named where thing = thing_));
  else perform need('write', thing_); end if;
  insert into named values (thing_, name_) on conflict (thing) do update set name = excluded.name;
end $$;

drop function create_channel(bigint, text, text, bigint, text, text, uuid);
-- `only_`: the role (or any group) it is for. Without it, it's for whoever may take part in the place. `seen_`: the others may read it.
create function create_channel(place_ bigint, name_ text, topic_ text default null, only_ bigint default null, style_ text default 'chat',
  rank_ text default null, key_ uuid default uuidv7(), seen_ boolean default false) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint := new_thing(key_);
begin
  perform put(id_, place_, true, rank_, true);
  insert into named values (id_, name_);
  insert into channel (thing, topic, style) values (id_, topic_, style_);
  if only_ is not null then
    insert into may (thing, act, stand, who, yes) select id_, a, 'anyone', 1, false from unnest(case when seen_ then '{add,suggest}'::text[] else '{enter}' end) a;
    insert into may (thing, act, stand, who, yes) values (id_, 'enter', 'member', only_, true);
  end if;
  if exists (select 1 from is_a i join kind k on k.id = i.kind and k.holds where i.thing = place_) then perform note_deed('made a channel', id_, place_); end if;
  return id_;
end $$;

-- The place of a role that's below me there.
create function role_place(role_ bigint) returns bigint language plpgsql set search_path = public, pg_temp as $$
declare me bigint; place_ bigint; rank_ int;
begin
  select p.place, r.rank into place_, rank_ from role r join placed p on p.thing = r.thing and p.shares where r.thing = role_ limit 1;
  if place_ is null then perform refuse('AN404', 'there is nothing here'); end if;
  me := need('roles', place_);
  if rank_of(me, place_) >= rank_ then perform refuse('AN403', 'that role is not below yours'); end if;
  return place_;
end $$;
-- What's null stays; a color of '' is none.
create function change_role(role_ bigint, name_ text default null, color_ text default null, apart_ boolean default null, mentionable_ boolean default null, rank_ int default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare place_ bigint := role_place(role_);
begin
  if rank_of(me(), place_) >= rank_ then perform refuse('AN403', 'that is not below you'); end if;
  if name_ is not null then insert into named values (role_, name_) on conflict (thing) do update set name = excluded.name; end if;
  update role set color = case when color_ is null then color else nullif(color_, '') end, apart = coalesce(apart_, apart), mentionable = coalesce(mentionable_, mentionable), rank = coalesce(rank_, rank)
    where thing = role_;
  perform note_deed('changed a role', role_, place_);
end $$;
create or replace function create_role(place_ bigint, name_ text, rank_ int, acts_ text[] default '{}', color_ text default null, key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('roles', place_); id_ bigint; a text;
begin
  if rank_of(me, place_) >= rank_ then perform refuse('AN403', 'that is not below you'); end if;
  insert into thing (key, author) values (key_, me) returning id into id_;
  insert into named values (id_, name_);
  insert into role (thing, rank, color) values (id_, rank_, color_);
  insert into placed (thing, place, actor, quiet) values (id_, place_, me, true);
  foreach a in array acts_ loop
    perform need(a, place_);
    insert into may (thing, act, stand, who) values (place_, a, 'member', id_);
  end loop;
  perform note_deed('made a role', id_, place_);
  return id_;
end $$;

-- Whoever stands so to `who_` is in `group_` too: members of another group, friends of someone, those who chose an answer.
create function include(group_ bigint, who_ bigint, stand_ text default 'member', yes_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from role where thing = group_) then perform role_place(group_); else perform need('rule', group_); end if;
  if yes_ then
    perform need('see', who_);
    if stand_ not in ('self', 'anyone') and not exists (select 1 from standing where name = stand_) then perform refuse('AN404', 'nobody knows what that is'); end if;
    insert into includes values (group_, stand_, who_) on conflict do nothing;
  else delete from includes where of = group_ and stand = stand_ and who = who_; end if;
  perform note_deed(case when yes_ then 'took a group in' else 'left a group out' end, group_, null, stand_);
end $$;

-- An order for a place's things, kept from now on.
create function rank_by(place_ bigint, ranking_ text, yes_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('arrange', place_);
  if not yes_ then delete from ranks_by where place = place_ and ranking = ranking_;
  elsif not exists (select 1 from ranking where name = ranking_) then perform refuse('AN404', 'nobody knows how to do that');
  else insert into ranks_by values (place_, ranking_) on conflict do nothing; end if;
end $$;

-- How a place looks, in CSS, for everyone. `name`: '' for all of it, or for one of the ways it's shown.
create table sheet (
  place bigint not null,
  name text not null default '',
  css text not null,
  primary key (place, name)
);
select add_fact('sheet', 'place');
select remembers('sheet', 'place');
create function set_sheet(place_ bigint, css_ text default null, name_ text default '') returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('style', place_);
  if coalesce(css_, '') = '' then delete from sheet where place = place_ and name = name_;
  else insert into sheet values (place_, name_, css_) on conflict (place, name) do update set css = excluded.css; end if;
  perform note_deed('changed how it looks', place_);
end $$;

-- A place has several layouts by name: '' is its own, others are for whoever draws it (one thing in it, one kind of page).
alter table part add column layout text not null default '',
  -- Only for them, when it isn't the place's.
  add column person bigint references thing on delete cascade;
create index part_person on part (person);

-- Who may change this part or put something beside it. The place's own takes `style` there; mine take that I see it.
create function my_layout(place_ bigint, mine_ boolean) returns bigint language plpgsql set search_path = public, pg_temp as $$
begin
  if not mine_ then
    perform need('style', place_);
    return null;
  end if;
  return case when place_ = 1 then consent('see') else need('see', place_) end;
end $$;
create function good_within(id_ bigint, within_ bigint, place_ bigint, layout_ text, person_ bigint) returns void language plpgsql stable set search_path = public, pg_temp as $$
begin
  if within_ is null then return; end if;
  if not exists (select 1 from part where id = within_ and place = place_ and layout = layout_ and (person is null or person = person_)) then perform refuse('AN404', 'there is nothing here'); end if;
  if exists (with recursive up(id) as (select within_ union select p.within from up join part p on p.id = up.id) select 1 from up where id = id_) then
    perform refuse('AN409', 'a part can''t be in itself');
  end if;
end $$;
create function add_part(place_ bigint, module_ text, within_ bigint default null, rank_ text default '', options_ jsonb default '{}', layout_ text default '', mine_ boolean default false) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare person_ bigint := my_layout(place_, mine_); id_ bigint;
begin
  perform good_within(null, within_, place_, layout_, person_);
  insert into part (place, within, rank, module, options, layout, person) values (place_, within_, rank_, module_, options_, layout_, person_) returning id into id_;
  return id_;
end $$;
-- What's null stays. `out_`: it's in no other part any more.
create function change_part(part_ bigint, module_ text default null, within_ bigint default null, rank_ text default null, options_ jsonb default null, out_ boolean default false) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare p part;
begin
  select * into p from part where id = part_;
  if not found or p.person <> me() then perform refuse('AN404', 'there is nothing here'); end if;
  perform my_layout(p.place, p.person is not null);
  perform good_within(part_, within_, p.place, p.layout, p.person);
  update part set module = coalesce(module_, module), within = case when out_ then null else coalesce(within_, within) end, rank = coalesce(rank_, rank), options = coalesce(options_, options) where id = part_;
end $$;
create function remove_part(part_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare p part;
begin
  select * into p from part where id = part_;
  if not found or p.person <> me() then perform refuse('AN404', 'there is nothing here'); end if;
  perform my_layout(p.place, p.person is not null);
  delete from part where id = part_;
end $$;
-- All of my own changes to one of the place's parts. With none it's as the place has it.
create function my_part(part_ bigint, hidden_ boolean default null, within_ bigint default null, rank_ text default null, options_ jsonb default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare p part; me bigint := consent('see');
begin
  select * into p from part where id = part_ and person is null;
  if not found then perform refuse('AN404', 'there is nothing here'); end if;
  perform my_layout(p.place, true);
  perform good_within(part_, within_, p.place, p.layout, me);
  delete from part_mine where person = me and part = part_;
  if num_nonnulls(hidden_, within_, rank_, options_) > 0 then
    insert into part_mine (person, part, hidden, within, rank, options) values (me, part_, hidden_, within_, rank_, options_);
  end if;
end $$;
-- Parts one inside another, as {"id"?, "module", "options"?, "parts"?: […]}, in the order they come. Gives the ids of all of them.
create function lay(parts_ jsonb, place_ bigint, layout_ text, person_ bigint, within_ bigint) returns bigint[] language plpgsql set search_path = public, pg_temp as $$
declare e record; id_ bigint; all_ bigint[] := '{}';
begin
  if jsonb_typeof(parts_) <> 'array' then perform refuse('AN400', 'parts are a list'); end if;
  for e in select x.v, lpad(x.n::text, 9, '0') as rank from jsonb_array_elements(parts_) with ordinality x(v, n) loop
    if e.v ->> 'module' is null then perform refuse('AN400', 'a part needs a module'); end if;
    update part set module = e.v ->> 'module', options = coalesce(e.v -> 'options', '{}'), within = within_, rank = e.rank
      where id = (e.v ->> 'id')::bigint and place = place_ and layout = layout_ and person is not distinct from person_ and id <> coalesce(within_, 0) returning id into id_;
    if not found then
      insert into part (place, within, rank, module, options, layout, person) values (place_, within_, e.rank, e.v ->> 'module', coalesce(e.v -> 'options', '{}'), layout_, person_) returning id into id_;
    end if;
    all_ := all_ || id_ || lay(coalesce(nullif(e.v -> 'parts', 'null'), '[]'), place_, layout_, person_, id_);
  end loop;
  return all_;
end $$;
-- The whole of a layout: the place's, or with `mine_` my own beside it. Parts given with their id stay who they are, so others'
-- changes to those stay too; those left out go.
create function set_layout(place_ bigint, parts_ jsonb, layout_ text default '', mine_ boolean default false) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare person_ bigint := my_layout(place_, mine_); all_ bigint[] := lay(parts_, place_, layout_, person_, null);
begin
  if cardinality(all_) <> (select count(distinct x) from unnest(all_) x) then perform refuse('AN400', 'a part is in here twice'); end if;
  delete from part where place = place_ and layout = layout_ and person is not distinct from person_ and id <> all (all_);
  if not mine_ then perform note_deed('changed the layout', place_, null, nullif(layout_, '')); end if;
end $$;
-- Mine back to how the place has it.
create function reset_layout(place_ bigint, layout_ text default '') returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('see');
begin
  delete from part where place = place_ and layout = layout_ and person = me;
  delete from part_mine m using part p where m.person = me and p.id = m.part and p.place = place_ and p.layout = layout_;
end $$;

-- 6. Events.

alter table event add column place_in bigint references thing on delete set null,
  -- Where its clock is, as in the IANA database: a weekly event stays at its hour when the clocks change.
  add column zone text,
  -- An RRULE of RFC 5545, without the name in front.
  add column repeats text,
  -- When the last of them is over. Null for one that goes on, or doesn't repeat.
  add column last timestamptz;
create index event_place_in on event (place_in);
comment on column event.place_in is 'The place here where it happens; `place_name` is one anywhere else';

create function good_event(place_in_ bigint, zone_ text) returns void language plpgsql stable set search_path = public, pg_temp as $$
begin
  if place_in_ is not null then perform need('see', place_in_); end if;
  if zone_ is not null and not exists (select 1 from pg_timezone_names where name = zone_) then perform refuse('AN400', 'that is not a time zone'); end if;
end $$;
create function create_event(place_ bigint, name_ text, starts_ timestamptz, ends_ timestamptz default null, text_ text default null, place_name_ text default null,
  place_in_ bigint default null, picture_ bigint default null, zone_ text default null, repeats_ text default null, last_ timestamptz default null, key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint;
begin
  perform good_event(place_in_, zone_);
  if ends_ < starts_ then perform refuse('AN400', 'it ends before it starts'); end if;
  id_ := say(place_, text_, name_, key_ => key_);
  insert into event (thing, starts, ends, place_name, place_in, zone, repeats, last) values (id_, starts_, ends_, place_name_, place_in_, zone_, repeats_, last_);
  if picture_ is not null then perform set_picture(id_, 'cover', picture_); end if;
  return id_;
end $$;
-- All of when and where. Its name and words are changed like any thing's.
create function change_event(event_ bigint, starts_ timestamptz, ends_ timestamptz default null, place_name_ text default null, place_in_ bigint default null,
  zone_ text default null, repeats_ text default null, last_ timestamptz default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('edit', event_);
  perform good_event(place_in_, zone_);
  if ends_ < starts_ then perform refuse('AN400', 'it ends before it starts'); end if;
  update event set starts = starts_, ends = ends_, place_name = place_name_, place_in = place_in_, zone = zone_, repeats = repeats_, last = last_ where thing = event_;
  if not found then perform refuse('AN404', 'there is nothing here'); end if;
end $$;
create function cancel_event(event_ bigint, yes_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('edit', event_);
  update event set canceled = yes_ where thing = event_;
  if not found then perform refuse('AN404', 'there is nothing here'); end if;
end $$;
-- As in 0009; null takes the answer back.
create or replace function rsvp(event_ bigint, answer_ text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('react', event_);
begin
  if answer_ is null then delete from going where event = event_ and person = me;
  else insert into going values (event_, me, answer_) on conflict (event, person) do update set answer = excluded.answer, at = now(); end if;
end $$;

-- 7. Labels a place offers for what's in it.

-- It's a thing in the place that offers it, named like any other, and in the order the place has it.
create table label (
  thing bigint primary key,
  emoji text,
  background text,
  color text
);
select add_kind('label');
create table labeled (
  thing bigint not null,
  label bigint not null references label on delete cascade,
  primary key (thing, label)
);
select add_fact('labeled', 'thing', 'label');
select counts('labeled', 'label');
-- How many of a place's labels one thing in it may have. Without a row, any number.
create table label_limit (
  place bigint primary key,
  most int not null check (most > 0)
);
select add_fact('label_limit', 'place');
create function add_label(place_ bigint, name_ text, emoji_ text default null, background_ text default null, color_ text default null, rank_ text default null, key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint;
begin
  perform need('edit', place_);
  id_ := new_thing(key_);
  insert into named values (id_, name_);
  insert into label values (id_, nullif(emoji_, ''), background_, color_);
  perform put(id_, place_, true, rank_, true);
  perform note_deed('made a label', id_, place_);
  return id_;
end $$;
-- All of what it looks like.
create function change_label(label_ bigint, name_ text, emoji_ text default null, background_ text default null, color_ text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('edit', label_);
  update label set emoji = nullif(emoji_, ''), background = background_, color = color_ where thing = label_;
  if not found then perform refuse('AN404', 'there is nothing here'); end if;
  insert into named values (label_, name_) on conflict (thing) do update set name = excluded.name;
end $$;
create function limit_labels(place_ bigint, most_ int default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('edit', place_);
  if most_ is null then delete from label_limit where place = place_;
  else insert into label_limit values (place_, most_) on conflict (place) do update set most = excluded.most; end if;
end $$;
-- All of the labels something has. Its author says, or whoever arranges a place it's in.
create function label_it(thing_ bigint, labels_ bigint[]) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('add'); places_ bigint[] := (above(thing_))[2:]; most_ int;
begin
  -- One change to a thing's labels at a time.
  perform 1 from thing where id = thing_ for no key update;
  if (select author from thing where id = thing_) is distinct from me then perform need('arrange', thing_); end if;
  if exists (select 1 from unnest(labels_) l where not exists (select 1 from labeled h where h.thing = thing_ and h.label = l)
      and not exists (select 1 from label b join placed p on p.thing = b.thing and p.shares and p.plain where b.thing = l and p.place = any (places_))) then
    perform refuse('AN404', 'that label is not from here');
  end if;
  select min(x.most) into most_ from label_limit x where x.place = any (places_)
    and (select count(*) from unnest(labels_) l join placed p on p.thing = l and p.place = x.place) > x.most;
  if most_ is not null then perform refuse('AN409', format('no more than %s of these', most_)); end if;
  delete from labeled where thing = thing_ and label <> all (labels_);
  insert into labeled select distinct thing_, l from unnest(labels_) l on conflict do nothing;
end $$;

-- 8. Emoji of a place's own: a picture with a name there.

create table emoji (
  thing bigint primary key,
  place bigint not null references thing on delete cascade,
  name text collate "C" not null check (name <> ''),
  unique (place, name)
);
select add_kind('emoji');
create function add_emoji(place_ bigint, name_ text, picture_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('edit', place_);
  if not exists (select 1 from media where thing = picture_) then perform refuse('AN404', 'there is no picture'); end if;
  insert into emoji values (picture_, place_, name_) on conflict do nothing;
  if not found then perform refuse('AN409', 'that name is taken'); end if;
  perform put(picture_, place_, true, null, true);
  perform note_deed('made an emoji', picture_, place_, name_);
end $$;
create function rename_emoji(emoji_ bigint, name_ text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('edit', emoji_);
  begin update emoji set name = name_ where thing = emoji_;
  exception when unique_violation then perform refuse('AN409', 'that name is taken'); end;
  perform note_deed('renamed an emoji', emoji_, null, name_);
end $$;

-- 9. Places a person keeps: saved things, a list of people, highlights, a notebook.

create table list (
  thing bigint primary key,
  about text,
  -- How it's drawn, for the client to pick a part by.
  style text not null default 'list'
);
select add_kind('list', true, 'about');
select remembers('list', 'thing');
-- `open_`: anyone may see it. `place_`: also put it somewhere, such as my own page, whose readers then see it. Things and
-- people go in it with `put`, with `shares` false for what isn't mine.
create function create_list(name_ text, about_ text default null, open_ boolean default false, style_ text default 'list', place_ bigint default null, key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint := new_thing(key_);
begin
  insert into named values (id_, name_);
  insert into list values (id_, about_, style_);
  insert into member (of, person, actor) values (id_, me(), me());
  insert into may (thing, act, stand, who) values (id_, 'enter', 'member', id_);
  if open_ then insert into may (thing, act, stand) values (id_, 'see', 'anyone'); end if;
  if place_ is not null then perform put(id_, place_, true, null, true); end if;
  return id_;
end $$;

-- 10. Pages: blocks and tables.

create table block (
  thing bigint primary key,
  -- Whatever the client draws: 'heading-1', 'to-do', 'divider'.
  type text not null,
  checked boolean not null default false
);
select add_kind('block');
create function add_block(place_ bigint, text_ text default null, type_ text default 'text', checked_ boolean default false, rank_ text default null, key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint := say(place_, coalesce(text_, ''), quiet_ => true, rank_ => rank_, key_ => key_);
begin
  insert into block values (id_, type_, checked_);
  return id_;
end $$;
-- What's null stays.
create function change_block(block_ bigint, type_ text default null, checked_ boolean default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('write', block_);
  insert into block values (block_, coalesce(type_, 'text'), coalesce(checked_, false))
    on conflict (thing) do update set type = coalesce(type_, block.type), checked = coalesce(checked_, block.checked);
end $$;

-- What's written about each thing in a place, as columns: a row is a thing there, and its values are its `detail` by these names.
create table field (
  place bigint not null,
  name text not null,
  type text not null default 'text',
  rank text collate "C" not null default '',
  primary key (place, name)
);
select add_fact('field', 'place');
create function set_field(place_ bigint, name_ text, type_ text default 'text', rank_ text default '', yes_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('edit', place_);
  if yes_ then insert into field values (place_, name_, type_, rank_) on conflict (place, name) do update set type = excluded.type, rank = excluded.rank;
  else delete from field where place = place_ and name = name_; end if;
end $$;

-- Says that one thing links to another, or no longer does. `how_`: any word but those `say` writes.
create function refer_to(thing_ bigint, target_ bigint, how_ text default 'link', yes_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('write', thing_);
  if how_ in ('reply', 'quote', 'mention', 'copy', 'forward') then perform refuse('AN400', 'that is said in another way'); end if;
  if yes_ then
    perform need('see', target_);
    insert into refers values (thing_, how_, target_) on conflict do nothing;
  else delete from refers where thing = thing_ and how = how_ and target = target_; end if;
end $$;

-- 11. Copies.

-- Where something came from, as far as whoever passed it on says. The thing itself is in `refers`, how 'forward', for those who may see it.
create table forwarded (
  thing bigint primary key,
  source text,
  at timestamptz
);
select add_fact('forwarded', 'thing');

-- Makes a copy of something and, with `deep_`, of everything in it that I may see; otherwise only of what was said along with it.
-- Of each it takes the kinds and facts registered as copied. Roles, rules, members, handles and what people said about it stay behind.
create function copy_to(thing_ bigint, place_ bigint, how_ text, deep_ boolean, rank_ text, key_ uuid) returns bigint language plpgsql set search_path = public, pg_temp as $$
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
  insert into said (thing, body) select m.new, s.body from said s join unnest(olds, news) m(old, new) on m.old = s.thing;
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
end $$;
create function copy_thing(thing_ bigint, place_ bigint, name_ text default null, rank_ text default null, key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint := copy_to(thing_, place_, 'copy', true, rank_, key_);
begin
  if name_ is not null then insert into named values (id_, name_) on conflict (thing) do update set name = excluded.name; end if;
  return id_;
end $$;
-- Says again somewhere what was said elsewhere, its pictures too, for people who may not see the original. `named_`: whether to
-- say where it's from.
create function forward(thing_ bigint, place_ bigint, named_ boolean default true, key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint := copy_to(thing_, place_, 'forward', false, null, key_);
begin
  insert into forwarded select id_, case when named_ then (select n.name from placed p join named n on n.thing = p.place where p.thing = thing_ and p.shares limit 1) end, coalesce(t.dated, t.made_at) from thing t where t.id = thing_;
  return id_;
end $$;

-- What a place's writers tell its followers elsewhere. Someone who wants it in a place of theirs says
-- `when_then(place, 'published', 'forward', {"thing": "$thing", "place": theirs})`.
create table published (
  thing bigint primary key,
  person bigint not null,
  at timestamptz not null default now()
);
select add_fact('published', 'thing', 'person');
create function publish(thing_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin insert into published values (thing_, need('edit', thing_)) on conflict do nothing; end $$;

-- 12. Invitations.

alter table invite add column used int not null default 0;
-- While a row is here, none of a place's invitations work.
create table invites_paused (
  place bigint primary key,
  until timestamptz
);
select add_fact('invites_paused', 'place');
create function pause_invites(place_ bigint, yes_ boolean default true, until_ timestamptz default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('moderate', place_);
  if yes_ then insert into invites_paused values (place_, until_) on conflict (place) do update set until = excluded.until;
  else delete from invites_paused where place = place_; end if;
  perform note_deed(case when yes_ then 'paused invitations' else 'opened invitations' end, place_, place_);
end $$;
create function end_invite(code_ text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('invite'); i invite;
begin
  select * into i from invite where code = code_;
  if not found or (i.actor is distinct from me and not can(me, 'see', i."to")) then perform refuse('AN404', 'there is nothing here'); end if;
  if i.actor is distinct from me then perform need('moderate', i."to"); end if;
  delete from invite where code = code_;
  perform note_deed('ended an invitation', i.actor, i."to");
end $$;
create or replace function use_invite(code_ text) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('join'); i invite;
begin
  update invite set uses_left = uses_left - 1, used = used + 1 where code = code_ and (until is null or until > now()) and uses_left is distinct from 0
    and not exists (select 1 from invites_paused z where z.place = "to" and (z.until is null or z.until > now())) returning * into i;
  if not found then perform refuse('AN410', 'this invite no longer works'); end if;
  if exists (select 1 from may where thing = i."to" and stand = 'self' and who = me and act = 'enter' and not yes and (until is null or until > now())) then
    perform refuse('AN410', 'this invite no longer works');
  end if;
  perform come_in(me, i."to", i.actor);
  insert into member (of, person, actor) select role, me, i.actor from invite_role where code = code_ on conflict do nothing;
  return i."to";
end $$;
create or replace function come_in(person_ bigint, place_ bigint, by_ bigint) returns void language plpgsql volatile set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from member where of = place_ and person = person_ and until is null) then
    insert into member (of, person, actor) values (place_, person_, by_) on conflict (of, person) do update set until = null;
    if exists (select 1 from community where thing = place_) then perform note_deed(case when by_ = person_ then 'joined' else 'was let in' end, person_, place_); end if;
  end if;
  delete from asked where "to" = place_ and person = person_;
  delete from invited where "to" = place_ and person = person_;
end $$;

-- Lets someone back who was banned or quieted. They don't come back by it.
create function let_back(place_ bigint, person_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('expel', place_);
begin
  delete from may where thing = place_ and stand = 'self' and who = person_ and not yes and act in ('enter', 'join', 'ask', 'add', 'suggest', 'react');
  if not found then perform refuse('AN404', 'they are not kept out'); end if;
  insert into deed (who, did, thing, place) values (me, 'let back', person_, place_);
end $$;

-- 13. Between people.

create index follow_since on follow (place, since desc);

-- A request someone doesn't answer and doesn't want to see. The other isn't told.
create table ignored (
  person bigint not null references thing on delete cascade,
  who bigint not null references thing on delete cascade,
  primary key (person, who)
);
create index ignored_who on ignored (who);
create function ignore(who_ bigint, yes_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('manage');
begin
  if yes_ then insert into ignored values (me, who_) on conflict do nothing;
  else delete from ignored where person = me and who = who_; end if;
end $$;
-- As in 0009. Ending a friendship ends both sides of it, or theirs would be a request I never got.
create or replace function approve(person_ bigint, yes_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('manage');
begin
  if yes_ then
    if exists (select 1 from refuses where person = person_ and who = me and act <> 'openly') then perform refuse('AN404', 'there is nothing here'); end if;
    insert into approved values (me, person_) on conflict do nothing;
    delete from ignored where person = me and who = person_;
  else
    delete from approved where person = me and who = person_;
    if found then delete from approved where person = person_ and who = me; end if;
  end if;
end $$;

-- What they put in anything of mine, only they see until I let it stay, and I'm told of nothing they do. They aren't told either.
insert into act (name, about) values ('openly', 'put things in it for others to see at once');
create function restrict_them(who_ bigint, yes_ boolean default true, until_ timestamptz default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('manage');
begin
  if yes_ then insert into refuses (person, who, act, until) values (me, who_, 'openly', until_) on conflict (person, who, act) do update set until = excluded.until;
  else delete from refuses where person = me and who = who_ and act = 'openly'; end if;
end $$;
create or replace function put(thing_ bigint, place_ bigint, shares_ boolean default true, rank_ text default null,
  quiet_ boolean default false, until_ timestamptz default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint; held_ boolean := false;
begin
  me := consent('add');
  if not can(me, 'add', place_) then
    me := need('suggest', place_);
    held_ := true;
  end if;
  perform ours(place_);
  if shares_ and (select author from thing where id = thing_) is distinct from me then perform need('manage', thing_);
  elsif not shares_ then perform need('see', thing_); end if;
  -- Held back by whoever it's in something of.
  if (select true from refuses r where r.who = me and r.act = 'openly' and (r.until is null or r.until > now())
      and r.person in (select x from unnest(above(place_)) a(id) join thing t on t.id = a.id, unnest(array[t.id, t.author]) x) limit 1) then held_ := true; end if;
  insert into placed (thing, place, actor, shares, quiet, held, until, rank) values (thing_, place_, me, shares_, quiet_, held_, until_, rank_)
    on conflict (thing, place) do nothing;
  if not found then perform refuse('AN409', 'it is already there'); end if;
end $$;

-- 14. New in a place: what it says to them and asks them. The questions are polls there, and what an answer gives is said
-- with `include(role, answer, 'chose')`.

create table welcome (
  place bigint primary key,
  words text,
  -- Whether it's shown to those who come.
  given boolean not null default true
);
select add_fact('welcome', 'place');
create table guideline (
  place bigint not null,
  n int not null,
  body text not null,
  primary key (place, n)
);
select add_fact('guideline', 'place');
create table asks (
  place bigint not null,
  poll bigint not null references poll on delete cascade,
  required boolean not null default false,
  -- Before they come in, not once they're there.
  first boolean not null default true,
  rank text collate "C" not null default '',
  primary key (place, poll)
);
select add_fact('asks', 'place', 'poll');
-- Channels everyone who comes is shown.
create table starts_with (
  place bigint not null,
  channel bigint not null,
  primary key (place, channel)
);
select add_fact('starts_with', 'place', 'channel');
create table agreed (
  place bigint not null,
  person bigint not null,
  at timestamptz not null default now(),
  primary key (place, person)
);
select add_fact('agreed', 'place', 'person');
select add_standing('agreed', 'agreed', 'place', 'person');
-- All of what it says, and which channels it starts with.
create function set_welcome(place_ bigint, words_ text default null, given_ boolean default true, guidelines_ text[] default '{}', channels_ bigint[] default '{}') returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare c bigint;
begin
  perform need('edit', place_);
  insert into welcome values (place_, words_, given_) on conflict (place) do update set words = excluded.words, given = excluded.given;
  delete from guideline where place = place_ and n > cardinality(guidelines_);
  insert into guideline select place_, g.n, g.body from unnest(guidelines_) with ordinality g(body, n) on conflict (place, n) do update set body = excluded.body where guideline.body <> excluded.body;
  foreach c in array channels_ loop perform need('see', c); end loop;
  delete from starts_with where place = place_ and channel <> all (channels_);
  insert into starts_with select place_, x from unnest(channels_) x on conflict do nothing;
  perform note_deed('changed the welcome', place_, place_);
end $$;
create function ask_newcomers(place_ bigint, poll_ bigint, required_ boolean default false, first_ boolean default true, rank_ text default '', yes_ boolean default true) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('edit', place_);
  if yes_ then
    perform need('see', poll_);
    if not exists (select 1 from poll where thing = poll_) then perform refuse('AN404', 'there is nothing here'); end if;
    insert into asks values (place_, poll_, required_, first_, rank_) on conflict (place, poll) do update set required = excluded.required, first = excluded.first, rank = excluded.rank;
  else delete from asks where place = place_ and poll = poll_; end if;
end $$;
create function agree(place_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin insert into agreed values (place_, need('see', place_)) on conflict do nothing; end $$;
-- As in 0009. What they answered when they came goes with them, since it can give them a role.
create or replace function part_from(person_ bigint, place_ bigint) returns void language sql volatile set search_path = public, pg_temp as $$
  delete from member m where m.person = person_ and (m.of = place_
    or m.of in (select p.thing from placed p join role r on r.thing = p.thing where p.place = place_));
  delete from chose c using asks a where a.place = place_ and c.poll = a.poll and c.person = person_;
  delete from agreed where place = place_ and person = person_;
$$;

-- 15. Content only its readers can read.

alter table epoch_key add column actor bigint;
-- `cipher_`: in base64. `part_`: the kind it stands in for. In place of what was there, plain or sealed.
create function seal(thing_ bigint, epoch_ int, format_ text, cipher_ text, part_ text default 'said') returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('write', thing_);
  if part_ = 'said' then delete from said where thing = thing_; elsif part_ = 'named' then delete from named where thing = thing_; end if;
  -- What it said before is as plain.
  delete from history where thing = thing_ and tbl = to_regclass(part_);
  insert into sealed values (thing_, part_, epoch_, format_, decode(cipher_, 'base64')) on conflict (thing, part) do update set epoch = excluded.epoch, format = excluded.format, cipher = excluded.cipher;
end $$;
create function say_sealed(place_ bigint, epoch_ int, format_ text, cipher_ text, reply_to_ bigint default null, with_ bigint[] default '{}', until_ timestamptz default null, key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint := say(place_, reply_to_ => reply_to_, with_ => with_, until_ => until_, key_ => key_);
begin
  insert into sealed values (id_, 'said', epoch_, format_, decode(cipher_, 'base64'));
  return id_;
end $$;
-- The key of an epoch, wrapped to each reader: {"<their key>": "<base64>"}. The first for a reader stays.
create function share_epoch(place_ bigint, epoch_ int, wrapped_ jsonb) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('add', place_);
begin
  if exists (select 1 from jsonb_object_keys(wrapped_) k where not exists (select 1 from thing where key = k::uuid)) then perform refuse('AN404', 'there is nothing here'); end if;
  insert into epoch_key (place, epoch, reader, wrapped, actor) select place_, epoch_, t.id, decode(w.value, 'base64'), me from jsonb_each_text(wrapped_) w join thing t on t.key = w.key::uuid
    on conflict do nothing;
end $$;
-- Erases what an epoch sealed for everyone who doesn't have its key elsewhere.
create function drop_epoch(place_ bigint, epoch_ int) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('manage', place_);
  delete from epoch_key where place = place_ and epoch = epoch_;
end $$;

-- 16. Mine.

create function cancel_later(id_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from later where id = id_ and person = consent('add') and heard is null;
  if not found then perform refuse('AN404', 'there is nothing here'); end if;
end $$;

-- 17. What a card shows besides.

alter table said add column edited_at timestamptz;
create or replace function edit(thing_ bigint, text_ text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('write', thing_);
  insert into said (thing, body) values (thing_, text_) on conflict (thing) do update set body = excluded.body, version = said.version + 1, edited_at = now();
end $$;
create or replace function take_edit(thing_ bigint, version_ int, format_ text, edit_ bytea, body_ text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('write', thing_);
begin
  update said set body = body_, version = version_, edited_at = now() where thing = thing_ and version = version_ - 1;
  if not found then perform refuse('AN409', 'someone else''s edit came first'); end if;
  insert into said_edit (thing, version, actor, format, edit) values (thing_, version_, me, format_, edit_);
end $$;

-- Putting someone's thing on one's own page without opening it is a repost, and counted. Any other place that points at it is
-- nobody's business: it may be a private list.
create function repost_counted() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then perform bump(new.thing, 'repost', '', 1, null); else perform bump(old.thing, 'repost', '', -1, null); end if;
  return null;
end $$;
create trigger repost_added after insert on placed for each row when (not new.shares and new.place = new.actor) execute function repost_counted();
create trigger repost_removed after delete on placed for each row when (not old.shares and old.place = old.actor) execute function repost_counted();
insert into tally (thing, what, slot, n) select thing, 'repost', 0, count(*) from placed where not shares and place = actor group by thing;
-- Where someone put a pointer to a thing: their own page (a repost), a list of theirs. It's one more thing they said about it.
create index placed_by on placed (actor, thing) include (place) where not shares;
create or replace function marks_again() returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare body text; names text[]; bodies text[];
begin
  select string_agg(format('select %L::text as what, x.%I as thing, x.person, to_jsonb(x) - %3$L - ''person'' as said from %4$s x', m.what, m.about, m.about, m.tbl), ' union all ' order by m.what)
    into body from mark m;
  execute 'create or replace view public.marks as ' || body;
  select array_agg(m.what order by m.what), array_agg(format($f$select got || coalesce(jsonb_agg(to_jsonb(x) - %L - 'person' || jsonb_build_object('what', %L)), '[]') into got from %s x where x.%I = thing_ and x.person = me;$f$,
      m.about, m.what, (select format('%I.%I', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = m.tbl), m.about) order by m.what)
    into names, bodies from mark m;
  execute format('create or replace function public.marks_of(me bigint, thing_ bigint, counted text[]) returns jsonb language plpgsql stable parallel safe as %L',
    'declare got jsonb; w text; begin if me is null then return null; end if;
     select coalesce(jsonb_agg(jsonb_build_object(''what'', ''kept'', ''place'', p.place)), ''[]'') into got from public.placed p where p.actor = me and p.thing = thing_ and not p.shares;
     for w in select unnest(counted) union select k.what from public.marked k where k.thing = thing_ order by 1 loop ' || coalesce(by_halves('w', names, bodies), 'null;') || ' end loop;
     return nullif(got, ''[]''); end');
end $$;
select marks_again();

drop function card(bigint, bigint, bigint);
create function card(me bigint, thing_ bigint, place_ bigint)
returns table (key uuid, author bigint, author_name text, made_at timestamptz, dated timestamptz, name text, body text, kinds int[], counts jsonb, mine jsonb, profile bigint, edited_at timestamptz)
language sql stable parallel safe as $$
  -- How its author is known is looked up here and not joined: with more tables in one `from` than `join_collapse_limit`,
  -- Postgres stops looking for the order that starts with the few things a list is about, and reads all there are.
  select t.key, t.author, coalesce(
      (select coalesce(k.name, (select x.name from public.named x where x.thing = k.profile)) from public.known_as k where k.person = t.author and k.place = place_),
      (select coalesce(w.name, (select x.name from public.named x where x.thing = w.profile)) from public.known_as w where w.person = t.author and w.place = 1), a.name), t.made_at, t.dated, n.name, s.body,
    array(select i.kind from public.is_a i where i.thing = t.id),
    public.counts_of(t.id),
    public.marks_of(me, t.id, array(select distinct y.what from public.tally y where y.thing = t.id)),
    coalesce((select k.profile from public.known_as k where k.person = t.author and k.place = place_), (select w.profile from public.known_as w where w.person = t.author and w.place = 1)),
    s.edited_at
  from public.thing t
    left join public.named n on n.thing = t.id
    left join public.said s on s.thing = t.id
    left join public.named a on a.thing = t.author
  where t.id = thing_
$$;

select travels('detail'), travels('labeled', true, false), travels('pictured'), travels('field'), travels('label_limit'), travels('forwarded', true, false), travels('published', true, false);
select travels(t::regclass, false, true) from unnest('{named,channel,community,media,event,poll,block,list}'::text[]) t;

insert into act (name, fn, apart) select v.n, p.oid::regprocedure, false from (values
  ('describe_media', 'describe_media'), ('set_picture', 'set_picture'), ('set_detail', 'set_detail'),
  ('be_known_as', 'be_known_as'), ('set_detail_here', 'set_detail_here'), ('call_here', 'call_here'), ('end_poll', 'end_poll'), ('start_thread', 'start_thread'),
  ('close_channel', 'close_channel'), ('describe', 'describe'), ('change_role', 'change_role'), ('include', 'include'), ('rank_by', 'rank_by'), ('set_sheet', 'set_sheet'),
  ('add_part', 'add_part'), ('change_part', 'change_part'), ('remove_part', 'remove_part'), ('my_part', 'my_part'), ('set_layout', 'set_layout'), ('reset_layout', 'reset_layout'),
  ('create_event', 'create_event'), ('change_event', 'change_event'), ('cancel_event', 'cancel_event'), ('add_label', 'add_label'), ('change_label', 'change_label'),
  ('limit_labels', 'limit_labels'), ('label_it', 'label_it'), ('add_emoji', 'add_emoji'), ('rename_emoji', 'rename_emoji'), ('create_list', 'create_list'),
  ('add_block', 'add_block'), ('change_block', 'change_block'), ('set_field', 'set_field'), ('refer_to', 'refer_to'), ('copy', 'copy_thing'), ('forward', 'forward'), ('publish', 'publish'),
  ('pause_invites', 'pause_invites'), ('end_invite', 'end_invite'), ('let_back', 'let_back'), ('ignore', 'ignore'), ('restrict', 'restrict_them'),
  ('set_welcome', 'set_welcome'), ('ask_newcomers', 'ask_newcomers'), ('agree', 'agree'), ('seal', 'seal'), ('say_sealed', 'say_sealed'), ('share_epoch', 'share_epoch'), ('drop_epoch', 'drop_epoch'),
  ('cancel_later', 'cancel_later')) v(n, f) join pg_proc p on p.proname = v.f and p.pronamespace = 'public'::regnamespace;
-- A server that was here before this made its own.
insert into act (name, fn, about) select 'add_media', p.oid::regprocedure, 'make a thing of a file' from pg_proc p where p.proname = 'add_media' and p.pronamespace = 'public'::regnamespace
  on conflict (name) do update set fn = excluded.fn;
update act a set fn = p.oid::regprocedure from (values ('say', 'say'), ('open_poll', 'open_poll'), ('create_channel', 'create_channel'), ('hear', 'hear')) v(n, f)
  join pg_proc p on p.proname = v.f and p.pronamespace = 'public'::regnamespace where a.name = v.n;
-- Changes one's own act for a newer function, which is also how a server that brings its own `add_media` finds one here.
create or replace function add_act(name_ text, fn_ regproc, uses text[] default '{}', about_ text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform must_own_fn(fn_);
  insert into act (name, about, fn) values (name_, about_, fn_::oid::regprocedure) on conflict (name) do update set fn = excluded.fn, about = coalesce(excluded.about, act.about)
    where (select p.proowner from pg_proc p where p.oid = act.fn) = (select p.proowner from pg_proc p where p.oid = fn_::oid);
  if not found then perform refuse('AN409', 'that name is taken'); end if;
  delete from act_uses where act = name_;
  insert into act_uses select name_, u from unnest(uses) u;
end $$;

grant execute on function say(bigint, text, text, bigint, bigint, bigint[], bigint[], boolean, timestamptz, timestamptz, text, uuid, boolean, boolean), travels(regclass, boolean, boolean) to maker;
grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;
