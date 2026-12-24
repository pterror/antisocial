-- How a place is laid out for someone: the place's parts, with their own changes over them.
-- $1 me, $2 place
select p.id, p.module, coalesce(m.within, p.within) as within, coalesce(m.rank, p.rank) as rank, p.options || coalesce(m.options, '{}') as options
from part p left join part_mine m on m.part = p.id and m.person = $1
where p.place = $2 and not coalesce(m.hidden, false) and can($1, 'see', $2) order by within nulls first, rank
