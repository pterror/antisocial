-- How much is new to someone in each of these places, how much of it mentions them (or a group they're in),
-- and where the first of it is. A place they've never read is new since they joined what they came by, or wholly.
-- `last` is where the newest is, as far as this counted: whatever comes after is new to the count too.
-- $1 me, $2 places, $3 stop counting at (null: count all; a caller showing "99+" needs no more)
select w.place, u.n, u.mentions, u.first,
  (select case when p.plain and p.shares and not exists (select 1 from may m where m.thing = p.thing) then p.pos
      else (select c.pos from shown($1, w.place) c order by c.pos desc limit 1) end
    from placed p where p.place = w.place order by p.pos desc limit 1) as last
from allowed($1, 'see', $2, true) w(place)
  left join seen s on s.person = $1 and s.place = w.place
  left join lateral (select (extract(epoch from m.since) * 1000000)::bigint as since from member m
    where m.person = $1 and s.upto is null and m.of in (select w.place union all select p.place from placed p where p.thing = w.place and p.shares)
    order by m.since limit 1) j on true
  cross join lateral (
    select count(*) as n, count(*) filter (where x.mention) as mentions, min(x.pos) as first from (
      select c.pos, exists (select 1 from refers r where r.thing = c.thing and r.how = 'mention'
          and (r.target = $1 or exists (select 1 from member g where g.of = r.target and g.person = $1 and (g.until is null or g.until > now())))) as mention
      from shown($1, w.place) c
      where c.pos > coalesce(s.upto, j.since, 0) and c.actor is distinct from $1 and not c.quiet
        and not exists (select 1 from mute m where m.person = $1 and m.who = c.actor and (m.until is null or m.until > now()))
      order by c.pos limit $3) x) u
