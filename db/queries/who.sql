-- Who liked, reacted to, chose or said they'd go to a thing. A secret poll tells nobody, and a hidden one only those who voted.
-- $1 me, $2 thing (for 'chose' the answer), $3 the fact ('liked', 'reaction', any other), $4 how many
select m.person, n.name, m.said from marks m left join named n on n.thing = m.person
where m.thing = $2 and m.what = $3 and can($1, 'see', $2) and ($3 <> 'chose' or sees_who_chose($1, $2))
  and ($3 <> 'viewed' or exists (select 1 from thing t where t.id = $2 and t.author = $1))
limit $4
