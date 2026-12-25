-- Accounts as this server keeps them: how someone gets in, what's signed in, who runs the server, who may come.
-- A way of signing in brings a migration of its own with a table that points at `server.way`, and nothing here or in
-- another way's names it.

-- One way into an account. What proves it is in the table of its kind, whose key this is.
create table server.way (
  id uuid primary key default uuidv7(),
  account uuid not null references account on delete cascade,
  kind text not null,
  added_at timestamptz not null default now()
);
create index way_account on server.way (account);

-- There while anything is signed in to the account. Whatever a sign-in gives points here, so signing out everywhere
-- is deleting this one row, also for what's added later.
create table server.signed_in (
  account uuid primary key references account on delete cascade
);
insert into server.signed_in select distinct account from server.session;

alter table server.session drop constraint session_account_fkey,
  add foreign key (account) references server.signed_in on delete cascade,
  -- What it was made with; it ends when that's taken away. Null for one that was made without.
  add way uuid references server.way on delete cascade,
  -- When somebody last showed that the account is theirs.
  add proved_at timestamptz not null default now();
create index session_way on server.session (way);

-- A session that somebody made for a program: maybe only as some of the account's people, and with the account's
-- say over the server only if `governs`.
create table server.program (
  session bytea primary key references server.session on delete cascade,
  id uuid not null unique default uuidv7(),
  label text not null,
  limited boolean not null,
  governs boolean not null
);
-- Whom one that's limited may act as. If they're all gone it may act as nobody.
create table server.program_person (
  session bytea not null references server.program on delete cascade,
  person bigint not null references thing on delete cascade,
  primary key (session, person)
);
create index program_person_person on server.program_person (person);

-- The people a live session may act as.
create function server.people_of(token_ bytea) returns setof bigint language sql stable set search_path = public, pg_temp as $$
  select a.person from server.session s join acts_as a on a.account = s.account left join server.program p on p.session = s.token
  where s.token = token_ and s.until > now()
    and (p.session is null or not p.limited or exists (select 1 from server.program_person x where x.session = s.token and x.person = a.person))
$$;

-- Those who run the server. One of them owns it, and says who the others are.
create table server.keeper (
  account uuid primary key references account on delete cascade,
  owner boolean not null
);
create unique index keeper_owner on server.keeper (owner) where owner;
-- The one link that makes an owner while there is none, by its SHA-256.
create table server.setup (
  one boolean primary key default true check (one),
  token bytea not null
);
-- What the keepers set. Null: not set, so the default holds.
create table server.policy (
  one boolean primary key default true check (one),
  signups text check (signups in ('open', 'invite')),
  invites text check (invites in ('members', 'admins', 'owner'))
);
insert into server.policy default values;
-- Keys what is too short to be kept by its hash alone. Used if whoever runs the server gives none.
create table server.pepper (
  one boolean primary key default true check (one),
  value text not null
);

-- An invitation to have an account here, by the SHA-256 of its token, and maybe to come into some places too.
create table server.invite (
  id uuid primary key default uuidv7(),
  token bytea not null unique,
  -- Null: whoever runs the server.
  maker bigint references thing on delete cascade,
  made_at timestamptz not null default now(),
  until timestamptz not null,
  uses int not null default 0,
  max_uses int not null check (max_uses > 0),
  revoked boolean not null default false,
  check (uses <= max_uses)
);
create index invite_maker on server.invite (maker);
create table server.invite_place (
  invite uuid not null references server.invite on delete cascade,
  place bigint not null references thing on delete cascade,
  primary key (invite, place)
);
create index invite_place_place on server.invite_place (place);
create table server.invite_role (
  invite uuid not null,
  place bigint not null,
  role bigint not null references thing on delete cascade,
  until timestamptz,
  primary key (invite, role),
  foreign key (invite, place) references server.invite_place on delete cascade
);
create index invite_role_place on server.invite_role (invite, place);
create index invite_role_role on server.invite_role (role);
-- Who came into a place by whose invitation, to be taken back if their account is removed.
create table server.received (
  person bigint not null references thing on delete cascade,
  place bigint not null references thing on delete cascade,
  maker bigint not null references thing on delete cascade,
  primary key (person, place)
);
create index received_place on server.received (place);
create index received_maker on server.received (maker);

-- No invitation to the place works until then, however it was made.
create table server.invites_paused (
  place bigint primary key references thing on delete cascade,
  until timestamptz not null
);
create function server.while_paused() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from server.invites_paused p where p.place = new."to" and p.until > now()) then
    perform refuse('AN403', format('invites to %s are paused for now', coalesce((select name from named where thing = new."to"), 'that place')));
  end if;
  return new;
end $$;
create trigger while_paused before update of uses_left on invite for each row execute function server.while_paused();

-- How many tries somebody has left, as the time at which they'd have all of them again. Not worth writing to the log.
create unlogged table server.tried (
  what text not null,
  who text not null,
  whole_at timestamptz not null,
  primary key (what, who)
);
create index tried_whole_at on server.tried (whole_at);

-- As pages count time.
create function server.ms(at timestamptz) returns bigint language sql immutable parallel safe return (extract(epoch from at) * 1000)::bigint;

grant select, insert, update, delete on all tables in schema server to world_server;
grant execute on function server.people_of(bytea), server.ms(timestamptz) to world_server;
-- Tables that ways bring.
alter default privileges in schema server grant select, insert, update, delete on tables to world_server;
