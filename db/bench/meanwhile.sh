#!/usr/bin/env bash
# How long other people wait while something big runs: they post beside, like and answer the posts of the person it's about.
#   bench/meanwhile.sh <database filled by generate.sql> <nothing|remove|delete|forget> [person] [clients] [seconds at least]
# It writes to that database, and `remove` and `delete` take the person's posts for good.
set -euo pipefail
db=$1 what=$2 person=${3:-10000000} clients=${4:-8} seconds=${5:-10}
work=$(mktemp -d); trap 'rm -r "$work"' EXIT
q() { psql -d "$db" -XqAt -v ON_ERROR_STOP=1 -c "$1"; }
q "create schema if not exists bench;
create table if not exists bench.theirs (n bigint primary key, thing bigint, place bigint);
truncate bench.theirs;
insert into bench.theirs select row_number() over (), t.id, p.place from (select id from thing where author = $person and id >= 100000000 order by random() limit 20000) t join lateral (select place from placed where thing = t.id and shares limit 1) p on true;
create or replace function bench.beside(me bigint, i bigint, how int) returns void language plpgsql as \$\$
declare t bench.theirs;
begin
  select * into t from bench.theirs where n = i;
  if how = 0 then perform perform_as(me, 'say', jsonb_build_object('place', me, 'text', 'on my own page'));
  elsif how = 1 then perform perform_as(me, 'say', jsonb_build_object('place', t.place, 'text', 'beside them'));
  elsif how = 2 then perform perform_as(me, 'like', jsonb_build_object('thing', t.thing, 'yes', true));
  else perform perform_as(me, 'say', jsonb_build_object('place', t.thing, 'text', 'an answer')); end if;
-- Gone by now, or not for them.
exception when others then null;
end \$\$;"
posts=$(q "select count(*) from bench.theirs")
had=$(q "select count(*) from thing where author = $person")
cat > "$work/beside.sql" <<END
\\set me random(10000001, 10000001 + 1999)
\\set i random(1, $posts)
\\set how random(0, 3)
select bench.beside(:me, :i, :how);
END
rounds="do \$\$ declare n int := 1; t timestamptz; k int := 0; most float8 := 0; b timestamptz := clock_timestamp(); begin
  loop t := clock_timestamp(); ROUND commit; k := k + 1; most := greatest(most, extract(epoch from clock_timestamp() - t) * 1000); exit when DONE; end loop;
  raise notice 'then % portions in % s, the longest % ms', k, round(extract(epoch from clock_timestamp() - b), 1), round(most); end \$\$"
later=${rounds/ROUND/n := run_later();}; later=${later/DONE/n = 0}
forget=${rounds/ROUND/n := forget_old()::int;}; forget=${forget/DONE/n = 1}
(cd "$work" && exec pgbench -d "$db" -n -M prepared -c "$clients" -j "$clients" -T 100000 -l --log-prefix=l -f beside.sql > out 2>&1) & load=$!
timeout "$((seconds / 3 + 1))" tail --pid=$load -f /dev/null || true
from=$(date +%s.%N)
call() { psql -d "$db" -Xq -v ON_ERROR_STOP=1 -c '\timing on' -c "$1" 2>&1 | grep -E 'Time|NOTICE|ERROR' | sed 's/^NOTICE:  //'; }
case $what in
  nothing) timeout "$seconds" tail --pid=$load -f /dev/null || true;;
  remove) call "select perform_as($person, 'remove_mine', '{}')"; call "$later";;
  delete) call "select perform_as($person, 'delete_me', '{\"words_stay\": false}')"; call "$later";;
  forget) call "$forget";;
esac
to=$(date +%s.%N)
# What pgbench has not written yet is lost with it.
timeout 3 tail --pid=$load -f /dev/null || true
kill $load; wait $load 2>/dev/null || true
echo "the person had $had things; took $(perl -e "printf '%.1f', $to - $from") s"
cat "$work"/l.* | perl -ane 'my $t = $F[4] + $F[5] / 1e6; push @{$t < '"$from"' ? \@a : $t <= '"$to"' ? \@b : []}, $F[2] / 1000;
  END { for (["before", \@a], ["while", \@b]) { my @s = sort { $a <=> $b } @{$_->[1]}; next unless @s;
    printf "others, %-6s: %d acts, median %.1f ms, 99 in 100 under %.1f, longest %.0f\n", $_->[0], scalar @s, $s[@s / 2], $s[int(@s * 0.99)], $s[-1] } }'
