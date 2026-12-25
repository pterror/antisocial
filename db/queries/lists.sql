-- The lists someone keeps, as far as the asker may see them, and whether each has a thing in it: to save something, or see who is on which.
-- $1 me, $2 whose, $3 thing (null: none)
select l.thing as list, n.name, l.about, l.style, m.since,
  exists (select 1 from may y where y.thing = l.thing and y.act = 'see' and y.stand = 'anyone' and y.yes) as open,
  (select count(*) from placed p where p.place = l.thing) as things,
  exists (select 1 from placed p where p.place = l.thing and p.thing = $3) as has
from member m join list l on l.thing = m.of left join named n on n.thing = l.thing
where m.person = $2 and can($1, 'see', l.thing) order by n.name, l.thing
