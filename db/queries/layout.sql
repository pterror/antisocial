-- How a place is laid out for someone: the place's parts, with their own changes over them and their own parts beside them.
-- Then their changes to parts that the place has no rows for, since whoever draws it knows them by their `key`: `id` is null.
-- `inside` and `after` are the keys of the part it's in for them, and of the one before it there; '' for the outermost, and for the first.
-- $1 me, $2 place
with m as materialized (select * from part_mine where person = $1 and place = $2 and ($2 = 1 or can($1, 'see', $2))),
p as materialized (select x.*, key_of(x) as key_ from part x where x.place = $2 and (x.person is null or x.person = $1) and ($2 = 1 or can($1, 'see', $2)))
select p.id, p.key_ as key, p.module,
  case when m.inside = '' then null else coalesce((select w.id from p w where w.layout = p.layout and w.key_ = m.inside order by w.person nulls last limit 1), p.within) end as within,
  m.inside, m.after, coalesce(m.rank, p.rank) as rank,
  -- A change to null takes an option away.
  (p.options || coalesce(m.options, '{}')) - array(select o.key from jsonb_each(m.options) o where o.value = 'null') as options,
  p.layout, p.person is not null as mine, m.key is not null as changed, false as hidden
from p left join m on m.layout = p.layout and m.key = p.key_ where not coalesce(m.hidden, false)
union all
select null, m.key, null, null, m.inside, m.after, m.rank, m.options, m.layout, false, true, coalesce(m.hidden, false)
from m where not exists (select 1 from p where p.layout = m.layout and p.key_ = m.key)
order by layout, within nulls first, rank, key
