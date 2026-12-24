-- What's waiting to be let into a place.
-- $1 me, $2 place
select p.thing, p.actor, c.* from placed p, lateral card($1, p.thing, $2) c
where p.place = $2 and not p.plain and p.held and (select can($1, 'arrange', $2)) order by p.pos
