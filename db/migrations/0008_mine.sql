-- What is one person's alone, what is only now, and what is still to come.

-- How far someone has read in a place: `placed.pos` of the newest thing they've seen there.
create table seen (
  person bigint not null references thing on delete cascade,
  place bigint not null references thing on delete cascade,
  upto bigint not null,
  primary key (person, place)
);
create index seen_place on seen (place);

-- Anything a part keeps for a person about a thing: a theme, a nickname they gave a friend, a draft.
-- Each is a row of its own, so two devices changing two of them both win.
create table setting (
  person bigint not null references thing on delete cascade,
  about bigint not null default 1 references thing on delete cascade,
  key text collate "C" not null,
  value jsonb not null,
  at timestamptz not null default now(),
  primary key (person, about, key)
);
create index setting_about on setting (about);

-- How a place is laid out. A part is one row, so two people can arrange a place at once.
create table part (
  id bigint generated always as identity primary key,
  place bigint not null references thing on delete cascade,
  within bigint references part on delete cascade,
  rank text collate "C" not null,
  module text not null,
  options jsonb not null default '{}'
);
create index part_place on part (place);
create index part_within on part (within);
-- Someone's own changes to it. A null column leaves that to the place, which can go on changing.
create table part_mine (
  person bigint not null references thing on delete cascade,
  part bigint not null references part on delete cascade,
  hidden boolean,
  within bigint references part on delete set null,
  rank text collate "C",
  options jsonb,
  primary key (person, part)
);
create index part_mine_part on part_mine (part);
create index part_mine_within on part_mine (within);
select remembers('part', 'place');

-- Accounts are for signing in, and are outside the world: nothing in it points at one, so nobody in it
-- can tell which people are one person's.
create table account (
  id uuid primary key default uuidv7(),
  made_at timestamptz not null default now()
);
create table acts_as (
  account uuid not null references account on delete cascade,
  person bigint not null references thing on delete cascade,
  primary key (account, person)
);
create index acts_as_person on acts_as (person);

-- Who is connected and where they are, while they are. Unlogged: never written to the log or to a
-- replica, and empty after a crash, when every connection is gone too. A server removes its own rows when a
-- connection closes and when it starts. What changes many times a second (a cursor) isn't here at all:
-- the server passes it between connections, to those who are in the place by these rows.
create unlogged table connection (
  id uuid primary key default uuidv7(),
  server text not null,
  person bigint not null,
  since timestamptz not null default now(),
  -- 'here', 'away', 'busy': their word for it.
  doing text not null default 'here'
);
create index connection_person on connection (person);
create index connection_server on connection (server);
create unlogged table here (
  connection uuid not null references connection on delete cascade,
  place bigint not null,
  person bigint not null,
  since timestamptz not null default now(),
  primary key (connection, place)
);
create index here_place on here (place, person);
select add_standing('here', 'here', 'place', 'person');

-- Something to be done at a time, by someone, whether or not anyone is there. What they may do is
-- checked then. The server sleeps until the earliest, and runs `run_later`.
create table later (
  id bigint generated always as identity primary key,
  at timestamptz not null,
  person bigint not null references thing on delete cascade,
  act text not null references act on delete cascade,
  args jsonb not null default '{}'
);
create index later_at on later (at);
create index later_person on later (person);
create index later_act on later (act);

-- Acts already done for a request, so one sent twice is done once. The server deletes old rows.
create table done (
  request uuid primary key,
  person bigint,
  at timestamptz not null default now(),
  answer jsonb
);
create index done_at on done (at);

-- An act on something this server doesn't decide for, on its way to whoever does, or answered.
create table proposal (
  request uuid primary key,
  place bigint not null references thing on delete cascade,
  person bigint not null references thing on delete cascade,
  act text not null,
  args jsonb not null,
  signature bytea,
  at timestamptz not null default now(),
  refused text
);
create index proposal_place on proposal (place);
create index proposal_person on proposal (person);
