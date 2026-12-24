#!/usr/bin/env bash
# Times acts on a database filled by generate.sql, with pgbench: many clients on the same machine, each act its own
# transaction. It writes to that database.
#   bench/writes.sh <database> [clients] [seconds]
set -euo pipefail
db=$1 clients=${2:-16} seconds=${3:-15}
work=$(mktemp -d); trap 'rm -r "$work"' EXIT
q() { psql -d "$db" -XqAt -c "$1"; }
first=10000000 people=$(q "select count(*) from thing where id >= 10000000 and id < 20000000")
general=$(q "select p.place from placed p join channel c on c.thing = p.place join member m on m.of = (select place from placed where thing = p.place and shares limit 1) and m.person = $first limit 1")
newest=$(q "select max(thing) from said s where exists (select 1 from placed p where p.thing = s.thing and p.place >= $first and p.place < $first + $people)")
run() { # name, script
  echo "$2" > "$work/$1.sql"
  pgbench -d "$db" -n -M prepared -c "$clients" -j "$clients" -T "$seconds" -f "$work/$1.sql" 2>&1 \
    | awk -v name="$1" '/^latency average/ {l = $4} /^tps/ {t = $3} /number of failed/ {f = $5} /ERROR/ {print > "/dev/stderr"} END {printf "| %s | %.0f | %.2f | %s |\n", name, t, l, f}'
}
echo "| act, $clients at once | a second | average ms | failed |"
echo "| --- | --- | --- | --- |"
run "say-on-ones-own-page" "\\set me random($first, $first + $people - 1)
select perform_as(:me::bigint, 'say', jsonb_build_object('place', :me::bigint, 'text', 'the lamp turns every nine seconds and nobody minds'));"
run "say-in-one-channel-all-at-once" "select perform_as($first, 'say', jsonb_build_object('place', $general, 'text', 'the lamp turns every nine seconds and nobody minds'));"
run "say-in-one-channel-all-at-once--20-in-a-transaction" "select count(perform_as($first, 'say', jsonb_build_object('place', $general, 'text', 'the lamp turns every nine seconds and nobody minds ' || i))) from generate_series(1, 20) i;"
run "like-one-thing-all-at-once" "\\set me random($first, $first + $people - 1)
\\set yes random(0, 1)
select perform_as(:me::bigint, 'like', jsonb_build_object('thing', $newest, 'yes', :yes::int = 1));"
run "read-a-channel-up-to-now" "select perform_as($first, 'read_to', jsonb_build_object('place', $general, 'pos', (extract(epoch from now()) * 1000000)::bigint));"
