-- Apps that people sign in to with their account here. An app can also be named in the environment, so what's given
-- to one names it without pointing here.
create table server.app (
  id text primary key,
  name text not null,
  -- The SHA-256 of its secret; null for one that can't keep any.
  secret bytea
);
create table server.app_redirect (
  app text not null references server.app on delete cascade,
  uri text not null,
  primary key (app, uri)
);
create table server.app_code (
  code bytea primary key,
  app text not null,
  account uuid not null references server.signed_in on delete cascade,
  redirect_uri text not null,
  challenge text not null,
  nonce text,
  proved_at timestamptz not null,
  until timestamptz not null
);
create index app_code_account on server.app_code (account);
create index app_code_until on server.app_code (until);
create table server.app_token (
  token bytea primary key,
  app text not null,
  account uuid not null references server.signed_in on delete cascade,
  -- What it was given for, so that a code used twice ends it.
  code bytea not null unique,
  until timestamptz not null
);
create index app_token_account on server.app_token (account);
create index app_token_until on server.app_token (until);
-- What says who somebody is to apps is signed with the key that has begun and not ended. The next is made and
-- published when this one begins, so that apps have it long before it's used.
create table server.signing_key (
  id text primary key,
  -- PKCS #8.
  key bytea not null,
  began_at timestamptz,
  ended_at timestamptz,
  check (ended_at is null or began_at is not null)
);
create unique index signing_key_now on server.signing_key ((true)) where began_at is not null and ended_at is null;
create unique index signing_key_next on server.signing_key ((true)) where began_at is null;
