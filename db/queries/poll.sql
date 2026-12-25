-- A poll's answers in order, how many chose each, and whether the asker did. `chosen` is null for whoever isn't told yet.
-- $1 me, $2 poll
select a.thing as answer, n.name, case when s.sees then coalesce((select sum(y.n) from tally y where y.thing = a.thing and y.what = 'chose'), 0)
    + coalesce((select sum(y.n) from tally_hidden y where y.answer = a.thing), 0) end as chosen,
  exists (select 1 from chose c where c.poll = $2 and c.person = $1 and c.answer = a.thing) as mine, p.ends, p.ends <= now() as over, p.answers,
  (select d.value from detail d where d.thing = a.thing and d.label = 'emoji') as emoji, p.hidden
from poll p cross join lateral (select sees_result($1, p.thing) as sees offset 0) s join placed a on a.place = p.thing left join named n on n.thing = a.thing
where p.thing = $2 and a.rank is not null and can($1, 'see', $2) order by a.rank
