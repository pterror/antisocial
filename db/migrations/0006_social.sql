-- What people post, say about things, and choose. Each table is registered as anyone's would be.

select add_kind('named', false, 'name');
select add_kind('said', false, 'body');
select add_kind('role');
select remembers('named', 'thing');
select remembers('said', 'thing');

-- A conversation people go to: a channel, a thread, a group chat.
create table channel (
  thing bigint primary key,
  topic text,
  -- How it's drawn, for the client to pick a part by.
  style text not null default 'chat'
);
select add_kind('channel', true, 'topic');
select remembers('channel', 'thing');

-- A server, a community, a team, a family.
create table community (
  thing bigint primary key,
  about text
);
select add_kind('community', true, 'about');
select remembers('community', 'thing');

-- The conversation between exactly these people, whoever writes first. `people` is sorted.
create table between_us (
  thing bigint primary key,
  people bigint[] not null unique
);
select add_kind('between_us', true);

create table file (
  hash bytea primary key,
  size bigint not null,
  type text not null,
  -- How much has arrived, from the start. The bytes are in a file store, by hash.
  arrived bigint not null default 0,
  check (arrived <= size)
);
-- A picture, a recording, a document: a thing with bytes, so it can be captioned, liked and put in
-- several places, and is seen by whoever may see any of them. Two of these can share a file.
create table media (
  thing bigint primary key,
  file bytea not null references file,
  width int,
  height int,
  seconds float8
);
create index media_file on media (file);
select add_kind('media');

-- A person's or place's pictures by use: avatar, banner, icon.
create table pictured (
  thing bigint not null,
  use text not null,
  picture bigint not null,
  primary key (thing, use)
);
select add_fact('pictured', 'thing', 'picture');

create table detail (
  thing bigint not null,
  label text not null,
  value text not null,
  rank text collate "C",
  primary key (thing, label)
);
select add_fact('detail', 'thing');

create table event (
  thing bigint primary key,
  starts timestamptz not null,
  ends timestamptz,
  place_name text,
  canceled boolean not null default false,
  check (ends >= starts)
);
create index event_starts on event (starts);
select add_kind('event', false, 'place_name');
select remembers('event', 'thing');

-- A question whose answers are the things placed in it.
create table poll (
  thing bigint primary key,
  -- How many answers one person may give; null for any number.
  answers int default 1 check (answers > 0),
  ends timestamptz,
  secret boolean not null default false
);
select add_kind('poll');
select remembers('poll', 'thing');
create table chose (
  person bigint not null,
  poll bigint not null references poll on delete cascade,
  answer bigint not null,
  at timestamptz not null default now(),
  primary key (poll, person, answer)
);
select add_fact('chose', 'answer', 'person');
select counts('chose', 'answer');
select add_standing('chose', 'chose', 'answer', 'person');
create function chose_rules() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare p poll;
begin
  -- One person's answers to one poll, one at a time, so two devices can't together give too many.
  perform pg_advisory_xact_lock(20260102, hashint8(new.poll) # hashint8(new.person));
  select * into p from poll where thing = new.poll;
  if p.ends <= now() then perform refuse('AN410', 'this poll is over'); end if;
  if not exists (select 1 from placed where place = new.poll and thing = new.answer) then
    perform refuse('AN404', 'that is not one of the answers');
  end if;
  if (select count(*) from chose where poll = new.poll and person = new.person) >= p.answers then
    perform refuse('AN409', 'no more answers to give here');
  end if;
  return new;
end $$;
create trigger chose_rules before insert on chose for each row execute function chose_rules();

create table liked (
  thing bigint not null,
  person bigint not null,
  at timestamptz not null default now(),
  primary key (thing, person)
);
select add_fact('liked', 'thing', 'person');
select counts('liked', 'thing');
select tells('liked', 'person', 'thing');

create table reaction (
  thing bigint not null,
  person bigint not null,
  emoji text collate "C" not null,
  at timestamptz not null default now(),
  primary key (thing, person, emoji)
);
select add_fact('reaction', 'thing', 'person');
select counts('reaction', 'thing', 'emoji');
select tells('reaction', 'person', 'thing');

create table vote (
  thing bigint not null,
  person bigint not null,
  value int not null check (value in (-1, 1)),
  at timestamptz not null default now(),
  primary key (thing, person)
);
select add_fact('vote', 'thing', 'person');
select counts('vote', 'thing', null, 'value');

create table going (
  event bigint not null references event on delete cascade,
  person bigint not null,
  answer text not null,
  at timestamptz not null default now(),
  primary key (event, person)
);
select add_fact('going', 'event', 'person');
select counts('going', 'event', 'answer');
select tells('going', 'person', 'event');

create table viewed (
  thing bigint not null,
  person bigint not null,
  at timestamptz not null default now(),
  primary key (thing, person)
);
select add_fact('viewed', 'thing', 'person');
select counts('viewed', 'thing');

create table pinned (
  place bigint not null,
  thing bigint not null,
  actor bigint,
  at timestamptz not null default now(),
  rank text collate "C",
  primary key (place, thing)
);
select add_fact('pinned', 'place', 'thing');

-- Counting and telling for the tables made before there was anything to register them with.
select counts('follow', 'place');
select counts('member', 'of');
select counts('refers', 'target', 'how');
select tells('follow', 'person', 'place', 'place');
select tells('approved', 'person', 'who', 'who');
select tells('invited', 'actor', 'to', 'person');
select tells('asked', 'person', 'to');
select tells_where('refers', 'reply', 'author of item', 'target', null, 'thing', $$x.how = 'reply'$$);
select tells_where('refers', 'quote', 'author of item', 'target', null, 'thing', $$x.how = 'quote'$$);
select tells_where('refers', 'mention', 'author of item', 'target', 'target', 'thing', $$x.how = 'mention'$$);
select remembers('may', 'thing');
select remembers('member', 'of');

select add_standing('member', 'member', 'of', 'person', 'until');
select add_standing('follower', 'follow', 'place', 'person');
select add_standing('approved', 'approved', 'person', 'who');
-- `friend` is a view, which only this schema may register: a view's functions run as whoever reads it.
insert into standing values ('friend', 'friend', 'person', 'who');
select stands_again();

create function score_liked(counts jsonb, made timestamptz) returns float8 language sql immutable parallel safe return coalesce((counts->>'liked')::float8, 0);
create function score_top(counts jsonb, made timestamptz) returns float8 language sql immutable parallel safe return coalesce((counts->'vote'->>1)::float8, 0);
-- Ten times the votes is worth 12.5 hours. Nothing decays, so nothing has to be worked out again as time passes.
create function score_hot(counts jsonb, made timestamptz) returns float8 language sql immutable parallel safe
  return sign(score_top(counts, made)) * log(greatest(abs(score_top(counts, made)), 1)) + extract(epoch from made)::float8 / 45000;
select add_ranking('liked', 'score_liked');
select add_ranking('top', 'score_top');
select add_ranking('hot', 'score_hot');
