-- Things by their words, newest first, whatever kind they are, wherever they are. For some places, search_in.sql.
-- Plan it for its values each time, not once for all: how common the words are decides between reading what has them
-- and reading the newest until enough do. What isn't asked for is left out when it's planned, which is why each condition says so itself.
-- $1 me, $2 words as people type them (see `looking_for`; null: whatever it says), $3 by (null: anyone), $4 kind (null: any),
-- $5 before this thing (null: from the newest), $6 how many, $7 what it has (see `what_it_has` and `has_all`; null: anything), $8 whom it mentions
-- (null: anyone or none), $9 made since, $10 made before
-- $11 the best by this ranking (null: the newest) of $12, the newest there are of them, $13 at most so many pieces around the words (null: 2)
with bounds as materialized (select first_since($9::timestamptz - interval '1 hour') as low, first_since($10::timestamptz + interval '1 hour') as high),
found as materialized (
  select x.thing from (
    (select w.thing from words w where ($2::text is not null or cardinality($7::text[]) > 0) and ($2::text is null or w.tsv @@ looking_for($2))
      and (coalesce(cardinality($7::text[]), 0) = 0 or w.has <> '{}' and w.has && has_any_of($7) and w.has @> has_each_of($7) and has_all(w.has, $7))
      and ($5::bigint is null or w.thing < $5) and ($9::timestamptz is null or w.thing >= (select low from bounds)) and ($10::timestamptz is null or w.thing < (select high from bounds))
      and ($9::timestamptz is null and $10::timestamptz is null or exists (select 1 from thing t where t.id = w.thing
        and ($9::timestamptz is null or t.made_at >= $9) and ($10::timestamptz is null or t.made_at < $10)))
      and ($3::bigint is null or exists (select 1 from thing t left join copied c on c.thing = t.id where t.id = w.thing and case when c.thing is null then t.author else c.author end = $3)) and ($8::bigint is null or exists (select 1 from refers r where r.thing = w.thing and r.how = 'mention' and r.target = $8)) and ($4::int is null or exists (select 1 from is_a i where i.thing = w.thing and i.kind = $4))
      order by w.thing desc limit (case when $11::text is null then $6::int else $12::int end) * 4)
    union all
    -- Without either, from what mentions them, or what that person made, or the newest there is.
    (select r.thing from refers r where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and r.target = $8 and r.how = 'mention'
      and ($5::bigint is null or r.thing < $5) and ($9::timestamptz is null or r.thing >= (select low from bounds)) and ($10::timestamptz is null or r.thing < (select high from bounds))
      and ($9::timestamptz is null and $10::timestamptz is null or exists (select 1 from thing t where t.id = r.thing
        and ($9::timestamptz is null or t.made_at >= $9) and ($10::timestamptz is null or t.made_at < $10)))
      and ($3::bigint is null or exists (select 1 from thing t left join copied c on c.thing = t.id where t.id = r.thing and case when c.thing is null then t.author else c.author end = $3)) and ($4::int is null or exists (select 1 from is_a i where i.thing = r.thing and i.kind = $4))
      order by r.thing desc limit (case when $11::text is null then $6::int else $12::int end) * 4)
    union all
        (select t.id from thing t where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and $8::bigint is null and ($3::bigint is null or t.author = $3 and not exists (select 1 from copied c where c.thing = t.id))
      and ($5::bigint is null or t.id < $5) and ($9::timestamptz is null or t.id >= (select low from bounds) and t.made_at >= $9)
      and ($10::timestamptz is null or t.id < (select high from bounds) and t.made_at < $10)
      and ($4::int is null or exists (select 1 from is_a i where i.thing = t.id and i.kind = $4)) and (select true from placed p where p.thing = t.id and p.shares limit 1)
      order by t.id desc limit (case when $11::text is null then $6::int else $12::int end) * 4)
    union all
    (select c.thing from copied c where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and $8::bigint is null and c.author = $3
      and ($5::bigint is null or c.thing < $5) and ($9::timestamptz is null or c.thing >= (select low from bounds)) and ($10::timestamptz is null or c.thing < (select high from bounds))
      and ($9::timestamptz is null and $10::timestamptz is null or exists (select 1 from thing t where t.id = c.thing
        and ($9::timestamptz is null or t.made_at >= $9) and ($10::timestamptz is null or t.made_at < $10))) and ($4::int is null or exists (select 1 from is_a i where i.thing = c.thing and i.kind = $4)) and (select true from placed p where p.thing = c.thing and p.shares limit 1)
      order by c.thing desc limit (case when $11::text is null then $6::int else $12::int end) * 4)
  ) x order by x.thing desc limit (case when $11::text is null then $6::int else $12::int end) * 4),
