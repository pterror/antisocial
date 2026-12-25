-- The emoji of these places, for writing with them.
-- $1 me, $2 places
select e.thing as emoji, e.place, e.name, t.author as actor, n.name as actor_name, t.made_at
from emoji e join thing t on t.id = e.thing left join named n on n.thing = t.author
where e.place in (select x from allowed($1, 'see', $2, true) x) order by e.place, e.name
