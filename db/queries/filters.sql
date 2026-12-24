-- What a place filters, for those who say its rules.
-- $1 me, $2 place
select f.id, f.how, f.what, f.does, f.why, f.spares, f.actor from filter f where f.place = $2 and (select can($1, 'rule', $2)) order by f.id
