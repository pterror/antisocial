-- Someone's roles in a place, from the top.
-- $1 me, $2 place, $3 person
select r.thing as role, n.name, r.rank, r.color, r.apart, r.mentionable, m.until, m.actor
from placed p join role r on r.thing = p.thing left join named n on n.thing = r.thing left join member m on m.of = r.thing and m.person = $3 and (m.until is null or m.until > now())
where p.place = $2 and p.shares and (select can($1, 'members', $2)) and (m.person is not null or belongs($3, r.thing)) order by r.rank, n.name
