-- What people do. Each function is one act by one person, so one transaction: all of it happens or none.
-- It acts for `me()`, checks its own right with `need`, and refuses with a code (0003). `perform`
-- runs any of them by name; a server may equally call them directly after `act_as`.
-- Parameters end in `_` where a column has the name; callers by name leave that off.

insert into act (name, about) values
  ('manage', 'anything at all'),
  ('see', 'see it'), ('notice', 'see who is here'), ('members', 'see who is in it'),
  ('add', 'put things in it'), ('suggest', 'put things in it once someone who arranges it agrees'),
  ('react', 'like, vote, choose, answer'), ('call', 'mention everyone in a group'),
  ('edit', 'change its name and what it is'), ('style', 'change how it looks'), ('delete', 'remove it for everyone'),
  ('arrange', 'order, pin, take out and let in what is put there'),
  ('rule', 'say who may do what'), ('roles', 'make and give roles'), ('invite', 'let people in'), ('join', 'join without asking'),
  ('ask', 'ask to join'), ('reach', 'start a conversation with them'), ('issue', 'make more of it'),
  ('enter', 'take part'), ('moderate', 'keep order');
insert into act (name, about, apart) values ('write', 'change the words in it', true);
insert into implies select 'enter', unnest('{see,notice,members,add,suggest,react}'::text[]);
insert into implies select 'moderate', unnest('{arrange,delete,invite,call,enter}'::text[]);
insert into implies select 'manage', name from act where not apart on conflict do nothing;

-- The world's own rules, for whoever runs it to change.
insert into may (thing, act, stand) values (1, 'manage', 'author'), (1, 'write', 'author');

create function new_thing(key_ uuid default uuidv7(), dated_ timestamptz default null) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint; me bigint := consent('add');
begin
  insert into thing (key, author, dated) values (key_, me, dated_) on conflict (key) do nothing returning id into id_;
  if id_ is null then perform refuse('AN409', 'this was already made'); end if;
  return id_;
end $$;

