-- What concerns someone, newest first: what was told to them, mentions of groups they're in, and anything new in places they asked to hear everything from.
-- `place` is where it was said, `page` whether that is somebody's page, and `within` what it is in.
-- $1 me, $2 before (null: now), $3 how many
with mine as materialized (
  select n.id, n.at, n.why, n.actor, n.about, n.item from notice n where n.person = $1 and n.at < coalesce($2, 'infinity'::timestamptz) order by n.id desc),
-- Twice as many as are wanted are checked together, and one at a time after those.
told as materialized (
  (select n.at, n.why, n.actor, n.about, n.item from (select * from mine limit $3 * 2) n
    where coalesce(n.item, n.about) in (select x from allowed($1, 'see', array(select coalesce(item, about) from mine limit $3 * 2)) x) order by n.id desc limit $3)
  union all
  select n.at, n.why, n.actor, n.about, n.item from (select * from mine offset $3 * 2) n where can($1, 'see', coalesce(n.item, n.about))
  limit $3),
called as (
  select t.made_at, 'mention'::text, t.author, m.of, r.thing from member m
    cross join lateral (select r.thing from refers r where r.target = m.of and r.how = 'mention' order by r.thing desc limit $3) r
    join thing t on t.id = r.thing
  where m.person = $1 and t.made_at < coalesce($2, 'infinity'::timestamptz) and t.author is distinct from $1 and can($1, 'see', r.thing)
    and wants($1, 'call', t.author, m.of, r.thing)
  order by t.made_at desc limit $3),
heard as materialized (select * from heard_places($1)),
near as (
  select to_timestamp(p.pos / 1000000.0), 'in'::text, p.actor, h.place, p.thing from heard h
    cross join lateral (select * from shown($1, h.place) c where c.pos < coalesce((extract(epoch from $2::timestamptz) * 1000000)::bigint, 9223372036854775807)
      and c.actor is distinct from $1 and not c.quiet
        and not exists (select 1 from told where told.item = c.thing) and not exists (select 1 from called where called.thing = c.thing)
        and (not h.followed or exists (select 1 from follow f where f.person = $1 and f.place = c.actor))
        and not exists (select 1 from mute m where m.person = $1 and m.who = c.actor and (m.until is null or m.until > now())) order by c.pos desc limit $3) p
  where h.place in (select x from allowed($1, 'see', array(select place from heard), true) x) order by p.pos desc limit $3),
page(at, why, actor, about, item) as materialized (select * from told union all select * from called union all select * from near order by 1 desc limit $3),
-- Where those are, and what that's in, asked about all at once.
at(place) as materialized (select distinct p.place from page g join placed p on p.thing = coalesce(g.item, g.about) and p.shares),
open(place) as materialized (select x from allowed($1, 'see', array(select place from at union select p.place from at join placed p on p.thing = at.place and p.shares)) x)
select x.at, x.why, x.actor, case when x.item is null or x.why = 'mention' or x.about in (select y from allowed($1, 'see', array(select about from page)) y) then x.about end as about,
  x.item, a.name as by_name, i.name, s.body, w.place, (select o.name from named o where o.thing = w.place) as place_name, is_person(w.place) as page, v.place as within, (select o.name from named o where o.thing = v.place) as within_name
from page x
  -- Where it happened, and what that's in: a channel and its community.
  left join lateral (select p.place from placed p where p.thing = coalesce(x.item, x.about) and p.shares and p.place in (select o.place from open o) order by p.pos limit 1) w on true
  left join lateral (select p.place from placed p where p.thing = w.place and p.shares and p.place in (select o.place from open o) order by p.pos limit 1) v on true
  left join named a on a.thing = x.actor
  left join named i on i.thing = coalesce(x.item, x.about)
  left join said s on s.thing = coalesce(x.item, x.about)
order by x.at desc
