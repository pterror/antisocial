-- Who is in these places at this moment, as far as each lets the asker know. Once each, however many screens they have.
-- $1 me, $2 places
select h.place, h.person, min(h.since) as since, (array_agg(c.doing order by c.doing <> 'here', c.since desc))[1] as doing, n.name
from here h join connection c on c.id = h.connection left join named n on n.thing = h.person
where h.place = any ($2) and can($1, 'notice', h.person) and can($1, 'see', h.place, true)
group by h.place, h.person, n.name order by h.place, since
