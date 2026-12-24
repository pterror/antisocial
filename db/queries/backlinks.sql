-- What says something of a thing: replies, links, quotes, mentions, copies; and where it has been put.
-- Only what the asker may see; the rest isn't hinted at.
-- $1 me, $2 thing, $3 before this thing (null: from the newest), $4 how many
select x.how, x.thing, n.name, s.body from (
  (select r.how, r.thing from (select r.how, r.thing from refers r where r.target = $2 and r.thing < coalesce($3, 9223372036854775807) order by r.thing desc offset 0) r
    where can($1, 'see', r.thing) limit $4)
  union all
  (select 'in', p.place from (select p.place from placed p where p.thing = $2 and p.place < coalesce($3, 9223372036854775807) order by p.place desc offset 0) p
    where can($1, 'see', p.place, true) limit $4)) x
  left join named n on n.thing = x.thing left join said s on s.thing = x.thing
order by x.thing desc limit $4
