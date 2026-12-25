-- As search.sql, in these places and at any depth in what's in them: a channel, all of a server's, someone's page, a saved list. Plan it for its values too.
-- What isn't asked for is left out when it's planned, which is why each condition says so itself.
-- $1 me, $2 words (null: whatever it says), $3 places and all those in them (`within`), $4 by (null: anyone), $5 before this thing (null: from the newest), $6 how many,
-- $7 what it has (see `what_it_has` and `has_all`; null: anything), $8 whom it mentions (null: anyone or none), $9 put there since, $10 put there before
-- $11 the best by this ranking (null: the newest) of $12, the newest there are of them, $13 at most so many pieces around the words (null: 2)
with mine as materialized (select array(select x from allowed($1, 'see', $3, true) x) as places),
found as materialized (
  select x.thing from (
    -- What's shared in these places, and then what they only point at, which `words` doesn't know.
    (select w.thing from words w where ($2::text is not null or cardinality($7::text[]) > 0) and ($2::text is null or w.tsv @@ looking_for($2))
      and (coalesce(cardinality($7::text[]), 0) = 0 or w.has <> '{}' and w.has && has_any_of($7) and w.has @> has_each_of($7) and has_all(w.has, $7))
      and w.places && $3::bigint[] and ($5::bigint is null or w.thing < $5)
      and ($4::bigint is null or exists (select 1 from thing t left join copied c on c.thing = t.id where t.id = w.thing and case when c.thing is null then t.author else c.author end = $4)) and ($8::bigint is null or exists (select 1 from refers r where r.thing = w.thing and r.how = 'mention' and r.target = $8))
    --   Having it elsewhere as well doesn't tell anyone that it's waiting to be let in here, or was here once. Not `exists`, which
    --   Postgres may turn round, and read everything in the places.
      and coalesce((select true from placed p where p.thing = w.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1),
        (select true from found_in($1, w.thing, (select places from mine)::bigint[], $9, $10) where $2::text is not null or not exists (select 1 from media m where m.thing = w.thing)))
      order by w.thing desc limit (case when $11::text is null then $6::int else $12::int end) * 4)
    union all
    (select w.thing from words w where ($2::text is not null or cardinality($7::text[]) > 0) and ($2::text is null or w.tsv @@ looking_for($2))
      and (coalesce(cardinality($7::text[]), 0) = 0 or w.has <> '{}' and w.has && has_any_of($7) and w.has @> has_each_of($7) and has_all(w.has, $7))
      and not w.places && $3::bigint[] and w.thing in (select p.thing from placed p where p.place = any ($3) and not p.shares) and ($5::bigint is null or w.thing < $5)
      and ($4::bigint is null or exists (select 1 from thing t left join copied c on c.thing = t.id where t.id = w.thing and case when c.thing is null then t.author else c.author end = $4)) and ($8::bigint is null or exists (select 1 from refers r where r.thing = w.thing and r.how = 'mention' and r.target = $8))
      and coalesce((select true from placed p where p.thing = w.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1),
        (select true from found_in($1, w.thing, (select places from mine)::bigint[], $9, $10) where $2::text is not null or not exists (select 1 from media m where m.thing = w.thing)))
      order by w.thing desc limit (case when $11::text is null then $6::int else $12::int end) * 4)
    union all
    -- Without either, from what mentions them, or what that person made, or the newest in each place.
    (select r.thing from refers r where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and r.target = $8 and r.how = 'mention' and ($5::bigint is null or r.thing < $5)
      and ($4::bigint is null or exists (select 1 from thing t left join copied c on c.thing = t.id where t.id = r.thing and case when c.thing is null then t.author else c.author end = $4))
      and coalesce((select true from placed p where p.thing = r.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1),
        (select true from found_in($1, r.thing, (select places from mine)::bigint[], $9, $10) where $2::text is not null or not exists (select 1 from media m where m.thing = r.thing)))
      order by r.thing desc limit (case when $11::text is null then $6::int else $12::int end) * 4)
    union all
    (select t.id from thing t where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and $8::bigint is null and t.author = $4 and not exists (select 1 from copied c where c.thing = t.id) and ($5::bigint is null or t.id < $5)
      and coalesce((select true from placed p where p.thing = t.id and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1),
        (select true from found_in($1, t.id, (select places from mine)::bigint[], $9, $10) where $2::text is not null or not exists (select 1 from media m where m.thing = t.id)))
      order by t.id desc limit (case when $11::text is null then $6::int else $12::int end) * 4)
    union all
    (select c.thing from copied c where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and $8::bigint is null and c.author = $4 and ($5::bigint is null or c.thing < $5)
      and coalesce((select true from placed p where p.thing = c.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1),
        (select true from found_in($1, c.thing, (select places from mine)::bigint[], $9, $10) where $2::text is not null or not exists (select 1 from media m where m.thing = c.thing)))
      order by c.thing desc limit (case when $11::text is null then $6::int else $12::int end) * 4)
    union all
    (select n.thing from unnest((select places from mine)::bigint[]) q(place), lateral (
      select n.thing from placed n where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and $8::bigint is null and $4::bigint is null and n.place = q.place and ($5::bigint is null or n.thing < $5)
        and (n.plain or ((not n.held or n.actor = $1) and (n.until is null or n.until > now()))) and ($9::timestamptz is null or n.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or n.pos < extract(epoch from $10) * 1000000)
        order by n.pos desc limit (case when $11::text is null then $6::int else $12::int end) * 4) n
      group by n.thing order by n.thing desc limit (case when $11::text is null then $6::int else $12::int end) * 4)
  ) x group by x.thing order by x.thing desc limit (case when $11::text is null then $6::int else $12::int end) * 4),
