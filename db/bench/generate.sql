-- Fills an empty, migrated database with a skewed world: a few huge channels and accounts, many small ones.
-- psql -v people=200000 -v servers=2000 -v things=10000000 -v likes=20000000 -f generate.sql
-- Rows go in without triggers, and what triggers keep is worked out at the end in bulk.
\set ON_ERROR_STOP 1
\timing on
set session_replication_role = replica;
set synchronous_commit = off;
select setseed(0.42);

-- Ids say what they are: people from 10M, servers 20M, channels 30M, what's said from 100M.
\set p 10000000
\set s 20000000
\set c 30000000
\set m 100000000
\set channels (:servers * 10)

insert into thing (id, key) select :p + i, gen_random_uuid() from generate_series(0, :people - 1) i;
insert into named select :p + i, 'person ' || i from generate_series(0, :people - 1) i;
insert into handle select 1, 'person' || i, :p + i from generate_series(0, :people - 1) i;
insert into may (thing, act, stand, who, reach)
  select :p + i, a, st, case when st = 'self' then :p + i else 1 end, r from generate_series(0, :people - 1) i,
    (values ('manage', 'self', 'both'), ('notice', 'anyone', 'itself'), ('reach', 'anyone', 'itself'), ('ask', 'anyone', 'itself'),
      ('add', 'anyone', 'inside'), ('react', 'anyone', 'inside')) v(a, st, r);
-- One account in ten is private.
insert into may (thing, act, stand, who, reach)
  select :p + i, 'see', 'anyone', 1, case when i % 10 = 7 then 'itself' else 'both' end from generate_series(0, :people - 1) i;
insert into may (thing, act, stand, who, reach) select :p + i, 'see', 'approved', :p + i, 'inside' from generate_series(7, :people - 1, 10) i;

insert into thing (id, author, key) select :s + i, :p + i, gen_random_uuid() from generate_series(0, :servers - 1) i;
insert into named select :s + i, 'server ' || i from generate_series(0, :servers - 1) i;
insert into community select :s + i from generate_series(0, :servers - 1) i;
insert into may (thing, act, stand, who) select :s + i, 'manage', 'self', :p + i from generate_series(0, :servers - 1) i;
insert into may (thing, act, stand, who) select :s + i, 'enter', 'member', :s + i from generate_series(0, :servers - 1) i;
insert into thing (id, author, key) select :c + i, :p + i / 10, gen_random_uuid() from generate_series(0, :channels - 1) i;
insert into named select :c + i, 'channel ' || i from generate_series(0, :channels - 1) i;
insert into channel select :c + i from generate_series(0, :channels - 1) i;
insert into placed (thing, place, pos, quiet) select :c + i, :s + i / 10, 1600000000000000 + i, true from generate_series(0, :channels - 1) i;
-- One channel in ten is for a role of its own: another group.
insert into thing (id, key) select :c + 5000000 + i, gen_random_uuid() from generate_series(9, :channels - 1, 10) i;
insert into role select :c + 5000000 + i, 10 from generate_series(9, :channels - 1, 10) i;
insert into may (thing, act, stand, who, yes) select :c + i, 'enter', 'anyone', 1, false from generate_series(9, :channels - 1, 10) i;
insert into may (thing, act, stand, who) select :c + i, 'enter', 'member', :c + 5000000 + i from generate_series(9, :channels - 1, 10) i;

insert into member (of, person, since) select :s + floor(:servers * power(random(), 2))::int, :p + floor(:people * random())::int, '2024-01-01'
  from generate_series(1, :people * 5) on conflict do nothing;
insert into follow (person, place) select :p + floor(:people * random())::int, :p + floor(:people * power(random(), 2.5))::int
  from generate_series(1, :people * 50) on conflict do nothing;
insert into approved select place, person from follow where (place - :p) % 10 = 7 and random() < 0.8 and place <> person on conflict do nothing;
-- Someone in a hundred servers, following two thousand people: person 0. Person 1000 follows sixty.
insert into member (of, person, since) select :s + i, :p, '2024-01-01' from generate_series(0, 99) i on conflict do nothing;
insert into follow select :p, :p + i * 7 from generate_series(1, 2000) i on conflict do nothing;

