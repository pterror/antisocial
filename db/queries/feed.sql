-- What's new in everything someone follows, newest first. Reposts are here because a repost is a placement.
-- $1 me, $2 $3 before this position and thing (null: from the newest), $4 how many, $5 what it has (see `has_all`; null: anything)
--
-- The newest n things are in the n places whose newest thing is newest, so only those are read into.
with source as (select place from follow where person = $1 and place not in (select m.who from mute m where m.person = $1 and (m.until is null or m.until > now())) union select $1),
muted as materialized (select array(select m.who from mute m where m.person = $1 and (m.until is null or m.until > now())) as who),
-- The newest there is, unless it's one of the few that the asker perhaps doesn't get: then the newest that they do.
newest as materialized (
  select s.place, n.pos from source s, lateral (
   (
    select case when p.plain and p.shares and p.actor <> all ((select who from muted)::bigint[]) and not exists (select 1 from may m where m.thing = p.thing)
        and ((select refusers($1)) is null or not exists (select 1 from thing t where t.id = p.thing and (t.author = any ((select refusers($1))::bigint[]) or wrote(t.id) = any ((select refusers($1))::bigint[]))))
      then p.pos else (
        select x.pos from shown($1, s.place) x where (x.pos, x.thing) < (coalesce($2, 9223372036854775807), coalesce($3, 9223372036854775807))
          and (x.actor <> all ((select who from muted)::bigint[])) is not false
        order by x.pos desc, x.thing desc limit 1) end as pos
    from placed p where p.place = s.place and (p.pos, p.thing) < (coalesce($2, 9223372036854775807), coalesce($3, 9223372036854775807))
      and nullif($5::text[], '{}') is null
    order by p.pos desc, p.thing desc limit 1)
   union all
    select h.pos from those_with($1, s.place, $5, $2, $3, 1, (select who from muted)) h where nullif($5::text[], '{}') is not null) n
  where n.pos is not null order by n.pos desc),
-- Twice as many as are wanted are checked together, and more only if too few of them may be seen.
best as materialized (
  (select place from allowed($1, 'see', array(select place from newest limit $4 * 2), true) place join newest using (place) order by pos desc limit $4)
  union all
  select place from (select place from newest offset $4 * 2) more where can($1, 'see', place, true)
  limit $4),
page as materialized (
  select b.place, i.* from best b, lateral (
    (select * from shown($1, b.place) x where nullif($5::text[], '{}') is null and (x.pos, x.thing) < (coalesce($2, 9223372036854775807), coalesce($3, 9223372036854775807))
      and not exists (select 1 from mute m where m.person = $1 and m.who = x.actor and (m.until is null or m.until > now()))
    order by x.pos desc, x.thing desc limit $4)
    union all
    select h.* from those_with($1, b.place, $5, $2, $3, $4::int, (select who from muted)) h where nullif($5::text[], '{}') is not null) i
  order by i.pos desc, i.thing desc limit $4)
select p.place, p.thing, p.pos, p.actor, p.shares, (p.shares or can($1, 'see', p.thing)) as open, c.*
from page p left join lateral card($1, p.thing, p.place) c on p.shares or can($1, 'see', p.thing)
order by p.pos desc, p.thing desc