-- Only read when too few of those may be seen.
rest as materialized (
  select x.thing from (
    (select w.thing from words w where ($2::text is not null or cardinality($7::text[]) > 0) and ($2::text is null or w.tsv @@ looking_for($2))
      and (coalesce(cardinality($7::text[]), 0) = 0 or w.has <> '{}' and w.has && has_any_of($7) and w.has @> has_each_of($7) and has_all(w.has, $7))
      and w.places && $3::bigint[] and w.thing < (select min(thing) from found) and (select count(*) from found) = (case when $11::text is null then $6::int else $12::int end) * 4
      and ($4::bigint is null or exists (select 1 from thing t left join copied c on c.thing = t.id where t.id = w.thing and case when c.thing is null then t.author else c.author end = $4)) and ($8::bigint is null or exists (select 1 from refers r where r.thing = w.thing and r.how = 'mention' and r.target = $8))
      and coalesce((select true from placed p where p.thing = w.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1),
        (select true from found_in($1, w.thing, (select places from mine)::bigint[], $9, $10) where $2::text is not null or not exists (select 1 from media m where m.thing = w.thing)))
      order by w.thing desc)
    union all
    (select w.thing from words w where ($2::text is not null or cardinality($7::text[]) > 0) and ($2::text is null or w.tsv @@ looking_for($2))
      and (coalesce(cardinality($7::text[]), 0) = 0 or w.has <> '{}' and w.has && has_any_of($7) and w.has @> has_each_of($7) and has_all(w.has, $7))
      and not w.places && $3::bigint[] and w.thing in (select p.thing from placed p where p.place = any ($3) and not p.shares) and w.thing < (select min(thing) from found) and (select count(*) from found) = (case when $11::text is null then $6::int else $12::int end) * 4
      and ($4::bigint is null or exists (select 1 from thing t left join copied c on c.thing = t.id where t.id = w.thing and case when c.thing is null then t.author else c.author end = $4)) and ($8::bigint is null or exists (select 1 from refers r where r.thing = w.thing and r.how = 'mention' and r.target = $8))
      and coalesce((select true from placed p where p.thing = w.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1),
        (select true from found_in($1, w.thing, (select places from mine)::bigint[], $9, $10) where $2::text is not null or not exists (select 1 from media m where m.thing = w.thing)))
      order by w.thing desc)
    union all
    (select r.thing from refers r where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and r.target = $8 and r.how = 'mention' and r.thing < (select min(thing) from found) and (select count(*) from found) = (case when $11::text is null then $6::int else $12::int end) * 4
      and ($4::bigint is null or exists (select 1 from thing t left join copied c on c.thing = t.id where t.id = r.thing and case when c.thing is null then t.author else c.author end = $4))
      and coalesce((select true from placed p where p.thing = r.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1),
        (select true from found_in($1, r.thing, (select places from mine)::bigint[], $9, $10) where $2::text is not null or not exists (select 1 from media m where m.thing = r.thing)))
      order by r.thing desc)
    union all
    (select t.id from thing t where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and $8::bigint is null and t.author = $4 and not exists (select 1 from copied c where c.thing = t.id) and t.id < (select min(thing) from found) and (select count(*) from found) = (case when $11::text is null then $6::int else $12::int end) * 4
      and coalesce((select true from placed p where p.thing = t.id and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1),
        (select true from found_in($1, t.id, (select places from mine)::bigint[], $9, $10) where $2::text is not null or not exists (select 1 from media m where m.thing = t.id)))
      order by t.id desc)
    union all
    (select c.thing from copied c where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and $8::bigint is null and c.author = $4 and c.thing < (select min(thing) from found) and (select count(*) from found) = (case when $11::text is null then $6::int else $12::int end) * 4
      and coalesce((select true from placed p where p.thing = c.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000) limit 1),
        (select true from found_in($1, c.thing, (select places from mine)::bigint[], $9, $10) where $2::text is not null or not exists (select 1 from media m where m.thing = c.thing)))
      order by c.thing desc)
    union all
    (select n.thing from placed n where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and $8::bigint is null and $4::bigint is null and n.place = any ((select places from mine)::bigint[]) and n.thing < (select min(thing) from found) and (select count(*) from found) = (case when $11::text is null then $6::int else $12::int end) * 4
      and (n.plain or ((not n.held or n.actor = $1) and (n.until is null or n.until > now()))) and ($9::timestamptz is null or n.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or n.pos < extract(epoch from $10) * 1000000)
      group by n.thing order by n.thing desc)
  ) x group by x.thing order by x.thing desc),
