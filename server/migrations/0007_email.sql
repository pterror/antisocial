create table server.email (
  way uuid primary key references server.way on delete cascade,
  address text not null unique
);
-- A link that was sent, by the SHA-256 of its token.
create table server.email_link (
  token bytea primary key,
  address text not null,
  -- The account that asked to have the address added; null to sign in.
  account uuid references account on delete cascade,
  until timestamptz not null
);
create index email_link_account on server.email_link (account);
create index email_link_until on server.email_link (until);
-- The mail server, as set on the settings page. Null: not set, so the default holds.
create table server.smtp (
  one boolean primary key default true check (one),
  host text,
  port int check (port between 1 and 65535),
  tls text check (tls in ('none', 'starttls', 'tls')),
  username text,
  password text,
  sender text
);
insert into server.smtp default values;
