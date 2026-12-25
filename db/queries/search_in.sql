-- As search.sql, in these places: a channel, all of a server's, someone's page, a saved list. Plan it for its values too.
-- What isn't asked for is left out when it's planned, which is why each condition says so itself.
-- $1 me, $2 words (null: whatever it says), $3 places, $4 by (null: anyone), $5 before this thing (null: from the newest), $6 how many,
-- $7 what it has (see `what_it_has`; null: anything), $8 whom it mentions (null: anyone or none), $9 put there since, $10 put there before
with mine as materialized (select array(select x from allowed($1, 'see', $3, true) x) as places),
found as materialized (
  select x.thing from (
    -- What's shared in these places, and then what they only point at, which `words` doesn't know.
    (select w.thing from words w where ($2::text is not null or cardinality($7::text[]) > 0) and ($2::text is null or w.tsv @@ websearch_to_tsquery('simple', $2))
      and (coalesce(cardinality($7::text[]), 0) = 0 or w.has <> '{}' and w.has @> $7)
      and w.places && $3::bigint[] and ($5::bigint is null or w.thing < $5)
      and ($4::bigint is null or exists (select 1 from thing t where t.id = w.thing and t.author = $4)) and ($8::bigint is null or exists (select 1 from refers r where r.thing = w.thing and r.how = 'mention' and r.target = $8))
    --   Having it elsewhere as well doesn't tell anyone that it's waiting to be let in here, or was here once. Not `exists`, which
    --   Postgres may turn round, and read everything in the places.
      and (select true from placed p where p.thing = w.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1)
      order by w.thing desc limit $6 * 4)
    union all
    (select w.thing from words w where ($2::text is not null or cardinality($7::text[]) > 0) and ($2::text is null or w.tsv @@ websearch_to_tsquery('simple', $2))
      and (coalesce(cardinality($7::text[]), 0) = 0 or w.has <> '{}' and w.has @> $7)
      and not w.places && $3::bigint[] and w.thing in (select p.thing from placed p where p.place = any ($3) and not p.shares) and ($5::bigint is null or w.thing < $5)
      and ($4::bigint is null or exists (select 1 from thing t where t.id = w.thing and t.author = $4)) and ($8::bigint is null or exists (select 1 from refers r where r.thing = w.thing and r.how = 'mention' and r.target = $8))
      and (select true from placed p where p.thing = w.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1)
      order by w.thing desc limit $6 * 4)
    union all
    -- Without either, from what mentions them, or what that person made, or the newest in each place.
    (select r.thing from refers r where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and r.target = $8 and r.how = 'mention' and ($5::bigint is null or r.thing < $5)
      and ($4::bigint is null or exists (select 1 from thing t where t.id = r.thing and t.author = $4))
      and (select true from placed p where p.thing = r.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1)
      order by r.thing desc limit $6 * 4)
    union all
    (select t.id from thing t where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and $8::bigint is null and t.author = $4 and ($5::bigint is null or t.id < $5)
      and (select true from placed p where p.thing = t.id and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1)
      order by t.id desc limit $6 * 4)
    union all
    (select n.thing from unnest((select places from mine)::bigint[]) q(place), lateral (
      select n.thing from placed n where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and $8::bigint is null and $4::bigint is null and n.place = q.place and ($5::bigint is null or n.thing < $5)
        and (n.plain or ((not n.held or n.actor = $1) and (n.until is null or n.until > now()))) and ($9::timestamptz is null or n.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or n.pos < extract(epoch from $10) * 1000000)
        order by n.pos desc limit $6 * 4) n
      group by n.thing order by n.thing desc limit $6 * 4)
  ) x group by x.thing order by x.thing desc limit $6 * 4),
-- Only read when too few of those may be seen.
rest as materialized (
  select x.thing from (
    (select w.thing from words w where ($2::text is not null or cardinality($7::text[]) > 0) and ($2::text is null or w.tsv @@ websearch_to_tsquery('simple', $2))
      and (coalesce(cardinality($7::text[]), 0) = 0 or w.has <> '{}' and w.has @> $7)
      and w.places && $3::bigint[] and w.thing < (select min(thing) from found) and (select count(*) from found) = $6 * 4
      and ($4::bigint is null or exists (select 1 from thing t where t.id = w.thing and t.author = $4)) and ($8::bigint is null or exists (select 1 from refers r where r.thing = w.thing and r.how = 'mention' and r.target = $8))
      and (select true from placed p where p.thing = w.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1)
      order by w.thing desc)
    union all
    (select w.thing from words w where ($2::text is not null or cardinality($7::text[]) > 0) and ($2::text is null or w.tsv @@ websearch_to_tsquery('simple', $2))
      and (coalesce(cardinality($7::text[]), 0) = 0 or w.has <> '{}' and w.has @> $7)
      and not w.places && $3::bigint[] and w.thing in (select p.thing from placed p where p.place = any ($3) and not p.shares) and w.thing < (select min(thing) from found) and (select count(*) from found) = $6 * 4
      and ($4::bigint is null or exists (select 1 from thing t where t.id = w.thing and t.author = $4)) and ($8::bigint is null or exists (select 1 from refers r where r.thing = w.thing and r.how = 'mention' and r.target = $8))
      and (select true from placed p where p.thing = w.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1)
      order by w.thing desc)
    union all
    (select r.thing from refers r where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and r.target = $8 and r.how = 'mention' and r.thing < (select min(thing) from found) and (select count(*) from found) = $6 * 4
      and ($4::bigint is null or exists (select 1 from thing t where t.id = r.thing and t.author = $4))
      and (select true from placed p where p.thing = r.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1)
      order by r.thing desc)
    union all
    (select t.id from thing t where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and $8::bigint is null and t.author = $4 and t.id < (select min(thing) from found) and (select count(*) from found) = $6 * 4
      and (select true from placed p where p.thing = t.id and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1)
      order by t.id desc)
    union all
    (select n.thing from placed n where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and $8::bigint is null and $4::bigint is null and n.place = any ((select places from mine)::bigint[]) and n.thing < (select min(thing) from found) and (select count(*) from found) = $6 * 4
      and (n.plain or ((not n.held or n.actor = $1) and (n.until is null or n.until > now()))) and ($9::timestamptz is null or n.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or n.pos < extract(epoch from $10) * 1000000)
      group by n.thing order by n.thing desc)
  ) x group by x.thing order by x.thing desc),
hits as (
  (select a.thing from allowed($1, 'see', array(select thing from found)) a(thing) where ($7::text[] is null or sees_it_has($1, a.thing, $7)) order by a.thing desc limit $6)
  union all
  select thing from rest where can($1, 'see', thing) and ($7::text[] is null or sees_it_has($1, thing, $7))
  limit $6)
select h.thing, w.place, w.pos, c.* from hits h, lateral card($1, h.thing, null) c,
  lateral (select p.place, p.pos from placed p where p.thing = h.thing and p.place = any ((select places from mine)::bigint[])
    and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000)
    order by p.shares desc, p.pos limit 1) w
order by h.thing desc
