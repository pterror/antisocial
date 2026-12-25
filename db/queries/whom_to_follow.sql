-- People one may want to follow: first those whom most of those one follows do, then those followed most often lately.
-- Not those followed already, muted or refused, nor any that don't let everyone see them.
-- $1 me, $2 how many, $3 how many follows to look at for each
with mine as materialized (select f.place from follow f where f.person = $1 limit $3),
theirs as (select f.place, count(*) as known from (select m.place from mine m limit 1000) m, lateral (select f.place from follow f where f.person = m.place limit greatest($3 / (select count(*) + 1 from mine), 10)) f group by 1),
lately as (select f.place, count(*) as n from (select f.place from follow f order by f.since desc limit $3) f group by 1),
maybe as materialized (
  select place, coalesce(t.known, 0) as known, coalesce(l.n, 0) as n from theirs t full join lately l using (place)
  where place is distinct from $1 and not exists (select 1 from follow f where f.person = $1 and f.place = coalesce(t.place, l.place))
    and not exists (select 1 from mute m where m.person = $1 and m.who = coalesce(t.place, l.place) and (m.until is null or m.until > now()))
    and not exists (select 1 from refuses r where r.person = $1 and r.who = coalesce(t.place, l.place) and (r.until is null or r.until > now()))
    and is_person(place)),
best as materialized (select s.* from maybe s where s.place in (select a from allowed($1, 'see', array(select place from maybe)) a) order by s.known desc, s.n desc, s.place limit $2)
select b.place as thing, b.known, h.name as handle,
  -- A few of those one follows who follow them.
  array(select f.person from follow f where f.place = b.place and f.person in (select place from mine) limit 3) as followed_by, c.*
from best b left join handle h on h.thing = b.place and h.within = 1 and h.current, lateral card($1, b.place, null) c
order by b.known desc, b.n desc, b.place
