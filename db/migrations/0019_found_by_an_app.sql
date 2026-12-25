-- What moving an app to this schema turned up.

-- 1. Who stands above whom counts for everything done to a role or a person, wherever in a place it's done.
-- How high someone stands in a place, from the outermost place it's in to itself: a community before its channels.
create function ranks_of(person_ bigint, place_ bigint) returns int[] language sql stable set search_path = public, pg_temp as $$
  with recursive up(id, depth) as (select place_, 0 union all select x.place, up.depth + 1 from up, lateral (select p.place from placed p where p.thing = up.id and p.shares offset 0) x)
    cycle id set again using path
  select array_agg(rank_of(person_, u.id) order by u.depth desc, u.id) from (select id, max(depth) as depth from up where not again group by id) u
$$;
create function is_below(person_ bigint, me bigint, place_ bigint) returns boolean language sql stable set search_path = public, pg_temp as $$
  select ranks_of(me, place_) < ranks_of(person_, place_)
$$;
create function has_no_rank(person_ bigint, place_ bigint) returns boolean language sql stable set search_path = public, pg_temp as $$
  select 2147483647 = all (ranks_of(person_, place_))
$$;

-- Whatever is done to a role needs one that's above it, besides the right to do it.
create or replace function need(act_ text, thing_ bigint) returns bigint language plpgsql stable security definer set search_path = public, pg_temp as $$
declare who bigint := consent(act_);
begin
  if not can(who, act_, thing_) then
    if can(who, 'see', thing_) then
      perform refuse('AN403', format('you may not %s this', act_));
    else
      perform refuse('AN404', 'there is nothing here');
    end if;
  end if;
  if act_ <> 'see' then
    perform ours(thing_);
    if act_ not in ('call', 'members', 'react') and exists (select 1 from role where thing = thing_) then perform role_place(thing_); end if;
  end if;
  return who;
end $$;

-- Whether I may say what this one, or those with this role, may do with `thing_`. On what I made it's mine to say.
create function mine_to_say(thing_ bigint, stand_ text, who_ bigint) returns void language plpgsql stable set search_path = public, pg_temp as $$
declare me bigint := me(); home bigint; rank_ int;
begin
  if (select author from thing where id = thing_) = me then return; end if;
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
end $$;

create or replace function allow(thing_ bigint, act_ text, stand_ text, who_ bigint default 1, yes_ boolean default true, reach_ text default 'both'::text, until_ timestamptz default NULL, weight_ integer default 0) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('rule', thing_);
  if not is_everyones(thing_) then perform need(act_, thing_); end if;
  perform mine_to_say(thing_, stand_, who_);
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
create or replace function no_rule(thing_ bigint, act_ text, stand_ text, who_ bigint default 1, reach_ text default 'both') returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('rule', thing_);
  perform mine_to_say(thing_, stand_, who_);
  delete from may where thing = thing_ and act = act_ and stand = stand_ and who = who_ and reach = reach_;
  perform still_run(thing_);
end $$;

