-- The way is the set of codes; each is gone once used.
create table server.recovery (
  way uuid primary key references server.way on delete cascade
);
create table server.recovery_code (
  -- Keyed under the pepper: 80 bits could be searched for if only hashed.
  code bytea primary key,
  way uuid not null references server.recovery on delete cascade
);
create index recovery_code_way on server.recovery_code (way);
