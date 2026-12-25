-- 1. A poll whose results one sees once one has voted, or once it's over. Nothing that everyone gets says how it stands
-- before that, nor that somebody has voted: what's counted is somewhere else.
alter table poll add column hidden boolean not null default false;
comment on column poll.hidden is 'how it stands is only for those who voted, until it''s over';
create table tally_hidden (
  answer bigint not null references thing on delete cascade,
  slot int not null,
  n bigint not null,
  primary key (answer, slot)
);
create function sees_result(me bigint, poll_ bigint) returns boolean language sql stable parallel safe as $$
  select coalesce((select not p.hidden or p.ends <= now() or exists (select 1 from public.chose c where c.poll = p.thing and c.person = me) from public.poll p where p.thing = poll_), true)
$$;
-- Whether somebody may see who chose this answer.
create function sees_who_chose(me bigint, answer_ bigint) returns boolean language sql stable parallel safe as $$
  select not exists (select 1 from public.placed a join public.poll p on p.thing = a.place where a.thing = answer_ and (p.secret or not public.sees_result(me, p.thing)))
$$;
create or replace function bump(thing_ bigint, what_ text, key_ text, n_ bigint, total_ bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if what_ = 'chose' and exists (select 1 from placed a join poll p on p.thing = a.place where a.thing = thing_ and p.hidden) then
    update tally_hidden set n = n + n_ where (answer, slot) = (select t.answer, t.slot from tally_hidden t where t.answer = thing_ limit 1 for no key update skip locked);
    if not found then
      insert into tally_hidden select thing_, (random() * 2147483647)::int, n_ where exists (select 1 from thing where id = thing_)
        on conflict (answer, slot) do update set n = tally_hidden.n + excluded.n;
    end if;
    return;
  end if;
  -- Take a slot nobody is changing. Waiting for one would put everyone who likes a popular post in a line.
  update tally set n = n + n_, total = total + total_
  where (thing, what, key, slot) = (select t.thing, t.what, t.key, t.slot from tally t
    where t.thing = thing_ and t.what = what_ and t.key = key_ limit 1 for no key update skip locked);
  if not found then
    insert into tally select thing_, what_, key_, (random() * 2147483647)::int, n_, total_
      where exists (select 1 from thing where id = thing_)
    on conflict (thing, what, key, slot) do update set n = tally.n + excluded.n, total = tally.total + excluded.total;
  end if;
end $function$
;
drop function open_poll(bigint, text, text[], integer, timestamptz, boolean, uuid, text, text[], bigint, bigint, bigint[], bigint[], timestamptz);
create or replace function open_poll(place_ bigint, question_ text, options_ text[], answers_ integer default 1, ends_ timestamp with time zone default NULL::timestamp with time zone, secret_ boolean default false, key_ uuid default uuidv7(), text_ text default NULL::text, emojis_ text[] default '{}'::text[], reply_to_ bigint default NULL::bigint, quotes_ bigint default NULL::bigint, mentions_ bigint[] default '{}'::bigint[], with_ bigint[] default '{}'::bigint[], dated_ timestamp with time zone default NULL::timestamp with time zone, hidden_ boolean default false)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare o text; a bigint; n int := 0;
  id_ bigint := say(place_, coalesce(text_, question_), case when text_ is not null then question_ end, reply_to_, quotes_, mentions_, with_, dated_ => dated_, key_ => key_);
begin
  insert into poll (thing, answers, ends, secret, hidden) values (id_, answers_, ends_, secret_, hidden_);
  foreach o in array options_ loop
    a := new_thing();
    n := n + 1;
    insert into named values (a, o);
    if emojis_[n] <> '' then insert into detail values (a, 'emoji', emojis_[n]); end if;
    insert into placed (thing, place, actor, quiet, rank) values (a, id_, me(), true, lpad((1000 + n)::text, 9, '0'));
  end loop;
  return id_;
end $function$
;
update act set fn = 'open_poll'::regproc::oid::regprocedure where name = 'open_poll';
select ends_by('poll', 'ends');

-- 2. Whoever has a page can have others be it with them: a band, a shop, somebody and who writes for them. The page stays
-- theirs. The others can appear as it, say things there and change how it looks, once they've come in.
create function share_profile(people_ bigint[] default '{}', yes_ boolean default true) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('manage'); w bigint;
begin
  if yes_ then
    insert into profile values (me) on conflict do nothing;
    insert into may (thing, act, stand, who, reach) select me, a, 'member', me, case a when 'see' then 'both' else 'itself' end from unnest('{present,edit,style,write,see,add}'::text[]) a on conflict do nothing;
    foreach w in array people_ loop if w <> me then perform let_in(me, w); end if; end loop;
  else
    foreach w in array people_ loop
      delete from invited where "to" = me and person = w;
      perform part_from(w, me);
    end loop;
  end if;
end $$;
insert into act (name, fn, gives) values ('share_profile', 'share_profile'::regproc::oid::regprocedure, false);
insert into implies values ('manage', 'share_profile') on conflict do nothing;
-- Whoever isn't one of them any more doesn't appear as them either.
create function appears_no_more() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update known_as k set profile = null from removed r where k.person = r.person and k.profile = r.of and not can(r.person, 'present', r.of);
  return null;
end $$;
create trigger appears_no_more after delete on member referencing old table as removed for each statement execute function appears_no_more();

grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;
