-- What has been done in a place, its channels and their threads, for those who keep order there, and where (`place`).
-- What it was done to and with is left out when it's something the asker may not see, unless it's a person. Of what's gone,
-- `thing` is null, `thing_name` what it was called, and `whose` whoever made it.
-- $1 me, $2 place, $3 before this deed (null: from the newest), $4 how many
with d as materialized (
  select x.* from allowed($1, 'see', array(select allowed($1, 'moderate', array(select with_channels($2))))) a(place), lateral (
    select e.* from deed e where e.place = a.place and e.id < coalesce($3, 9223372036854775807) order by e.id desc limit $4) x
  where (select can($1, 'moderate', $2)) order by x.id desc limit $4)
select d.id, d.who, w.name as who_name, d.did, o.thing, coalesce(t.name, d.called) as thing_name, d.why, d.at, d.place, u.other, v.name as other_name,
  case when d.did = 'removed' then coalesce((select x.author from thing x where x.id = d.thing), (select g.author from gone g where g.thing = d.thing)) end as whose
from d left join named w on w.thing = d.who
  left join lateral (select d.thing where can($1, 'see', d.thing) or exists (select 1 from may m where m.thing = d.thing and m.stand = 'self' and m.who = d.thing and m.act = 'manage')) o on true
  left join lateral (select d.other where can($1, 'see', d.other) or exists (select 1 from may m where m.thing = d.other and m.stand = 'self' and m.who = d.other and m.act = 'manage')) u on true
  left join named t on t.thing = o.thing left join named v on v.thing = u.other
order by d.id desc
