-- Where someone is: the communities, groups and conversations they're a member of, and who's in the unnamed ones.
-- $1 me
select m.of as place, n.name, i.kinds, m.since, (select c.style from channel c where c.thing = m.of) as style,
  array(select jsonb_build_object('use', x.use, 'picture', x.picture) from pictured x where x.thing = m.of) as pictures,
  case when n.name is null then array(select jsonb_build_object('person', o.person, 'name', x.name) from member o left join named x on x.thing = o.person
    where o.of = m.of and o.person <> $1 order by o.since, o.person limit 10) end as people
from member m left join named n on n.thing = m.of
  cross join lateral (select array_agg(k.name) as kinds from is_a a join kind k on k.id = a.kind where a.thing = m.of and k.holds) i
where m.person = $1 and (m.until is null or m.until > now()) and i.kinds is not null and not exists (select 1 from role r where r.thing = m.of)
order by n.name, m.of
