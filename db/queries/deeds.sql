-- What has been done in a place, for those who keep order there.
-- $1 me, $2 place, $3 before this deed (null: from the newest), $4 how many
select d.id, d.who, w.name as who_name, d.did, d.thing, t.name as thing_name, d.why, d.at
from deed d left join named w on w.thing = d.who left join named t on t.thing = d.thing
where d.place = $2 and d.id < coalesce($3, 9223372036854775807) and (select can($1, 'moderate', $2)) order by d.id desc limit $4
