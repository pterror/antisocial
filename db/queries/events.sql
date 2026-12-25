-- What's coming up in these places. One that repeats is given by its first time and its rule, until its last is over.
-- $1 me, $2 places, $3 from, $4 how many
select e.thing, e.starts, e.ends, e.place_name, e.canceled, p.place, c.*, case when can($1, 'see', e.place_in) then e.place_in end as place_in, e.zone, e.repeats, e.last from event e join placed p on p.thing = e.thing and p.place = any ($2), lateral card($1, e.thing, p.place) c
where p.place in (select x from allowed($1, 'see', $2, true) x) and case when e.repeats is null then coalesce(e.ends, e.starts) else coalesce(e.last, 'infinity') end >= $3 and e.thing in (select x from allowed($1, 'see', array(select q.thing from placed q join event v using (thing) where q.place = any ($2))) x) order by e.starts limit $4
