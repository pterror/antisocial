create table server.device_key (
  way uuid primary key references server.way on delete cascade,
  -- A point on P-256, compressed as SEC 1 has it.
  public_key bytea not null unique
);
create table server.device_key_asked (
  challenge text primary key,
  until timestamptz not null
);
create index device_key_asked_until on server.device_key_asked (until);
