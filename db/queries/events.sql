-- What's coming up in these places.
-- $1 me, $2 places, $3 from, $4 how many
select e.thing, e.starts, e.ends, e.place_name, e.canceled, p.place, c.* from event e join placed p on p.thing = e.thing and p.place = any ($2), lateral card($1, e.thing, p.place) c
where coalesce(e.ends, e.starts) >= $3 and e.thing in (select x from allowed($1, 'see', array(select q.thing from placed q join event v using (thing) where q.place = any ($2))) x) order by e.starts limit $4
