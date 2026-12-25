-- What has been done in a place, for those who keep order there.
-- What it was done to is left out when it's something the asker may not see, unless it's a person.
-- $1 me, $2 place, $3 before this deed (null: from the newest), $4 how many
select d.id, d.who, w.name as who_name, d.did, o.thing, t.name as thing_name, d.why, d.at
from deed d left join named w on w.thing = d.who
  left join lateral (select d.thing where can($1, 'see', d.thing) or exists (select 1 from may m where m.thing = d.thing and m.stand = 'self' and m.who = d.thing and m.act = 'manage')) o on true
  left join named t on t.thing = o.thing
where d.place = $2 and d.id < coalesce($3, 9223372036854775807) and (select can($1, 'moderate', $2)) order by d.id desc limit $4
