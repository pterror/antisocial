-- What someone has: things that exist, and amounts.
-- $1 me
select h.thing, n.name, 1::numeric as n from holds h left join named n on n.thing = h.thing where h.holder = $1
union all select a.unit, n.name, a.n from amount a left join named n on n.thing = a.unit where a.holder = $1 and a.n <> 0 order by 2, 1