create or replace function quiet_down(place_ bigint, person_ bigint, until_ timestamptz, why_ text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('moderate', place_);
begin
  if not is_below(person_, me, place_) then perform refuse('AN403', 'they are not below you here'); end if;
  insert into may (thing, act, stand, who, yes, until) select place_, a, 'self', person_, false, until_ from unnest('{add,suggest,react}'::text[]) a
    on conflict (thing, act, stand, who, reach) do update set yes = false, until = excluded.until;
  insert into deed (who, did, thing, place, why) values (me, 'quieted', person_, place_, why_);
end $$;
create or replace function send_away(place_ bigint, person_ bigint, ban_ boolean default false, until_ timestamptz default null, sweep_ interval default null, why_ text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('expel', place_);
begin
  -- Those with no rank can send away each other.
  if not is_below(person_, me, place_) and not (has_no_rank(person_, place_) and has_no_rank(me, place_)) then perform refuse('AN403', 'they are not below you here'); end if;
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
create or replace function let_back(place_ bigint, person_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('expel', place_);
begin
  perform mine_to_say(place_, 'self', person_);
  delete from may where thing = place_ and stand = 'self' and who = person_ and not yes and act in ('enter', 'join', 'ask', 'add', 'suggest', 'react');
  if not found then perform refuse('AN404', 'they are not kept out'); end if;
  insert into deed (who, did, thing, place) values (me, 'let back', person_, place_);
end $$;
create or replace function whom(person_ bigint, place_ bigint) returns bigint language plpgsql set search_path = public, pg_temp as $$
declare me bigint := consent('present');
begin
  if place_ <> 1 then perform need('see', place_); end if;
  if person_ is null or person_ = me then return me; end if;
  perform need('moderate', place_);
  if not is_below(person_, me, place_) then perform refuse('AN403', 'they are not below you here'); end if;
  if not exists (select 1 from member where of = place_ and person = person_) then perform refuse('AN404', 'they are not here'); end if;
  perform note_deed('changed how someone is known', person_, place_);
  return person_;
end $$;

-- A role is one place's. Put into another, whoever has it would stand high there as well.
create or replace function put(thing_ bigint, place_ bigint, shares_ boolean default true, rank_ text default null, quiet_ boolean default false, until_ timestamptz default null) returns void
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
  if exists (select 1 from role where thing = thing_) then perform refuse('AN400', 'a role belongs to one place'); end if;
  -- Held back by whoever it's in something of.
  if (select true from refuses r where r.who = me and r.act = 'openly' and (r.until is null or r.until > now())
      and r.person in (select x from unnest(above(place_)) a(id) join thing t on t.id = a.id, unnest(array[t.id, t.author]) x) limit 1) then held_ := true; end if;
  insert into placed (thing, place, actor, shares, quiet, held, until, rank) values (thing_, place_, me, shares_, quiet_, held_, until_, rank_)
    on conflict (thing, place) do nothing;
  if not found then perform refuse('AN409', 'it is already there'); end if;
end $$;
create or replace function take_out(thing_ bigint, place_ bigint, why_ text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('arrange');
begin
  if exists (select 1 from role where thing = thing_) then perform refuse('AN400', 'a role belongs to one place'); end if;
  if not exists (select 1 from placed where thing = thing_ and place = place_ and (actor = me or (select author from thing where id = thing_) = me)) then
    perform need('arrange', place_);
    insert into deed (who, did, thing, place, why) values (me, 'took out', thing_, place_, why_);
  end if;
  delete from placed where thing = thing_ and place = place_;
end $$;

-- 2. Whoever makes a channel for only some is in it too.
create or replace function create_channel(place_ bigint, name_ text, topic_ text default null, only_ bigint default null, style_ text default 'chat', rank_ text default null, key_ uuid default uuidv7(), seen_ boolean default false)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint := new_thing(key_);
begin
  perform put(id_, place_, true, rank_, true);
  insert into named values (id_, name_);
  insert into channel (thing, topic, style) values (id_, topic_, style_);
  if only_ is not null then
    insert into may (thing, act, stand, who, yes) select id_, a, 'anyone', 1, false from unnest(case when seen_ then '{add,suggest}'::text[] else '{enter}' end) a;
    -- Those of a role or another group, or one person.
    insert into may (thing, act, stand, who, yes) values (id_, 'enter', case when exists (select 1 from may m where m.thing = only_ and m.stand = 'self' and m.who = only_) then 'self' else 'member' end, only_, true);
    if not can(me(), 'add', id_) then insert into may (thing, act, stand, who, yes) values (id_, 'enter', 'self', me(), true); end if;
  end if;
  if exists (select 1 from is_a i join kind k on k.id = i.kind and k.holds where i.thing = place_) then perform note_deed('made a channel', id_, place_); end if;
  return id_;
end $$;
-- Whoever leaves a place, or is sent away, leaves the channels they were let into by name, too.
create or replace function part_from(person_ bigint, place_ bigint) returns void language sql set search_path = public, pg_temp as $$
  delete from member m where m.person = person_ and (m.of = place_
    or m.of in (select p.thing from placed p join role r on r.thing = p.thing where p.place = place_));
  delete from may m where m.stand = 'self' and m.who = person_ and m.yes and m.thing in (select p.thing from placed p join channel c on c.thing = p.thing where p.place = place_ and p.shares);
  delete from chose c using asks a where a.place = place_ and c.poll = a.poll and c.person = person_;
  delete from agreed where place = place_ and person = person_;
$$;

-- 3. Pinning, and calling whoever is here, in a conversation or a group, whose members can't take out what others said.
create or replace function pin(place_ bigint, thing_ bigint, yes_ boolean default true, rank_ text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('arrange');
begin
  if not can(me, 'arrange', place_) and can(me, 'pin', place_) then perform ours(place_); else perform need('arrange', place_); end if;
  if yes_ then
    perform need('see', thing_);
    insert into pinned (place, thing, actor, rank) values (place_, thing_, me, rank_) on conflict (place, thing) do update set rank = excluded.rank;
  else delete from pinned where place = place_ and thing = thing_; end if;
  insert into deed (who, did, thing, place) values (me, case when yes_ then 'pinned' else 'unpinned' end, thing_, place_);
end $$;
create or replace function converse(with_ bigint[], key_ uuid default uuidv7()) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('add'); all_ bigint[]; id_ bigint; w bigint;
begin
  select array_agg(distinct p order by p) into all_ from unnest(with_ || me) p;
  select thing into id_ from between_us where people = all_;
  if found then return id_; end if;
  foreach w in array all_ loop
    if w <> me then perform need('reach', w); end if;
  end loop;
  -- Nobody made it: it's between them.
  insert into thing (key, author) values (key_, null) returning id into id_;
  insert into between_us values (id_, all_) on conflict (people) do nothing;
  if not found then
    delete from thing where id = id_;
    select thing into id_ from between_us where people = all_;
    return id_;
  end if;
  insert into member (of, person, actor) select id_, p, me from unnest(all_) p;
  insert into may (thing, act, stand, who) select id_, a, 'member', id_ from unnest('{enter,style,pin,call}'::text[]) a;
  return id_;
end $$;
create or replace function start_group(name_ text, people_ bigint[], key_ uuid default uuidv7(), run_by_ bigint[] default null) returns bigint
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
    (id_, 'edit', 'member', id_, 'itself'), (id_, 'invite', 'member', id_, 'both'), (id_, 'pin', 'member', id_, 'both'), (id_, 'call', 'member', id_, 'both');
  insert into may (thing, act, stand, who, reach)
    select id_, a, case when run_by_ = '{}' or run_by_ is null then 'member' else 'self' end, p, 'itself'
    from unnest('{expel,rule}'::text[]) a, unnest(coalesce(nullif(run_by_, '{}'), array[id_])) p on conflict do nothing;
  return id_;
end $$;
insert into may (thing, act, stand, who)
  select c.id, a, 'member', c.id from (select thing from between_us union select thing from channel where style = 'group') c(id), unnest('{pin,call}'::text[]) a
  where exists (select 1 from may m where m.thing = c.id and m.act = 'enter' and m.stand = 'member' and m.who = c.id) on conflict do nothing;

-- 4. Someone mentioned by a change is told, as when it was said. Null leaves the mentions as they are.
create function mention(thing_ bigint, place_ bigint, who_ bigint, tell_ boolean) returns void language plpgsql set search_path = public, pg_temp as $$
begin
  if exists (select 1 from member where of = who_) and not exists (select 1 from role where thing = who_ and mentionable) then perform need('call', place_); end if;
  insert into refers (thing, how, target, quiet) values (thing_, 'mention', who_, not tell_) on conflict do nothing;
end $$;
drop function edit(bigint, text);
create function edit(thing_ bigint, text_ text, mentions_ bigint[] default null, tell_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare m bigint; place_ bigint;
begin
  perform need('write', thing_);
  insert into said (thing, body) values (thing_, text_) on conflict (thing) do update set body = excluded.body, version = said.version + 1, edited_at = now()
    where said.body is distinct from excluded.body;
  if mentions_ is null then return; end if;
  delete from refers where thing = thing_ and how = 'mention' and target <> all (mentions_);
  select p.place into place_ from placed p where p.thing = thing_ and p.shares order by p.pos limit 1;
  for m in select x from unnest(mentions_) x where not exists (select 1 from refers r where r.thing = thing_ and r.how = 'mention' and r.target = x) loop
    perform mention(thing_, coalesce(place_, thing_), m, tell_);
  end loop;
end $$;
update act set fn = 'edit'::regproc::oid::regprocedure where name = 'change';

-- 5. What's kept of what was done: also what it was done with, and what something was called that is gone.
-- `other`: the role that was given or taken, the group that was let in, the role an invitation gives.
-- `called`: null where not everyone who saw the place could see it.
alter table deed add column other bigint, add column called text;
insert into points_at values ('deed', 'other');
create index deed_other on deed (other) where other is not null;
drop function note_deed(text, bigint, bigint, text);
create function note_deed(did_ text, thing_ bigint, place_ bigint default null, why_ text default null, other_ bigint default null) returns void language sql set search_path = public, pg_temp as $$
  insert into deed (who, did, thing, place, why, other) values (me(), did_, thing_, coalesce(place_, (select p.place from placed p where p.thing = thing_ and p.shares limit 1), thing_), why_, other_)
$$;
create or replace function remove(thing_ bigint, why_ text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('delete', thing_); doomed bigint[]; more bigint[];
begin
  doomed := array[thing_]; more := doomed;
  loop
    select array_agg(distinct p.thing) into more from placed p where p.place = any (more) and p.shares and p.thing <> all (doomed)
      and not exists (select 1 from placed q where q.thing = p.thing and q.shares and q.place <> all (doomed))
      and not exists (select 1 from holds h where h.thing = p.thing);
    exit when more is null;
    doomed := doomed || more;
  end loop;
  insert into deed (who, did, thing, place, why, called)
    select me, 'removed', thing_, (select place from placed where thing = thing_ and shares limit 1), why_,
      (select n.name from named n where n.thing = thing_ and not exists (select 1 from may m where m.thing = thing_));
  delete from thing where id = any (doomed);
end $$;
create or replace function forget(thing_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('delete');
begin
  if exists (select 1 from thing where id = thing_) then
    perform need('manage', thing_);
  elsif not exists (select 1 from deed where thing = thing_ and who = me and did = 'removed') then
    perform refuse('AN404', 'there is nothing here');
  end if;
  delete from history where thing = thing_;
  update deed set why = null, called = null where thing = thing_;
end $$;
create or replace function give_role(role_ bigint, person_ bigint, yes_ boolean default true, until_ timestamptz default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('roles'); place_ bigint := role_place(role_);
begin
  if yes_ then
    insert into member (of, person, until, actor) values (role_, person_, until_, me) on conflict (of, person) do update set until = excluded.until;
  else delete from member where of = role_ and person = person_; end if;
  perform note_deed(case when yes_ then 'gave a role' else 'took a role' end, person_, place_, null, role_);
end $$;
create or replace function include(group_ bigint, who_ bigint, stand_ text default 'member', yes_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from role where thing = group_) then perform role_place(group_); else perform need('rule', group_); end if;
  if yes_ then
    perform need('see', who_);
    if stand_ not in ('self', 'anyone') and not exists (select 1 from standing where name = stand_) then perform refuse('AN404', 'nobody knows what that is'); end if;
    insert into includes values (group_, stand_, who_) on conflict do nothing;
  else delete from includes where of = group_ and stand = stand_ and who = who_; end if;
  perform note_deed(case when yes_ then 'took a group in' else 'left a group out' end, group_, null, stand_, who_);
end $$;
create or replace function make_invite(place_ bigint, code_ text, until_ timestamptz default null, uses_ int default null, roles_ bigint[] default '{}') returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('invite', place_); r bigint;
begin
  insert into invite (code, "to", actor, until, uses_left) values (code_, place_, me, until_, uses_);
  foreach r in array roles_ loop
    perform need('roles', place_);
    if not exists (select 1 from placed p join role x on x.thing = p.thing where p.thing = r and p.place = place_ and x.rank > rank_of(me, place_)) then
      perform refuse('AN403', 'that role is not below yours');
    end if;
    insert into invite_role values (code_, r);
  end loop;
  perform note_deed('made an invitation', me, place_, null, roles_[1]);
  return code_;
end $$;

-- 6. What someone hears about in a place they hear about in what's in it: a community's channels, a channel's threads they're in.
-- `under` is the channel a thread belongs to, also when it was started from nothing.
update channel c set under = p.place from placed p where c.joins and c.under is null and p.thing = c.thing and p.shares and exists (select 1 from channel h where h.thing = p.place);
create or replace function start_thread(on_ bigint, name_ text, text_ text default null, idle_ interval default null, style_ text default 'thread', key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('add'); id_ bigint := new_thing(key_);
begin
  perform put(id_, on_, true, null, true);
  insert into named values (id_, name_);
  insert into channel (thing, style, joins, idle, under) values (id_, style_, true, idle_,
    case when exists (select 1 from is_a i join kind k on k.id = i.kind and k.holds where i.thing = on_) then on_
      else (select p.place from placed p where p.thing = on_ and p.shares limit 1) end);
  insert into member (of, person, actor) values (id_, me, me);
  if text_ is not null then perform say(id_, text_); end if;
  return id_;
end $$;
create or replace function move(thing_ bigint, from_ bigint, to_ bigint, rank_ text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('arrange', from_); p placed;
begin
  if from_ = to_ then
    update placed set rank = rank_ where thing = thing_ and place = from_;
    if not found then perform refuse('AN404', 'it is not there any more'); end if;
    return;
  end if;
  if exists (select 1 from role where thing = thing_) then perform refuse('AN400', 'a role belongs to one place'); end if;
  perform need('add', to_);
  delete from placed where thing = thing_ and place = from_ returning * into p;
  if not found then perform refuse('AN404', 'it is not there any more'); end if;
  insert into placed (thing, place, actor, shares, quiet, rank) values (thing_, to_, p.actor, p.shares, true, rank_)
    on conflict (thing, place) do nothing;
  -- Its threads go with it, and it if it is one.
  update channel set under = to_ where under = from_ and (thing = thing_ or thing in (select x.thing from placed x where x.place = thing_ and x.shares));
  insert into deed (who, did, thing, place) values (me, 'moved', thing_, to_);
end $$;

-- A community with its channels and their threads, a channel with its threads, or only itself.
create function with_channels(place_ bigint) returns setof bigint language sql stable parallel safe rows 50 as $$
  with c(id) as materialized (select place_ union select p.thing from public.placed p join public.channel c on c.thing = p.thing
    where p.place = place_ and p.shares and exists (select 1 from public.community x where x.thing = place_))
  select id from c union select t.thing from c join public.channel t on t.under = c.id
$$;
-- The places whose every message is news to someone (`hears.why` = 'in'), and whether only from those they follow. `hear` about
-- oneself with 'in' is about all one's conversations and groups. What's said of a place itself holds there, over what's said of
-- the one it's in, and a mute stops it.
create function heard_places(me bigint) returns table (place bigint, followed boolean) language sql stable parallel safe rows 50 as $$
  with recursive said_of as materialized (select h.place, bool_or(h.yes and h.why = 'in') as yes, bool_or(h.followed and h.why = 'in') as followed from public.hears h
      where h.person = me and (h.why = 'in' or h.why = '*' and not h.yes and not exists (select 1 from public.hears i where i.person = me and i.place = h.place and i.why = 'in' and (i.until is null or i.until > now())))
        and (h.until is null or h.until > now()) group by h.place),
  muted as materialized (select m.who from public.mute m where m.person = me and (m.until is null or m.until > now())),
  down(place, followed, depth) as (
    select s.place, s.followed, 0 from said_of s where s.yes and s.place <> me
    union
    select m.of, s.followed, 0 from said_of s join public.member m on m.person = me and (m.until is null or m.until > now())
      where s.place = me and s.yes and m.of not in (select x.place from said_of x)
        and (exists (select 1 from public.between_us b where b.thing = m.of) or exists (select 1 from public.channel c where c.thing = m.of and c.style = 'group'))
    union
    select x.thing, d.followed, d.depth + 1 from down d, lateral (
      select p.thing from public.placed p join public.channel c on c.thing = p.thing where p.place = d.place and p.shares and exists (select 1 from public.community y where y.thing = d.place)
      union all
      select c.thing from public.channel c join public.member m on m.of = c.thing and m.person = me where c.under = d.place) x
      where d.place not in (select who from muted) and x.thing not in (select y.place from said_of y))
  select d.place, bool_and(d.followed) from down d where d.place not in (select who from muted) group by d.place
$$;

-- 7. How someone is known in a community is how they're known in its channels, unless they're known otherwise there.
-- The nearest place, from this one up, that they're known in by something of its own; null for none.
create function known_at(person_ bigint, place_ bigint) returns bigint language plpgsql stable parallel safe as $$
declare at_ bigint[] := array[place_]; seen_ bigint[] := at_; found_ bigint;
begin
  if place_ is null or not exists (select 1 from public.known_as k where k.person = person_ and k.place <> 1) then return null; end if;
  loop
    select k.place into found_ from public.known_as k where k.person = person_ and k.place = any (at_) and k.place <> 1 limit 1;
    if found then return found_; end if;
    select array_agg(distinct p.place) into at_ from unnest(at_) a, lateral (select x.place from public.placed x where x.thing = a and x.shares offset 0) p where p.place <> all (seen_);
    if at_ is null then return null; end if;
    seen_ := seen_ || at_;
  end loop;
end $$;
create or replace function known(person_ bigint, place_ bigint) returns table (name text, picture bigint, about text, profile bigint) language sql stable parallel safe as $$
  select coalesce(h.name, hn.name, w.name, wn.name, n.name), coalesce(h.picture, hp.picture, w.picture, wp.picture), coalesce(h.about, hs.body, w.about, ws.body, s.body), coalesce(h.profile, w.profile)
  from (select person_ as id, public.known_at(person_, place_) as at offset 0) p
    left join public.named n on n.thing = p.id left join public.said s on s.thing = p.id
    left join public.known_as h on h.person = p.id and h.place = p.at
    left join public.named hn on hn.thing = h.profile left join public.said hs on hs.thing = h.profile
    left join public.known_as w on w.person = p.id and w.place = 1
    left join public.named wn on wn.thing = w.profile left join public.said ws on ws.thing = w.profile
    left join lateral (select x.picture from public.pictured x where x.thing = h.profile order by x.use limit 1) hp on true
    left join lateral (select x.picture from public.pictured x where x.thing = w.profile order by x.use limit 1) wp on true
$$;
create or replace function card(me bigint, thing_ bigint, place_ bigint)
returns table (key uuid, author bigint, author_name text, made_at timestamptz, dated timestamptz, name text, body text, kinds int[], counts jsonb, mine jsonb, profile bigint, edited_at timestamptz)
language sql stable parallel safe as $$
  -- How its author is known is looked up here and not joined: with more tables in one `from` than `join_collapse_limit`,
  -- Postgres stops looking for the order that starts with the few things a list is about, and reads all there are.
  select t.key, t.author, coalesce(
      (select coalesce(k.name, (select x.name from public.named x where x.thing = k.profile)) from public.known_as k where k.person = t.author and k.place = public.known_at(t.author, place_)),
      (select coalesce(w.name, (select x.name from public.named x where x.thing = w.profile)) from public.known_as w where w.person = t.author and w.place = 1), a.name), t.made_at, t.dated, n.name, s.body,
    array(select i.kind from public.is_a i where i.thing = t.id),
    public.counts_of(t.id),
    public.marks_of(me, t.id, array(select distinct y.what from public.tally y where y.thing = t.id)),
    coalesce((select k.profile from public.known_as k where k.person = t.author and k.place = public.known_at(t.author, place_)), (select w.profile from public.known_as w where w.person = t.author and w.place = 1)),
    s.edited_at
  from public.thing t
    left join public.named n on n.thing = t.id
    left join public.said s on s.thing = t.id
    left join public.named a on a.thing = t.author
  where t.id = thing_
$$;

-- 8. The log tells of a row that goes by its key only. Where a list is of rows by another column, as a place's emoji are, whoever
-- reads the log needs the whole row to know whose list it was, or who only pointed at something. Then the log has to have all of it,
-- also what's worked out (`placed.plain`); what's worked out only when it's read can't be in it.
alter publication world set (publish_generated_columns = stored);
do $$ declare t regclass; begin
  foreach t in array '{emoji,channel,filter,handle,holds,invite,notice,part,placed,whenever}'::regclass[] loop execute format('alter table %s replica identity full', t); end loop;
end $$;
create or replace function points(tbl regclass, col name) returns void language plpgsql set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.conrelid = tbl and c.contype = 'f' and cardinality(c.conkey) = 1 and a.attname = col) then
    execute format('alter table %s add foreign key (%I) references public.thing on delete cascade', tbl, col);
  end if;
  perform ensure_index(tbl, array[col]);
  if not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey) where i.indrelid = tbl and i.indisprimary and a.attname = col)
      and not exists (select 1 from pg_attribute a where a.attrelid = tbl and a.attgenerated = 'v') then
    execute format('alter table %s replica identity full', tbl);
  end if;
end $$;
do $$ declare t regclass; begin
  for t in select distinct r.tbl from registered r join pg_class c on c.oid = r.tbl where r.maker is not null and c.relreplident = 'd'
      and not exists (select 1 from pg_attribute a where a.attrelid = r.tbl and a.attgenerated = 'v') and exists (
      select 1 from holds_things h where h.tbl = r.tbl and not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey) where i.indrelid = r.tbl and i.indisprimary and a.attname = h.col)) loop
    execute format('alter table %s replica identity full', t);
  end loop;
end $$;

-- 9. What a message has, so that a search can ask for it: 'link', the kinds it is besides words ('poll', 'event', or a maker's),
-- 'file' for anything sent with it, and what sort: 'image', 'video', 'sound', 'text'...
create function what_it_has(thing_ bigint) returns text[] language sql stable set search_path = public, pg_temp as $$
  select array(
    select 'link' from said s where s.thing = thing_ and s.body ~ 'https?://'
    union select k.name from is_a i join kind k on k.id = i.kind where i.thing = thing_ and k.name not in ('named', 'said', 'media')
    union select x from placed p join media m on m.thing = p.thing join file f on f.hash = m.file,
        unnest(array['file', case split_part(f.type, '/', 1) when 'audio' then 'sound' else split_part(f.type, '/', 1) end]) x
      where p.place = thing_
    order by 1)
$$;
alter table words add has text[] not null default '{}';
create index words_has on words using gin (has, places) where has <> '{}';
create function note_having(thing_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare had text[] := what_it_has(thing_);
begin
  update words set has = had where thing = thing_ and has <> had;
  if found or had = '{}' or exists (select 1 from words where thing = thing_) then return; end if;
  -- As the words themselves: whoever is placing it now is waited for, or waits.
  perform 1 from thing where id = thing_ for update;
  if not found then return; end if;
  insert into words (thing, tsv, places, has) values (thing_, '', array(select p.place from placed p where p.thing = thing_ and p.shares), had)
    on conflict (thing) do update set has = excluded.has;
end $$;
create function has_changed() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform note_having(case when tg_op = 'DELETE' then old.thing else new.thing end);
  return null;
end $$;
do $$ begin
  if exists (select 1 from (values (1, 'named'), (2, 'said'), (7, 'media')) v(id, name) where not exists (select 1 from kind k where k.id = v.id and k.name = v.name)) then
    raise 'these kinds have other numbers here';
  end if;
end $$;
create trigger has_link after insert on said for each row when (new.body ~ 'https?://') execute function has_changed();
create trigger has_other_link after update of body on said for each row when ((new.body ~ 'https?://') <> (old.body ~ 'https?://')) execute function has_changed();
create trigger has_no_link after delete on said for each row when (old.body ~ 'https?://') execute function has_changed();
create trigger has_kind after insert on is_a for each row when (new.kind not in (1, 2, 7)) execute function has_changed();
create trigger has_no_kind after delete on is_a for each row when (old.kind not in (1, 2, 7)) execute function has_changed();
-- What is put into a place that holds things, as a channel, isn't sent with it.
create or replace function placed_words() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare x placed := case when tg_op = 'DELETE' then old else new end;
begin
  if tg_op <> 'INSERT' and old.shares then update words set places = array_remove(places, old.place) where thing = old.thing; end if;
  if tg_op <> 'DELETE' and new.shares then update words set places = places || new.place where thing = new.thing and new.place <> all (places); end if;
  if tg_op <> 'UPDATE' and exists (select 1 from media where thing = x.thing)
      and not exists (select 1 from is_a i join kind k on k.id = i.kind where i.thing = x.place and k.holds) then perform note_having(x.place); end if;
  return null;
end $$;
do $$ declare t bigint; begin
  for t in select thing from said where body ~ 'https?://' union select thing from is_a where kind not in (1, 2, 7)
      union select p.place from media m join placed p on p.thing = m.thing where not exists (select 1 from is_a i join kind k on k.id = i.kind where i.thing = p.place and k.holds) loop
    perform note_having(t);
  end loop;
end $$;
-- About which thing was made first after a moment: they're numbered as they're made, give or take what was under way at once.
-- Null for a null.
create function first_since(at_ timestamptz) returns bigint language plpgsql stable parallel safe as $$
declare lo bigint := 0; hi bigint := (select max(id) + 1 from public.thing); mid bigint; t record;
begin
  if at_ is null then return null; end if;
  while lo < hi loop
    mid := lo + (hi - lo) / 2;
    select x.id, x.made_at into t from public.thing x where x.id >= mid order by x.id limit 1;
    if not found or t.made_at >= at_ then hi := mid; else lo := t.id + 1; end if;
  end loop;
  return lo;
end $$;

grant execute on function mention(bigint, bigint, bigint, boolean), edit(bigint, text, bigint[], boolean) to maker;
grant execute on all functions in schema public to world_server;
