create table server.passkey (
  way uuid primary key references server.way on delete cascade,
  credential bytea not null unique,
  -- The key as COSE has it, in the JSON of `webauthn-rs`.
  public_key jsonb not null,
  counter bigint not null,
  backup_eligible boolean not null,
  backed_up boolean not null
);
-- What was asked of an authenticator that hasn't answered yet.
create table server.passkey_asked (
  challenge bytea primary key,
  registers boolean not null,
  -- Opaque: `webauthn-rs`'s own.
  state jsonb not null,
  until timestamptz not null
);
create index passkey_asked_until on server.passkey_asked (until);
