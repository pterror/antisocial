-- What's pinned in a place, in the order it was arranged in, then newest first.
-- $1 me, $2 place
select p.thing, p.actor, p.at, p.rank, c.* from pinned p, lateral card($1, p.thing, $2) c
where p.place = $2 and (select can($1, 'see', $2, true)) and p.thing in (select x from allowed($1, 'see', array(select q.thing from pinned q where q.place = $2)) x)
order by p.rank nulls last, p.at desc