create function put(thing_ bigint, place_ bigint, shares_ boolean default true, rank_ text default null,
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
  insert into placed (thing, place, actor, shares, quiet, held, until, rank) values (thing_, place_, me, shares_, quiet_, held_, until_, rank_)
    on conflict (thing, place) do nothing;
  if not found then perform refuse('AN409', 'it is already there'); end if;
end $$;

create function take_out(thing_ bigint, place_ bigint, why_ text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('arrange');
begin
  if not exists (select 1 from placed where thing = thing_ and place = place_ and (actor = me or (select author from thing where id = thing_) = me)) then
    perform need('arrange', place_);
    insert into deed (who, did, thing, place, why) values (me, 'took out', thing_, place_, why_);
  end if;
  delete from placed where thing = thing_ and place = place_;
end $$;

create function move(thing_ bigint, from_ bigint, to_ bigint, rank_ text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('arrange', from_); p placed;
begin
  if from_ = to_ then
    update placed set rank = rank_ where thing = thing_ and place = from_;
    if not found then perform refuse('AN404', 'it is not there any more'); end if;
    return;
  end if;
  perform need('add', to_);
  delete from placed where thing = thing_ and place = from_ returning * into p;
  if not found then perform refuse('AN404', 'it is not there any more'); end if;
  insert into placed (thing, place, actor, shares, quiet, rank) values (thing_, to_, p.actor, p.shares, true, rank_)
    on conflict (thing, place) do nothing;
  insert into deed (who, did, thing, place) values (me, 'moved', thing_, to_);
end $$;

create function let_stay(thing_ bigint, place_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('arrange', place_);
  update placed set held = false where thing = thing_ and place = place_;
end $$;

-- Gone for everyone, with everything that was only there because it was in it.
create function remove(thing_ bigint, why_ text default null) returns void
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
  insert into deed (who, did, thing, place, why)
    select me, 'removed', thing_, (select place from placed where thing = thing_ and shares limit 1), why_;
  delete from thing where id = any (doomed);
end $$;
-- Erased: what it said before goes too. Only what was removed or changed is in `history`, so this can follow `remove`.
create function forget(thing_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('delete');
begin
  if exists (select 1 from thing where id = thing_) then
    perform need('manage', thing_);
  elsif not exists (select 1 from deed where thing = thing_ and who = me and did = 'removed') then
    perform refuse('AN404', 'there is nothing here');
  end if;
  delete from history where thing = thing_;
  update deed set why = null where thing = thing_;
end $$;

create function say(place_ bigint, text_ text default null, name_ text default null, reply_to_ bigint default null, quotes_ bigint default null,
  mentions_ bigint[] default '{}', with_ bigint[] default '{}', quiet_ boolean default false, until_ timestamptz default null,
  dated_ timestamptz default null, rank_ text default null, key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint; m bigint;
begin
  id_ := new_thing(key_, dated_);
  perform put(id_, place_, true, rank_, quiet_, until_);
  if name_ is not null then insert into named values (id_, name_); end if;
  if text_ is not null then insert into said (thing, body) values (id_, text_); end if;
  if reply_to_ is not null then
    perform need('see', reply_to_);
    insert into refers values (id_, 'reply', reply_to_);
  end if;
  if quotes_ is not null then
    perform need('see', quotes_);
    insert into refers values (id_, 'quote', quotes_);
  end if;
  foreach m in array mentions_ loop
    if exists (select 1 from member where of = m) and not exists (select 1 from role where thing = m and mentionable) then
      perform need('call', place_);
    end if;
    insert into refers values (id_, 'mention', m) on conflict do nothing;
  end loop;
  foreach m in array with_ loop
    -- Someone else's picture stays theirs to show: it is pointed at, not opened.
    perform put(m, id_, (select author from thing where id = m) is not distinct from me(), null, true);
  end loop;
  return id_;
end $$;

create function edit(thing_ bigint, text_ text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('write', thing_);
  insert into said (thing, body) values (thing_, text_) on conflict (thing) do update set body = excluded.body, version = said.version + 1;
end $$;
create function rename(thing_ bigint, name_ text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- A place's name is its managers' to change; a post's title is its author's words.
  perform need(case when exists (select 1 from is_a i join kind k on k.id = i.kind where i.thing = thing_ and k.holds) then 'edit' else 'write' end, thing_);
  insert into named values (thing_, name_) on conflict (thing) do update set name = excluded.name;
end $$;
-- For whoever merges texts, which is the server or another decider, in the transaction of the edit.
create function take_edit(thing_ bigint, version_ int, format_ text, edit_ bytea, body_ text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('write', thing_);
begin
  update said set body = body_, version = version_ where thing = thing_ and version = version_ - 1;
  if not found then perform refuse('AN409', 'someone else''s edit came first'); end if;
  insert into said_edit (thing, version, actor, format, edit) values (thing_, version_, me, format_, edit_);
end $$;

create function take_handle(name_ text, thing_ bigint, within_ bigint default 1) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('edit', thing_);
  if within_ <> 1 then perform need('see', within_); end if;
  update handle set current = false where thing = thing_ and within = within_ and current;
  insert into handle values (within_, lower(name_), thing_)
    on conflict (within, name) do update set thing = excluded.thing, current = true where not handle.current;
  if not found then perform refuse('AN409', 'that name is taken'); end if;
end $$;

create function like_it(thing_ bigint, yes_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('react', thing_);
begin
  if yes_ then insert into liked values (thing_, me) on conflict do nothing;
  else delete from liked where thing = thing_ and person = me; end if;
end $$;
create function react(thing_ bigint, emoji_ text, yes_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('react', thing_);
begin
  if yes_ then insert into reaction values (thing_, me, emoji_) on conflict do nothing;
  else delete from reaction where thing = thing_ and person = me and emoji = emoji_; end if;
end $$;
create function vote_on(thing_ bigint, value_ int) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('react', thing_);
begin
  if value_ = 0 then delete from vote where thing = thing_ and person = me;
  else insert into vote values (thing_, me, value_) on conflict (thing, person) do update set value = excluded.value, at = now(); end if;
end $$;
create function view_it(thing_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin insert into viewed values (thing_, need('see', thing_)) on conflict do nothing; end $$;
create function rsvp(event_ bigint, answer_ text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into going values (event_, need('react', event_), answer_) on conflict (event, person) do update set answer = excluded.answer, at = now();
end $$;

create function open_poll(place_ bigint, question_ text, options_ text[], answers_ int default 1, ends_ timestamptz default null,
  secret_ boolean default false, key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint := say(place_, question_, key_ => key_); o text; a bigint; n int := 0;
begin
  insert into poll values (id_, answers_, ends_, secret_);
  foreach o in array options_ loop
    a := new_thing();
    insert into named values (a, o);
    n := n + 1;
    insert into placed (thing, place, actor, quiet, rank) values (a, id_, me(), true, lpad(n::text, 9, '0'));
  end loop;
  return id_;
end $$;
-- Someone's whole answer to a poll, in place of what they answered before.
create function choose(poll_ bigint, answers_ bigint[]) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('react', poll_);
begin
  if (select ends from poll where thing = poll_) <= now() then perform refuse('AN410', 'this poll is over'); end if;
  delete from chose where poll = poll_ and person = me and answer <> all (answers_);
  insert into chose (person, poll, answer) select me, poll_, a from unnest(answers_) a
    where not exists (select 1 from chose c where c.poll = poll_ and c.person = me and c.answer = a);
end $$;

create function pin(place_ bigint, thing_ bigint, yes_ boolean default true, rank_ text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('arrange', place_);
begin
  if yes_ then
    perform need('see', thing_);
    insert into pinned (place, thing, actor, rank) values (place_, thing_, me, rank_) on conflict (place, thing) do update set rank = excluded.rank;
  else delete from pinned where place = place_ and thing = thing_; end if;
  insert into deed (who, did, thing, place) values (me, case when yes_ then 'pinned' else 'unpinned' end, thing_, place_);
end $$;

-- People.

create function follow_it(place_ bigint, yes_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('see');
begin
  if yes_ then
    if not can(me, 'see', place_) and not can(me, 'ask', place_) then perform refuse('AN404', 'there is nothing here'); end if;
    insert into follow values (me, place_) on conflict do nothing;
  else delete from follow where person = me and place = place_; end if;
end $$;
create function drop_follower(person_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('manage');
begin
  delete from follow where person = person_ and place = me;
  delete from approved where person = me and who = person_;
end $$;
create function approve(person_ bigint, yes_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('manage');
begin
  if yes_ then
    if exists (select 1 from refuses where person = person_ and who = me) then perform refuse('AN404', 'there is nothing here'); end if;
    insert into approved values (me, person_) on conflict do nothing;
  else delete from approved where person = me and who = person_; end if;
end $$;
-- Who may see what's on my page: anyone, or those I approve. Going private approves who follows me now.
create function go_private(yes_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('rule');
begin
  delete from may where thing = me and act = 'see';
  if yes_ then
    insert into may (thing, act, stand, who, reach) values (me, 'see', 'anyone', 1, 'itself'), (me, 'see', 'approved', me, 'inside');
    insert into approved select me, person from follow where place = me and person <> me on conflict do nothing;
  else insert into may (thing, act, stand) values (me, 'see', 'anyone'); end if;
end $$;
create function mute_it(who_ bigint, yes_ boolean default true, until_ timestamptz default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('manage');
begin
  if yes_ then insert into mute values (me, who_, until_) on conflict (person, who) do update set until = excluded.until;
  else delete from mute where person = me and who = who_; end if;
end $$;
-- `acts_`: what they may not do to anything of mine. The default is what most places call blocking.
create function block(who_ bigint, yes_ boolean default true, acts_ text[] default '{enter,reach}', until_ timestamptz default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('manage');
begin
  delete from refuses where person = me and who = who_;
  if yes_ then
    insert into refuses select me, who_, a, until_ from unnest(acts_) a;
    delete from follow where (person = who_ and place = me) or (person = me and place = who_);
    delete from approved where (person = me and who = who_) or (person = who_ and who = me);
  end if;
end $$;

-- The conversation between me and these people. There is one, whoever asks first.
create function converse(with_ bigint[], key_ uuid default uuidv7()) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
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
  insert into may (thing, act, stand, who) values (id_, 'enter', 'member', id_), (id_, 'style', 'member', id_);
  return id_;
end $$;

create function create_community(name_ text, about_ text default null, open_ boolean default false, channels_ text[] default '{general}', key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('add'); id_ bigint := new_thing(key_); c text;
begin
  insert into named values (id_, name_);
  insert into community values (id_, about_);
  insert into member (of, person, actor) values (id_, me, me);
  insert into may (thing, act, stand, who) values (id_, 'manage', 'self', me), (id_, 'enter', 'member', id_);
  if open_ then insert into may (thing, act, stand) values (id_, 'see', 'anyone'), (id_, 'join', 'anyone'); end if;
  foreach c in array channels_ loop perform create_channel(id_, c); end loop;
  return id_;
end $$;
-- `only_`: the role (or any group) it is for. Without it, it's for whoever may take part in the place.
create function create_channel(place_ bigint, name_ text, topic_ text default null, only_ bigint default null, style_ text default 'chat',
  rank_ text default null, key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint := new_thing(key_);
begin
  perform put(id_, place_, true, rank_, true);
  insert into named values (id_, name_);
  insert into channel values (id_, topic_, style_);
  if only_ is not null then
    insert into may (thing, act, stand, who, yes) values (id_, 'enter', 'anyone', 1, false), (id_, 'enter', 'member', only_, true);
  end if;
  return id_;
end $$;
create function start_group(name_ text, people_ bigint[], key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('add'); id_ bigint; w bigint;
begin
  foreach w in array people_ loop if w <> me then perform need('reach', w); end if; end loop;
  insert into thing (key) values (key_) returning id into id_;
  if name_ is not null then insert into named values (id_, name_); end if;
  insert into channel values (id_, null, 'group');
  insert into member (of, person, actor) select id_, p, me from unnest(people_ || me) p on conflict do nothing;
  insert into may (thing, act, stand, who) values (id_, 'enter', 'member', id_), (id_, 'style', 'member', id_), (id_, 'edit', 'member', id_), (id_, 'invite', 'member', id_);
  -- Taking part is each other's; one's own words stay one's own.
  update may set reach = 'itself' where thing = id_ and act = 'edit';
  return id_;
end $$;

-- How high someone stands in a place: the lowest rank among their roles there. Whoever manages it by name stands above all.
create function rank_of(person_ bigint, place_ bigint) returns int language sql stable set search_path = public, pg_temp as $$
  select case when exists (select 1 from may where thing = place_ and stand = 'self' and who = person_ and act = 'manage' and yes) then -2147483648
    else coalesce((select min(r.rank) from role r join placed p on p.thing = r.thing and p.place = place_
      where belongs(person_, r.thing) or exists (select 1 from member m where m.of = r.thing and m.person = person_ and (m.until is null or m.until > now()))), 2147483647) end
$$;
create function create_role(place_ bigint, name_ text, rank_ int, acts_ text[] default '{}', color_ text default null, key_ uuid default uuidv7()) returns bigint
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
  return id_;
end $$;
create function give_role(role_ bigint, person_ bigint, yes_ boolean default true, until_ timestamptz default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('roles'); place_ bigint; r role;
begin
  select * into r from role where thing = role_;
  select p.place into place_ from placed p where p.thing = role_ and p.shares limit 1;
  if place_ is null then perform refuse('AN404', 'there is nothing here'); end if;
  perform need('roles', place_);
  if rank_of(me, place_) >= r.rank then perform refuse('AN403', 'that role is not below yours'); end if;
  if yes_ then
    insert into member (of, person, until, actor) values (role_, person_, until_, me) on conflict (of, person) do update set until = excluded.until;
  else delete from member where of = role_ and person = person_; end if;
  insert into deed (who, did, thing, place) values (me, case when yes_ then 'gave a role' else 'took a role' end, person_, place_);
end $$;

-- Say who may do what. Nobody can give what they don't have.
create function allow(thing_ bigint, act_ text, stand_ text, who_ bigint default 1, yes_ boolean default true, reach_ text default 'both', until_ timestamptz default null,
  weight_ int default 0) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('rule', thing_);
  perform need(act_, thing_);
  insert into may values (thing_, act_, stand_, who_, reach_, yes_, until_, weight_)
    on conflict (thing, act, stand, who, reach) do update set yes = excluded.yes, until = excluded.until, weight = excluded.weight;
  insert into deed (who, did, thing, place, why) values (me(), case when yes_ then 'allowed' else 'refused' end, who_, thing_, act_);
end $$;
create function no_rule(thing_ bigint, act_ text, stand_ text, who_ bigint default 1, reach_ text default 'both') returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform need('rule', thing_);
  delete from may where thing = thing_ and act = act_ and stand = stand_ and who = who_ and reach = reach_;
end $$;

create function come_in(person_ bigint, place_ bigint, by_ bigint) returns void language sql volatile set search_path = public, pg_temp as $$
  insert into member (of, person, actor) values (place_, person_, by_) on conflict (of, person) do update set until = null;
  delete from asked where "to" = place_ and person = person_;
  delete from invited where "to" = place_ and person = person_;
$$;
create function join_it(place_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('join');
begin
  if not exists (select 1 from invited where "to" = place_ and person = me) or
    exists (select 1 from may where thing = place_ and stand = 'self' and who = me and act = 'enter' and not yes and (until is null or until > now())) then
    perform need('join', place_);
  end if;
  perform come_in(me, place_, me);
end $$;
create function ask_in(place_ bigint, words_ text default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin insert into asked ("to", person, words) values (place_, need('ask', place_), words_) on conflict ("to", person) do update set words = excluded.words; end $$;
create function let_in(place_ bigint, person_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('invite', place_);
begin
  if exists (select 1 from asked where "to" = place_ and person = person_) then perform come_in(person_, place_, me);
  else insert into invited ("to", person, actor) values (place_, person_, me) on conflict do nothing; end if;
end $$;
create function make_invite(place_ bigint, code_ text, until_ timestamptz default null, uses_ int default null, roles_ bigint[] default '{}') returns text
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
  return code_;
end $$;
create function use_invite(code_ text) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('join'); i invite;
begin
  update invite set uses_left = uses_left - 1 where code = code_ and (until is null or until > now()) and uses_left is distinct from 0 returning * into i;
  if not found then perform refuse('AN410', 'this invite no longer works'); end if;
  if exists (select 1 from may where thing = i."to" and stand = 'self' and who = me and act = 'enter' and not yes and (until is null or until > now())) then
    perform refuse('AN410', 'this invite no longer works');
  end if;
  perform come_in(me, i."to", i.actor);
  insert into member (of, person, actor) select role, me, i.actor from invite_role where code = code_ on conflict do nothing;
  return i."to";
end $$;
create function part_from(person_ bigint, place_ bigint) returns void language sql volatile set search_path = public, pg_temp as $$
  delete from member m where m.person = person_ and (m.of = place_
    or m.of in (select p.thing from placed p join role r on r.thing = p.thing where p.place = place_))
$$;
create function leave(place_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin perform part_from(consent('join'), place_); end $$;
-- Out, and with `ban_` not back in until `until_`. `sweep_` takes out what they put there in that long before now.
create function send_away(place_ bigint, person_ bigint, ban_ boolean default false, until_ timestamptz default null, sweep_ interval default null, why_ text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('moderate', place_);
begin
  if rank_of(me, place_) >= rank_of(person_, place_) then perform refuse('AN403', 'they are not below you here'); end if;
  perform part_from(person_, place_);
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
create function quiet_down(place_ bigint, person_ bigint, until_ timestamptz, why_ text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('moderate', place_);
begin
  if rank_of(me, place_) >= rank_of(person_, place_) then perform refuse('AN403', 'they are not below you here'); end if;
  insert into may (thing, act, stand, who, yes, until) select place_, a, 'self', person_, false, until_ from unnest('{add,suggest,react}'::text[]) a
    on conflict (thing, act, stand, who, reach) do update set yes = false, until = excluded.until;
  insert into deed (who, did, thing, place, why) values (me, 'quieted', person_, place_, why_);
end $$;

-- What's mine.

create function read_to(place_ bigint, pos_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into seen values (consent('see'), place_, pos_) on conflict (person, place) do update set upto = excluded.upto where seen.upto < excluded.upto;
end $$;
create function set_mine(key_ text, value_ jsonb, about_ bigint default 1) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('see');
begin
  if value_ is null or value_ = 'null' then delete from setting where person = me and about = about_ and key = key_;
  else insert into setting values (me, about_, key_, value_) on conflict (person, about, key) do update set value = excluded.value, at = now(); end if;
end $$;
create function hear(place_ bigint, why_ text, yes_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if yes_ is null then delete from hears where person = consent('see') and place = place_ and why = why_;
  else insert into hears values (consent('see'), place_, why_, yes_) on conflict (person, place, why) do update set yes = excluded.yes; end if;
end $$;
create function do_later(at_ timestamptz, act_ text, args_ jsonb default '{}') returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint;
begin
  if (select fn from act where name = act_) is null then perform refuse('AN404', 'nobody knows how to do that'); end if;
  if (select only_ from acting where pid = pg_backend_pid() and started = now()) is not null then
    perform refuse('AN403', 'this was not given leave to act later for you');
  end if;
  insert into later (at, person, act, args) values (at_, consent('add'), act_, args_) returning id into id_;
  return id_;
end $$;

-- Exchange.

create function mint(name_ text, key_ uuid default uuidv7()) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint := new_thing(key_);
begin
  insert into named values (id_, name_);
  -- What's been issued is owed by the unit itself, so every unit always adds up to nothing.
  insert into amount values (id_, id_, 0, null);
  return id_;
end $$;
create function issue(unit_ bigint, to_ bigint, n_ numeric) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('issue', unit_);
begin return pass(array[(unit_, unit_, to_, n_)::passing], me, 'issued'); end $$;
-- From now on this exists, and is in one person's hands.
create function make_exist(thing_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := need('manage', thing_);
begin
  insert into holds values (thing_, me) on conflict do nothing;
  if not found then perform refuse('AN409', 'someone has it already'); end if;
end $$;
create function give(unit_ bigint, to_ bigint, n_ numeric default 1, why_ text default null) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('give');
begin return pass(array[(unit_, me, to_, n_)::passing], me, why_); end $$;
create function sell(place_ bigint, gives_ bigint, wants_ bigint, wants_n_ numeric, gives_n_ numeric default 1, times_ int default null, text_ text default null,
  ends_ timestamptz default null, key_ uuid default uuidv7()) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('give'); id_ bigint := say(place_, text_, key_ => key_);
begin
  insert into offer values (id_, me, gives_, gives_n_, wants_, wants_n_, times_, ends_);
  return id_;
end $$;
create function buy(offer_ bigint, times_ int default 1) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('give'); o offer;
begin
  perform need('see', offer_);
  if times_ < 1 then perform refuse('AN400', 'at least one'); end if;
  select * into o from offer where thing = offer_ for update;
  if not found then perform refuse('AN404', 'this is not for sale'); end if;
  if o.ends <= now() or o.times < times_ then perform refuse('AN410', 'this is no longer for sale'); end if;
  if o.times is not null then update offer set times = times - times_ where thing = offer_; end if;
  return pass(array[(o.gives, o.seller, me, o.gives_n * times_)::passing, (o.wants, me, o.seller, o.wants_n * times_)::passing], me, 'bought', offer_);
end $$;

-- New people. The server's to call, for an account that asked.
create function create_person(name_ text, handle_ text default null, account_ uuid default null, key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint;
begin
  insert into thing (key) values (key_) returning id into id_;
  insert into named values (id_, name_);
  insert into may (thing, act, stand, who, reach) values
    (id_, 'manage', 'self', id_, 'both'), (id_, 'see', 'anyone', 1, 'both'), (id_, 'notice', 'anyone', 1, 'itself'),
    (id_, 'reach', 'anyone', 1, 'itself'), (id_, 'ask', 'anyone', 1, 'itself'),
    (id_, 'add', 'anyone', 1, 'inside'), (id_, 'react', 'anyone', 1, 'inside');
  if handle_ is not null then
    insert into handle values (1, lower(handle_), id_) on conflict do nothing;
    if not found then perform refuse('AN409', 'that name is taken'); end if;
  end if;
  if account_ is not null then
    insert into account values (account_) on conflict do nothing;
    insert into acts_as values (account_, id_);
  end if;
  return id_;
end $$;

-- Does a registered act by name. `args` are its parameters by name; a thing can be given by its key, so
-- that what was made while disconnected can be spoken of before it has an id. With `request_`, asking
-- again gives the first answer.
create function perform_as(person_ bigint, act_ text, args_ jsonb default '{}', request_ uuid default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare p record; k record; id_ bigint; names text := ''; cols text := ''; out_ jsonb; d done;
begin
  if request_ is not null then
    select * into d from done where request = request_;
    if found then
      if d.person is distinct from person_ then perform refuse('AN409', 'that request was someone else''s'); end if;
      return d.answer;
    end if;
  end if;
  select a.fn, f.proargnames[1:f.pronargs] names, f.proargtypes::oid[] types, f.prorettype ret, r.rolsuper ours into p
    from act a join pg_proc f on f.oid = a.fn join pg_roles r on r.oid = f.proowner where a.name = act_;
  if not found then perform refuse('AN404', 'nobody knows how to do that'); end if;
  perform act_as(person_, case when not p.ours then coalesce((select array_agg(uses) from act_uses where act = act_), '{}') end);
  for k in select a.key, a.value, n.name, n.type from jsonb_each(args_) a
      left join lateral (select x.name, x.type from unnest(p.names, p.types) x(name, type) where rtrim(x.name, '_') = a.key) n on true loop
    if k.name is null then perform refuse('AN400', format('%s has no "%s"', act_, k.key)); end if;
    if k.type = 'int8'::regtype and jsonb_typeof(k.value) = 'string' and k.value #>> '{}' ~ '^[0-9a-f]{8}-' then
      select id into id_ from thing where key = (k.value #>> '{}')::uuid;
      if id_ is null then perform refuse('AN404', 'there is nothing here'); end if;
      args_ := jsonb_set(args_, array[k.key], to_jsonb(id_));
    elsif k.type = 'int8[]'::regtype and k.value @? '$[*] ? (@ like_regex "^[0-9a-f]{8}-")' then
      args_ := jsonb_set(args_, array[k.key], (select jsonb_agg(coalesce(to_jsonb(t.id), e.v) order by e.n)
        from jsonb_array_elements(k.value) with ordinality e(v, n) left join thing t on t.key::text = e.v #>> '{}'));
    end if;
    names := names || format(', %I => r.%I', k.name, k.key);
    cols := cols || format(', %I %s', k.key, format_type(k.type, null));
  end loop;
  if names <> '' then cols := format(' from jsonb_to_record($1) as r(%s)', substr(cols, 3)); end if;
  execute format(case when p.ret = 'void'::regtype then 'select null::jsonb from (select %s(%s)%s) x' else 'select to_jsonb(%s(%s))%s' end,
    p.fn::oid::regproc, substr(names, 3), cols) into out_ using args_;
  if request_ is not null then insert into done (request, person, answer) values (request_, person_, out_); end if;
  return out_;
end $$;

-- Does what is due. Each is on its own: one that's refused changes nothing, and its person is told.
create function run_later(up_to int default null) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare l later; n int := 0;
begin
  for l in delete from later where id in (select id from later where at <= now() order by at limit up_to for update skip locked) returning * loop
    begin
      perform perform_as(l.person, l.act, l.args);
    exception when others then
      insert into notice (person, why, about) values (l.person, 'not done: ' || l.act || ': ' || sqlerrm, l.person) on conflict do nothing;
    end;
    n := n + 1;
  end loop;
  return n;
end $$;

insert into act (name, about) values ('give', 'hand over what is theirs');
insert into act (name, fn) select n, f::regprocedure from (values
  ('put', 'put'), ('take_out', 'take_out'), ('move', 'move'), ('let_stay', 'let_stay'), ('remove', 'remove'), ('forget', 'forget'),
  ('say', 'say'), ('change', 'edit'), ('rename', 'rename'), ('take_edit', 'take_edit'), ('take_handle', 'take_handle'), ('like', 'like_it'), ('emoji', 'react'),
  ('vote', 'vote_on'), ('view', 'view_it'), ('rsvp', 'rsvp'), ('open_poll', 'open_poll'), ('choose', 'choose'), ('pin', 'pin'),
  ('follow', 'follow_it'), ('drop_follower', 'drop_follower'), ('approve', 'approve'), ('go_private', 'go_private'), ('mute', 'mute_it'), ('block', 'block'),
  ('converse', 'converse'), ('start_group', 'start_group'), ('create_community', 'create_community'), ('create_channel', 'create_channel'),
  ('create_role', 'create_role'), ('give_role', 'give_role'), ('allow', 'allow'), ('no_rule', 'no_rule'), ('join_in', 'join_it'), ('ask_in', 'ask_in'),
  ('let_in', 'let_in'), ('make_invite', 'make_invite'), ('use_invite', 'use_invite'), ('leave', 'leave'), ('send_away', 'send_away'), ('quiet_down', 'quiet_down'),
  ('read_to', 'read_to'), ('set_mine', 'set_mine'), ('hear', 'hear'), ('do_later', 'do_later'),
  ('mint', 'mint'), ('issue_it', 'issue'), ('make_exist', 'make_exist'), ('give_it', 'give'), ('sell', 'sell'), ('buy', 'buy')) v(n, f0),
  lateral (select oid::regprocedure f from pg_proc where proname = f0 and pronamespace = 'public'::regnamespace) p;
