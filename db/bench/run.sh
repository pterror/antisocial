#!/usr/bin/env bash
# Times the queries that run all the time, on a database filled by generate.sql.
#   bench/run.sh <database> [plans directory]
# One client, prepared statements, caches warm, client on the same machine: median, 95th and 99th percentile in ms.
# Each case is run for the busiest person (a hundred servers, two thousand followed) and for a usual one.
set -euo pipefail
db=$1 plans=${2:-}
cd "$(dirname "$0")/.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
q() { psql -d "$db" -XAtc "$1"; }
busy=10000000
usual=$(q "select person from (select person, count(*) n from follow where person < 10000500 and person > $busy group by 1) f order by abs(n - 50), 1 limit 1")
server_of() { q "select of from member where person = $1 and of >= 20000000 order by of limit 1"; }
channels_of() { q "select array_agg(p.thing) from (select of from member where person = $1 and of between 20000000 and 29999999 order by of limit $2) m join placed p on p.place = m.of"; }
largest=$(q "select p.place from placed p where p.place between 30000000 and 30000005 group by 1 order by count(*) desc limit 1")
viral=$(q "select thing from tally where what = 'liked' order by n desc limit 1")
talked=$(q "select thing from tally where what = 'refers' and key = 'reply' order by n desc limit 1")
middle=$(q "select pos from placed where place = $largest order by pos offset (select count(*) / 2 from placed where place = $largest) limit 1")
now=$(date +%s)000000

CASES=${CASES:-.}
run() { [[ $1 =~ $CASES ]] || return 0 # name, query file or SQL, arguments...
  local name=$1 sql=$2; shift 2
  local file; file=$(tr -cs 'a-zA-Z0-9' '-' <<< "$name"); file=${file%-}
  if [ -e "queries/$sql.sql" ]; then sql=$(grep -v '^ *--' "queries/$sql.sql"); fi
  local call; call="execute c($(IFS='|'; echo "$*" | sed 's/|/, /g'))"
  # The first runs fill the caches and let Postgres settle on a plan it keeps.
  { case "$name" in *search*) echo "set plan_cache_mode = force_custom_plan;" ;; esac; echo "prepare c as $sql;"; for _ in 1 2 3 4 5 6; do echo "$call \\g /dev/null"; done; } > "$work/ready.sql"
  if [ -n "$plans" ]; then
    { cat "$work/ready.sql"; echo "explain (analyze, buffers, costs off) $call;"; } | psql -d "$db" -XqAt -v ON_ERROR_STOP=1 > "$plans/$file.txt"
  fi
  { cat "$work/ready.sql"; echo '\timing on'; for _ in $(seq "${TIMES:-200}"); do echo "$call \\g /dev/null"; done; } \
    | psql -d "$db" -Xq -v ON_ERROR_STOP=1 | awk '/^Time:/ {print $2}' | sort -n > "$work/t"
  awk -v name="$name" '{t[NR] = $1} END {printf "| %s | %.2f | %.2f | %.2f |\n", name, t[int(NR * .5) + 1], t[int(NR * .95) + 1], t[int(NR * .99) + 1]}' "$work/t"
}
[ -z "$plans" ] || mkdir -p "$plans"

echo "| read | median ms | 95% | 99% |"
echo "| --- | --- | --- | --- |"
for who in "$busy busy" "$usual usual"; do
  set -- $who; me=$1 as=$2
  run "$as: feed, 50" feed "$me" null null 50
  run "$as: feed, 50 from further back" feed "$me" "(${now} - 86400000000 * 30)" "9223372036854775807" 50
  run "$as: unread in every channel of up to 100 servers" unread "$me" "'$(channels_of "$me" 100)'" null
  run "$as: unread in the same, stopping at 100 each" unread "$me" "'$(channels_of "$me" 100)'" 100
  run "$as: unread in one server's channels" unread "$me" "'$(channels_of "$me" 1)'" null
  run "$as: places I'm in" my_places "$me"
  run "$as: a server's channels" holds "$me" "$(server_of "$me")"
  run "$as: notices, 30" notices "$me" null 30
  run "$as: search, a rare word, everywhere" search "$me" "'w29000'" null null null 20 null null null null
  run "$as: search, a common word, everywhere" search "$me" "'w3'" null null null 20 null null null null
  run "$as: search, two common words, in my channels" search_in "$me" "'w3 w10'" "'$(channels_of "$me" 100)'" null null 20 null null null null
  run "$as: search, a common word with a link of a month, in my channels" search_in "$me" "'w3'" "'$(channels_of "$me" 100)'" null null 20 "'{link}'" null "now() - interval '1 month'" null
  run "$as: search, pictures of anyone, in my channels" search_in "$me" null "'$(channels_of "$me" 100)'" null null 20 "'{image}'" null null null
  run "$as: search, what someone said, everywhere" search "$me" null "$me" null null 20 null null null null
done
run "the largest channel, newest 50" place "$busy" "$largest" null 50
run "the largest channel, 50 from the middle" place "$busy" "$largest" "$middle" 50
run "50 bare rows of that channel, no checks or cards" 'select * from placed where place = $1 order by pos desc limit $2' "$largest" 50
run "a forum by hot, 50" ranked "$busy" 30000003 "'hot'" null null 50 null
run "a thing with the most replies: tree of 20 by 3" replies "$busy" "$talked" 20 3
run "someone's page header" person "$usual" 10000003 null
run "names by their start" find "$usual" "'person12'" 10
run "may I: a message in a channel" 'select can($1, $2, $3)' "$busy" "'add'" "$(q "select thing from placed where place = $largest order by pos desc limit 1")"
run "may I: a post by a private person I may not see" 'select can($1, $2, $3)' "$usual" "'see'" "$(q "select thing from placed where place = 10000007 order by pos desc limit 1")"
run "may I: 1000 messages, asked one by one" 'select count(*) from (select thing from placed where place = $1 order by pos desc limit $2) x where can($3, $4, thing)' "$largest" 1000 "$busy" "'see'"
run "may I: 1000 messages, asked together" 'select count(*) from allowed($3, $4, array(select thing from placed where place = $1 order by pos desc limit $2))' "$largest" 1000 "$busy" "'see'"
run "counts of what 200,000 like" 'select counts_of($1)' "$viral"
