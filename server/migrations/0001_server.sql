-- What this server keeps for itself, beside the world: who is signed in, and how a file it has becomes a thing.

create schema server;
grant usage on schema server to world_server;

-- `token` is the SHA-256 of what the client holds, so that reading this table gives nobody a way in.
create table server.session (
  token bytea primary key,
  account uuid not null references account on delete cascade,
  made_at timestamptz not null default now(),
  until timestamptz not null
);
create index session_account on server.session (account);
create index session_until on server.session (until);
grant select, insert, update, delete on server.session to world_server;

-- Bytes given to the file store, made into something to be placed, captioned and seen.
create function server.add_media(file text, width int default null, height int default null, seconds float8 default null, key uuid default uuidv7())
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint := new_thing(add_media.key); hash_ bytea := decode(add_media.file, 'hex');
begin
  if not exists (select 1 from file f where f.hash = hash_) then perform refuse('AN404', 'there is no such file'); end if;
  insert into media (thing, file, width, height, seconds) values (id_, hash_, add_media.width, add_media.height, add_media.seconds);
  return id_;
end $$;
grant execute on function server.add_media(text, int, int, float8, uuid) to world_server;
select add_act('add_media', 'server.add_media', '{add}', 'make a thing of a file');