create temp table sentence as select i, string_agg('w' || floor(30000 * power(random(), 3))::int, ' ') as body from generate_series(1, 300000) i, generate_series(1, 14) w group by i;
create unique index on sentence (i);
-- Seven in ten are in channels, two on people's pages, one a comment on what someone posted.
create temp table made as select n, random() as r, floor(:people * power(random(), 1.5))::int as who, 1 + floor(300000 * random())::int as sentence from generate_series(0, :things - 1) n;
insert into thing (id, author, key, made_at) select :m + n, :p + who, uuidv7(make_interval(secs => -(:things - n) * 9.0)), now() - make_interval(secs => (:things - n) * 9.0) from made order by n;
insert into said select :m + n, body from made join sentence on i = sentence order by n;
insert into is_a select :m + n, (select id from kind where name = 'said') from made order by n;
insert into is_a select i.thing, k.id from kind k, lateral (select thing from channel where k.name = 'channel' union all select thing from community where k.name = 'community' union all select thing from role where k.name = 'role') i;
create temp table posts as select row_number() over (order by n) - 1 as k, :m + n as id from made where r >= 0.7 and r < 0.9;
create unique index on posts (k);
insert into placed (thing, place, pos, actor)
  select :m + n, case when r < 0.7 then :c + floor(:channels * power(random(), 3))::int when r < 0.9 then :p + who else null end,
    (extract(epoch from now() - make_interval(secs => (:things - n) * 9.0)) * 1000000)::bigint, :p + who from made where r < 0.9 order by n;
create temp table comments as select :m + n as id, who, n, p.id as post from made join posts p on p.k = floor((select count(*) from posts) * power(r * 10 - 9, 3))::int where r >= 0.9;
insert into placed (thing, place, pos, actor) select id, post, (extract(epoch from now() - make_interval(secs => (:things - n) * 9.0)) * 1000000)::bigint, :p + who from comments;
insert into refers select id, 'reply', post from comments;
-- One message in fifty in channels mentions someone, a few of them the person with a hundred servers.
insert into refers select :m + n, 'mention', case when random() < 0.05 then :p else :p + floor(:people * random())::int end from made where r < 0.014;

insert into liked select :m + floor(:things * random())::int, :p + floor(:people * random())::int, now() from generate_series(1, :likes) on conflict do nothing;
insert into reaction select :m + floor(:things * random())::int, :p + floor(:people * random())::int, (array['👍','🎉','🐸'])[1 + floor(random() * 3)::int], now() from generate_series(1, :likes / 10) on conflict do nothing;
-- Something everybody liked.
insert into liked select (select max(id) from posts), :p + i, now() from generate_series(0, :people - 1) i on conflict do nothing;
insert into vote select thing, person, case when random() < 0.8 then 1 else -1 end, now() from (
  select p.thing, :p + floor(:people * random())::int as person from placed p, generate_series(1, 8) where p.place between :c and :c + 20) x on conflict do nothing;

insert into tally select thing, 'liked', '', 0, count(*), null from liked group by 1;
insert into tally select thing, 'reaction', emoji, 0, count(*), null from reaction group by 1, 3;
insert into tally select thing, 'vote', '', 0, count(*), sum(value) from vote group by 1;
insert into tally select target, 'refers', how, 0, count(*), null from refers group by 1, 3;
insert into tally select place, 'follow', '', 0, count(*), null from follow group by 1;
insert into tally select of, 'member', '', 0, count(*), null from member group by 1;
insert into ranks_by select :c + i, r from generate_series(0, 20) i, unnest('{top,hot}'::text[]) r;
insert into ranked select p.thing, p.place, b.ranking, case b.ranking when 'top' then score_top(x.c, t.made_at) else score_hot(x.c, t.made_at) end
  from ranks_by b join placed p on p.place = b.place join thing t on t.id = p.thing cross join lateral (select coalesce(counts_of(p.thing), '{}') c offset 0) x;
insert into words select n.thing, setweight(to_tsvector('simple', n.name), 'A'), array(select p.place from placed p where p.thing = n.thing and p.shares) from named n;
insert into words select s.thing, setweight(to_tsvector('simple', s.body), 'A'), array(select p.place from placed p where p.thing = s.thing and p.shares) from said s;
insert into notice (person, why, actor, about, at) select t.author, 'liked', l.person, l.thing, t.made_at from liked l join thing t on t.id = l.thing where l.person % 5 = 0 order by t.made_at;
insert into seen select m.person, p.thing, (extract(epoch from now() - interval '1 day' * power(random(), 2) * 30) * 1000000)::bigint
  from member m join placed p on p.place = m.of where p.thing % 10 < 3 or m.person = :p on conflict do nothing;

select setval(pg_get_serial_sequence('thing', 'id'), (select max(id) from thing));
set session_replication_role = origin;
vacuum (analyze);