-- Only read when too few of those may be seen.
rest as materialized (
  select x.thing from (
    (select w.thing from words w where ($2::text is not null or cardinality($7::text[]) > 0) and ($2::text is null or w.tsv @@ looking_for($2))
      and (coalesce(cardinality($7::text[]), 0) = 0 or w.has <> '{}' and w.has && has_any_of($7) and w.has @> has_each_of($7) and has_all(w.has, $7))
      and w.thing < (select min(thing) from found) and (select count(*) from found) = (case when $11::text is null then $6::int else $12::int end) * 4 and ($9::timestamptz is null or w.thing >= (select low from bounds)) and ($10::timestamptz is null or w.thing < (select high from bounds))
      and ($9::timestamptz is null and $10::timestamptz is null or exists (select 1 from thing t where t.id = w.thing
        and ($9::timestamptz is null or t.made_at >= $9) and ($10::timestamptz is null or t.made_at < $10)))
      and ($3::bigint is null or exists (select 1 from thing t left join copied c on c.thing = t.id where t.id = w.thing and case when c.thing is null then t.author else c.author end = $3)) and ($8::bigint is null or exists (select 1 from refers r where r.thing = w.thing and r.how = 'mention' and r.target = $8)) and ($4::int is null or exists (select 1 from is_a i where i.thing = w.thing and i.kind = $4))
      order by w.thing desc)
    union all
    (select r.thing from refers r where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and r.target = $8 and r.how = 'mention'
      and r.thing < (select min(thing) from found) and (select count(*) from found) = (case when $11::text is null then $6::int else $12::int end) * 4 and ($9::timestamptz is null or r.thing >= (select low from bounds)) and ($10::timestamptz is null or r.thing < (select high from bounds))
      and ($9::timestamptz is null and $10::timestamptz is null or exists (select 1 from thing t where t.id = r.thing
        and ($9::timestamptz is null or t.made_at >= $9) and ($10::timestamptz is null or t.made_at < $10)))
      and ($3::bigint is null or exists (select 1 from thing t left join copied c on c.thing = t.id where t.id = r.thing and case when c.thing is null then t.author else c.author end = $3)) and ($4::int is null or exists (select 1 from is_a i where i.thing = r.thing and i.kind = $4))
      order by r.thing desc)
    union all
        (select t.id from thing t where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and $8::bigint is null and ($3::bigint is null or t.author = $3 and not exists (select 1 from copied c where c.thing = t.id))
      and t.id < (select min(thing) from found) and (select count(*) from found) = (case when $11::text is null then $6::int else $12::int end) * 4 and ($9::timestamptz is null or t.id >= (select low from bounds) and t.made_at >= $9)
      and ($10::timestamptz is null or t.id < (select high from bounds) and t.made_at < $10)
      and ($4::int is null or exists (select 1 from is_a i where i.thing = t.id and i.kind = $4)) and (select true from placed p where p.thing = t.id and p.shares limit 1)
      order by t.id desc)
    union all
    (select c.thing from copied c where $2::text is null and coalesce(cardinality($7::text[]), 0) = 0 and $8::bigint is null and c.author = $3
      and c.thing < (select min(thing) from found) and (select count(*) from found) = (case when $11::text is null then $6::int else $12::int end) * 4 and ($9::timestamptz is null or c.thing >= (select low from bounds)) and ($10::timestamptz is null or c.thing < (select high from bounds))
      and ($9::timestamptz is null and $10::timestamptz is null or exists (select 1 from thing t where t.id = c.thing
        and ($9::timestamptz is null or t.made_at >= $9) and ($10::timestamptz is null or t.made_at < $10))) and ($4::int is null or exists (select 1 from is_a i where i.thing = c.thing and i.kind = $4)) and (select true from placed p where p.thing = c.thing and p.shares limit 1)
      order by c.thing desc)
  ) x order by x.thing desc),
hits as (
  (select a.thing from allowed($1, 'see', array(select thing from found)) a(thing) where ($7::text[] is null or sees_it_has($1, a.thing, $7)) order by a.thing desc limit case when $11::text is null then $6::int else $12::int end)
  union all
  select thing from rest where can($1, 'see', thing) and ($7::text[] is null or sees_it_has($1, thing, $7))
  limit case when $11::text is null then $6::int else $12::int end)
select h.thing, h.score, c.key, c.author, c.author_name, c.made_at, c.dated, c.name,
  case when e.cut then translate(e.excerpt, E'\x02\x03', '') else c.body end as body,
  c.kinds, c.counts, c.mine, c.profile, c.edited_at, e.excerpt, e.cut, a.places, a.quiet, a.until
from (select x.thing, x.score from (select t.thing, case when $11::text is not null then score_by($11, t.thing) end as score from hits t) x order by x.score desc nulls last, x.thing desc limit $6) h, lateral card($1, h.thing, null) c,
  -- Whether it was put quietly wherever they may see it, as a story is, and until when it's anywhere (null: for good).
  lateral (select array_agg(p.place) as places, coalesce(bool_and(p.quiet), false) as quiet, case when not bool_or(p.until is null) then max(p.until) end as until
    from placed p where p.thing = h.thing and p.shares and can($1, 'see', p.place)) a,
  -- Of something long only what it says around the words, which is all of it that a list of what was found shows.
  lateral (select case when $2::text is not null and c.body is not null then excerpt(c.body, looking_for($2), coalesce(nullif($13::int, 0), 2)) end as excerpt, $2::text is not null and length(c.body) > 500 as cut) e
order by h.score desc nulls last, h.thing desc
