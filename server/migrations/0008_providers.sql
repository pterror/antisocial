-- Others' OpenID providers that people here can sign in with.
create table server.provider (
  id text primary key,
  name text not null,
  issuer text not null,
  client_id text not null,
  client_secret text,
  scopes text[] not null
);
create table server.identity (
  way uuid primary key references server.way on delete cascade,
  issuer text not null,
  subject text not null,
  unique (issuer, subject)
);
-- Somebody who left for a provider and isn't back.
create table server.provider_asked (
  state bytea primary key,
  provider text not null,
  verifier text not null,
  nonce text not null,
  -- The SHA-256 of a cookie, so that only the browser that left can come back.
  browser bytea not null,
  -- The account to add it to; null to sign in.
  account uuid references account on delete cascade,
  -- For a new account, if it comes to that.
  name text,
  invite text,
  setup text,
  until timestamptz not null
);
create index provider_asked_account on server.provider_asked (account);
create index provider_asked_until on server.provider_asked (until);
