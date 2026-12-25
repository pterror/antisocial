-- Of what's inside these places (tags, communities), where the most has been put lately.
-- $1 me, $2 a place holding the tags, $3 since, $4 how many
select t.thing as tag, n.name, x.n from placed t left join named n on n.thing = t.thing
  cross join lateral (select count(*) as n from placed p where p.place = t.thing and p.pos > (extract(epoch from $3::timestamptz) * 1000000)::bigint) x
where t.place = $2 and x.n > 0 and (select can($1, 'see', $2, true)) and can($1, 'see', t.thing) order by x.n desc, t.thing limit $4
