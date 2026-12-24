-- Between people, and between people and groups. A "person" is any thing that acts: a person, one of
-- their other selves, a program, a page. Nothing says which.

create table member (
  of bigint not null references thing on delete cascade,
  person bigint not null references thing on delete cascade,
  since timestamptz not null default now(),
  until timestamptz,
  actor bigint,
  primary key (of, person)
);
create index member_person on member (person, of);

-- A group also has as members everyone who stands so to something: friends of priya, those who chose
-- "I like games", members of another group.
create table includes (
  of bigint not null references thing on delete cascade,
  stand text collate "C" not null,
  who bigint not null references thing on delete cascade,
  primary key (of, stand, who)
);
create index includes_who on includes (who);

-- A role is a group with a place in an order: who may manage whom goes by rank, lower being higher up.
create table role (
  thing bigint primary key references thing on delete cascade,
  rank int not null default 0,
  color text,
  apart boolean not null default false,
  mentionable boolean not null default false
);

create table follow (
  person bigint not null references thing on delete cascade,
  place bigint not null references thing on delete cascade,
  since timestamptz not null default now(),
  primary key (person, place)
);
create index follow_place on follow (place, person);

-- One side of an agreement. Both sides make a friendship; one alone is a request, or an approved follower.
create table approved (
  person bigint not null references thing on delete cascade,
  who bigint not null references thing on delete cascade,
  since timestamptz not null default now(),
  primary key (person, who),
  check (person <> who)
);
create index approved_who on approved (who, person);
create view friend as
  select a.person, a.who, greatest(a.since, b.since) as since
  from approved a join approved b on b.person = a.who and b.who = a.person;

-- Not hearing someone or something. Theirs alone, and nobody is told.
create table mute (
  person bigint not null references thing on delete cascade,
  who bigint not null references thing on delete cascade,
  until timestamptz,
  primary key (person, who)
);
create index mute_who on mute (who);

-- What someone may not do to anything a person made, wherever it is. A "block" is a few of these and a mute.
create table refuses (
  person bigint not null references thing on delete cascade,
  who bigint not null references thing on delete cascade,
  act text collate "C" not null,
  until timestamptz,
  primary key (person, who, act)
);
create index refuses_who on refuses (who, person);

create table invited (
  "to" bigint not null references thing on delete cascade,
  person bigint not null references thing on delete cascade,
  actor bigint,
  at timestamptz not null default now(),
  primary key ("to", person)
);
create index invited_person on invited (person);

create table asked (
  "to" bigint not null references thing on delete cascade,
  person bigint not null references thing on delete cascade,
  words text,
  at timestamptz not null default now(),
  primary key ("to", person)
);
create index asked_person on asked (person);

-- An invitation for whoever has the code. It makes them a member of `to` and of each `invite_role`.
create table invite (
  code text primary key,
  "to" bigint not null references thing on delete cascade,
  actor bigint,
  made_at timestamptz not null default now(),
  until timestamptz,
  uses_left int check (uses_left >= 0)
);
create index invite_to on invite ("to");
create table invite_role (
  code text not null references invite on delete cascade,
  role bigint not null references thing on delete cascade,
  primary key (code, role)
);
create index invite_role_role on invite_role (role);

-- How someone is known in a place, over how they're known elsewhere.
create table known_as (
  person bigint not null references thing on delete cascade,
  place bigint not null references thing on delete cascade,
  name text,
  picture bigint references thing on delete set null,
  about text,
  primary key (person, place)
);
create index known_as_place on known_as (place);
create index known_as_picture on known_as (picture);

-- Ways a person can stand to something, for rules and groups to name. Each is a table with a column for
-- the something and one for the person. `stands` is all of them as one view, made again when one is added.
create table standing (
  name text collate "C" primary key,
  tbl regclass not null,
  who_col name not null,
  person_col name not null,
  until_col name
);
