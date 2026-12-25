-- What a site for short posts needs: what's talked about, the best of what's found and of people, how much is on a
-- page, and letting somebody follow without asking them to be friends.

create function is_person(thing_ bigint) returns boolean language sql stable parallel safe as $$
  select exists (select 1 from public.may m where m.thing = thing_ and m.stand = 'self' and m.who = thing_ and m.act = 'manage' and m.yes)
$$;

-- How much is in a place: what's there for everyone who sees it, and isn't kept quiet. Kept apart from `tally`, whose
-- changes go to everyone who has the place in a list. What's put in one place waits its turn anyway, so one row will do.
create table amount_in (
  place bigint primary key references thing on delete cascade,
  n bigint not null,
  points bigint not null
);
comment on column amount_in.n is 'made for it or shared in it';
comment on column amount_in.points is 'only pointed to, as reposts are';
alter table amount_in replica identity full;
create function add_amount(place_ bigint, n_ bigint, points_ bigint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update amount_in set n = n + n_, points = points + points_ where place = place_;
  if not found then
    insert into amount_in select id, n_, points_ from thing where id = place_ on conflict (place) do update set n = amount_in.n + excluded.n, points = amount_in.points + excluded.points;
  end if;
end $$;
create function placed_amount() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op <> 'INSERT' and old.plain and not old.quiet and (tg_op = 'DELETE' or (old.place, old.shares, old.plain, old.quiet) is distinct from (new.place, new.shares, new.plain, new.quiet)) then
    perform add_amount(old.place, -old.shares::int, -(not old.shares)::int);
  end if;
  if tg_op <> 'DELETE' and new.plain and not new.quiet and (tg_op = 'INSERT' or (old.place, old.shares, old.plain, old.quiet) is distinct from (new.place, new.shares, new.plain, new.quiet)) then
    perform add_amount(new.place, new.shares::int, (not new.shares)::int);
  end if;
  return null;
end $$;
create trigger placed_amount after insert or delete or update of place, shares, held, until, quiet on placed for each row execute function placed_amount();
insert into amount_in select place, count(*) filter (where shares), count(*) filter (where not shares) from placed where plain and not quiet group by place;
create policy see on amount_in for select using (may_i('see', place));
alter table amount_in enable row level security;

-- People are found by their words among people only: there are a thousand times as many posts with a common name in them.
create or replace function what_it_has(thing_ bigint)
 RETURNS text[]
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select array(
    select 'link' from said s where s.thing = thing_ and s.body ~ 'https?://'
    union select 'person' where is_person(thing_)
    union select k.name from is_a i join kind k on k.id = i.kind where i.thing = thing_ and k.name not in ('named', 'said', 'media')
    union select x from placed p join media m on m.thing = p.thing join file f on f.hash = m.file,
        unnest(array['file', case split_part(f.type, '/', 1) when 'audio' then 'sound' else split_part(f.type, '/', 1) end]) x
      where p.place = thing_
    order by 1)
$function$
;
create or replace function create_person(name_ text, handle_ text default NULL::text, account_ uuid default NULL::uuid, key_ uuid default uuidv7())
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare id_ bigint;
begin
  insert into thing (key) values (key_) returning id into id_;
  insert into named values (id_, name_);
  insert into may (thing, act, stand, who, reach) values
    (id_, 'manage', 'self', id_, 'both'), (id_, 'write', 'self', id_, 'itself'), (id_, 'see', 'anyone', 1, 'both'), (id_, 'notice', 'anyone', 1, 'itself'),
    (id_, 'reach', 'anyone', 1, 'itself'), (id_, 'ask', 'anyone', 1, 'itself'),
    (id_, 'add', 'anyone', 1, 'inside'), (id_, 'react', 'anyone', 1, 'inside');
  perform note_having(id_);
  if handle_ is not null then
    insert into handle values (1, lower(handle_), id_) on conflict do nothing;
    if not found then perform refuse('AN409', 'that name is taken'); end if;
  end if;
  if account_ is not null then
    insert into account values (account_) on conflict do nothing;
    insert into acts_as values (account_, id_);
  end if;
  return id_;
end $function$
;
select note_having(m.thing) from may m where m.stand = 'self' and m.who = m.thing and m.act = 'manage' and m.yes;
create index words_people on words using gin (tsv) where has @> '{person}';

-- More orders to have things in. For people, how many follow them.
create function score_popular(counts jsonb, made timestamptz) returns float8 language sql immutable parallel safe
return coalesce((counts ->> 'liked')::float8, 0) + coalesce((counts ->> 'repost')::float8, 0) + coalesce((counts ->> 'refers quote')::float8, 0) + coalesce((counts ->> 'refers reply')::float8, 0);
create function score_followed(counts jsonb, made timestamptz) returns float8 language sql immutable parallel safe
return coalesce((counts ->> 'follow')::float8, 0);
insert into ranking values ('popular', 'score_popular(jsonb, timestamptz)'), ('followed', 'score_followed(jsonb, timestamptz)');
-- What a ranking makes of something as it is now, for putting what was found in order. Null for one that others added:
-- theirs run by themselves and within limits, for places that keep them (`ranks_by`).
create function score_by(ranking_ text, thing_ bigint) returns float8 language plpgsql stable parallel safe set search_path = public, pg_temp as $$
declare f regprocedure; s float8;
begin
  select r.fn into f from ranking r join pg_proc p on p.oid = r.fn join pg_roles o on o.oid = p.proowner and o.rolsuper where r.name = ranking_;
  if f is null then return null; end if;
  execute format('select %s(coalesce(counts_of(t.id), ''{}''), t.made_at) from thing t where t.id = $1', f::oid::regproc) into s using thing_;
  return s;
end $$;

-- For finding whom others follow lately.
create index follow_lately on follow (since desc) include (place);

-- Someone who posts something of somebody else's on their own page tells them, until they take it back.
create or replace function repost_counted() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare by_ bigint;
begin
  if tg_op = 'INSERT' then
    perform bump(new.thing, 'repost', '', 1, null);
    select author into by_ from thing where id = new.thing;
    if not new.quiet and not new.held then perform tell(by_, 'repost', new.actor, new.thing); end if;
  else
    perform bump(old.thing, 'repost', '', -1, null);
    delete from notice n where n.about = old.thing and n.why = 'repost' and n.item is null and n.actor = old.actor;
  end if;
  return null;
end $$;

-- Whether somebody who was let in is only that, or whoever let them in would be friends.
alter table approved add column friend boolean not null default true;
comment on column approved.friend is 'would be friends with them. Otherwise they may only see what a private page has';
create or replace view friend as select a.person, a.who, greatest(a.since, b.since) as since from approved a join approved b on b.person = a.who and b.who = a.person where a.friend and b.friend;
do $$
declare def text := pg_get_functiondef('kept."tell approved approved"'::regproc);
begin
  -- Being let in is told as that where somebody does it (`approve`): it asks for nothing, and those who follow a page
  -- when it becomes private were let in all along.
  def := replace(def, 'if not (true)', 'if tg_op = ''INSERT'' and not x.friend');
  def := replace(def, 'n.why = ''approved''', 'n.why = case when x.friend then ''approved'' else ''let_in'' end');
  execute def;
end $$;
drop function approve(bigint, boolean);
create function approve(person_ bigint, yes_ boolean default true, friend_ boolean default true) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me bigint := consent('manage'); was boolean;
begin
  select friend into was from approved where person = me and who = person_ for update;
  if yes_ then
    if exists (select 1 from refuses where person = person_ and who = me and act <> 'openly') then perform refuse('AN404', 'there is nothing here'); end if;
    -- Letting a friend in changes nothing. Asking someone who was let in is told anew.
    if was or was = friend_ then null;
    else
      delete from approved where person = me and who = person_;
      insert into approved (person, who, friend) values (me, person_, friend_);
      if not friend_ then perform tell(person_, 'let_in', me, person_); end if;
    end if;
    delete from ignored where person = me and who = person_;
  else
    delete from approved where person = me and who = person_;
    -- They'd be asking for it again otherwise, without having.
    if was then delete from approved where person = person_ and who = me and friend; end if;
  end if;
end $$;
update act set fn = 'approve'::regproc::oid::regprocedure where name = 'approve';
create or replace function go_private(yes_ boolean default true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare me bigint := consent('rule');
begin
  delete from may where thing = me and act = 'see';
  if yes_ then
    insert into may (thing, act, stand, who, reach) values (me, 'see', 'anyone', 1, 'itself'), (me, 'see', 'approved', me, 'inside');
    insert into approved (person, who, friend) select me, person, false from follow where place = me and person <> me on conflict do nothing;
  else insert into may (thing, act, stand) values (me, 'see', 'anyone'); end if;
end $function$
;
drop function open_poll(bigint, text, text[], integer, timestamptz, boolean, uuid, text, text[], bigint, bigint, bigint[], bigint[]);
create or replace function open_poll(place_ bigint, question_ text, options_ text[], answers_ integer default 1, ends_ timestamp with time zone default NULL::timestamp with time zone, secret_ boolean default false, key_ uuid default uuidv7(), text_ text default NULL::text, emojis_ text[] default '{}'::text[], reply_to_ bigint default NULL::bigint, quotes_ bigint default NULL::bigint, mentions_ bigint[] default '{}'::bigint[], with_ bigint[] default '{}'::bigint[], dated_ timestamptz default null)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare o text; a bigint; n int := 0;
  id_ bigint := say(place_, coalesce(text_, question_), case when text_ is not null then question_ end, reply_to_, quotes_, mentions_, with_, dated_ => dated_, key_ => key_);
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
end $function$
;
update act set fn = 'open_poll'::regproc::oid::regprocedure where name = 'open_poll';

grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;
