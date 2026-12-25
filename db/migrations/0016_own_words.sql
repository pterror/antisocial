-- A person's name and what they say about themselves are their own words. Managing oneself doesn't give
-- that, because managing never gives changing words. It reaches the person only: what others put on
-- their page stays those people's.
create or replace function create_person(name_ text, handle_ text default null, account_ uuid default null, key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint;
begin
  insert into thing (key) values (key_) returning id into id_;
  insert into named values (id_, name_);
  insert into may (thing, act, stand, who, reach) values
    (id_, 'manage', 'self', id_, 'both'), (id_, 'write', 'self', id_, 'itself'), (id_, 'see', 'anyone', 1, 'both'), (id_, 'notice', 'anyone', 1, 'itself'),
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

-- Only a person is managed by themselves.
insert into may (thing, act, stand, who, reach)
  select thing, 'write', 'self', thing, 'itself' from may where act = 'manage' and stand = 'self' and who = thing and yes
on conflict do nothing;