hits as (
  (select a.thing from allowed($1, 'see', array(select thing from found)) a(thing) where ($7::text[] is null or sees_it_has($1, a.thing, $7)) order by a.thing desc limit case when $11::text is null then $6::int else $12::int end)
  union all
  select thing from rest where can($1, 'see', thing) and ($7::text[] is null or sees_it_has($1, thing, $7))
  limit case when $11::text is null then $6::int else $12::int end)
select h.thing, h.score, w.place, w.pos, c.key, c.author, c.author_name, c.made_at, c.dated, c.name,
  case when e.cut then translate(e.excerpt, E'\x02\x03', '') else c.body end as body,
  c.kinds, c.counts, c.mine, c.profile, c.edited_at, e.excerpt, e.cut, a.quiet, a.until
from (select x.thing, x.score from (select t.thing, case when $11::text is not null then score_by($11, t.thing) end as score from hits t) x order by x.score desc nulls last, x.thing desc limit $6) h, lateral card($1, h.thing, null) c,
  lateral (select x.place, x.pos from ((select p.place, p.pos, 1 as far from placed p where p.thing = h.thing and p.place = any ((select places from mine)::bigint[])
    and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and ($9::timestamptz is null or p.pos >= extract(epoch from $9) * 1000000) and ($10::timestamptz is null or p.pos < extract(epoch from $10) * 1000000)
    order by p.shares desc, p.pos limit 1)
    union all select f.place, f.pos, 2 from found_in($1, h.thing, (select places from mine)::bigint[], $9, $10) f order by far limit 1) x) w,
  -- Whether it was put quietly where it was found, or in what's in there, and until when it's there (null: for good).
  lateral (select coalesce(bool_and(p.quiet), false) as quiet, case when not bool_or(p.until is null) then max(p.until) end as until
    from placed p where p.thing = h.thing and (p.place = w.place or p.shares and not exists (select 1 from placed o where o.thing = h.thing and o.place = w.place))) a,
  -- Of something long only what it says around the words, which is all of it that a list of what was found shows.
  lateral (select case when $2::text is not null and c.body is not null then excerpt(c.body, looking_for($2), coalesce(nullif($13::int, 0), 2)) end as excerpt, $2::text is not null and length(c.body) > 500 as cut) e
order by h.score desc nulls last, h.thing desc
