-- What a post, a like and an edit cost where there are no filters or rules, by how many places elsewhere have one of each,
-- and what a post costs in a channel that has some itself.
-- psql -d <database filled by generate.sql> -v elsewhere=100000 -v here=0 -f bench/elsewhere.sql
-- Processor time, not time on the clock, so that other programs on the machine count for little. As superuser; rolled back.
\set QUIET on
\pset footer off
\set ON_ERROR_STOP 1
set jit = off;
begin;
create temp table took (what text, us float8);
create function pg_temp.used() returns float8 language sql volatile as $$ select split_part(pg_read_file('/proc/self/schedstat'), ' ', 1)::float8 / 1000 $$;
select set_config('bench.place', p.place::text, true) from placed p join channel c on c.thing = p.place
  join member m on m.of = (select place from placed where thing = p.place and shares limit 1) and m.person = 10000000 limit 1 \g /dev/null
insert into filter (place, how, what, does) select 10010000 + x, 'words', 'zzz', 'refuse' from generate_series(1, :elsewhere) x;
insert into whenever (person, place, what, act) select 10010000 + x, 10010000 + x, w, 'like' from generate_series(1, :elsewhere) x, unnest('{placed,is_a,liked}'::text[]) w;
insert into filter (place, how, what, does) select current_setting('bench.place')::bigint, 'words', 'zz' || x, 'refuse' from generate_series(1, :here) x;
insert into whenever (person, place, what, act) select 10000000 + x, current_setting('bench.place')::bigint, 'placed', 'like' from generate_series(1, :here) x;
analyze filter; analyze whenever;
do $$
declare t float8; g bigint := current_setting('bench.place'); liked_ bigint; id bigint; n int := 200;
begin
  select max(p.thing) into liked_ from placed p where p.place between 10000100 and 10000200;
  for k in 0..10 loop
    t := pg_temp.used(); for i in 1..n loop id := (perform_as(10000100 + i, 'say', jsonb_build_object('place', 10000100 + i, 'text', 'the lamp turns every nine seconds')))::bigint; end loop;
    insert into took values ('post on own page', (pg_temp.used() - t) / n);
    t := pg_temp.used(); for i in 1..n loop perform perform_as(10000000, 'say', jsonb_build_object('place', g, 'text', 'the lamp turns every nine seconds')); end loop;
    insert into took values ('post in the channel', (pg_temp.used() - t) / n);
    t := pg_temp.used(); for i in 1..n loop perform perform_as(10000000 + i, 'like', jsonb_build_object('thing', liked_, 'yes', k % 2 = 0)); end loop;
    insert into took values ('like', (pg_temp.used() - t) / n);
    t := pg_temp.used(); for i in 1..n loop perform perform_as(10000100 + n, 'change', jsonb_build_object('thing', id, 'text', 'edited ' || i || ' ' || k)); end loop;
    insert into took values ('edit', (pg_temp.used() - t) / n);
    -- The first round plans.
    if k = 0 then delete from took; end if;
  end loop;
end $$;
select what, round(percentile_cont(0.5) within group (order by us)) as "median µs", round(min(us)) as least from took group by what order by what;
rollback;
