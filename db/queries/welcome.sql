-- What a place says to those who are new in it, and what it asks them.
-- $1 me, $2 place
select w.words, w.given, exists (select 1 from agreed a where a.place = $2 and a.person = $1) as agreed,
  array(select g.body from guideline g where g.place = $2 order by g.n) as guidelines,
  array(select s.channel from starts_with s where s.place = $2 and can($1, 'see', s.channel)) as channels,
  array(select jsonb_build_object('poll', q.poll, 'question', coalesce(n.name, s.body), 'required', q.required, 'first', q.first, 'answers', p.answers,
      'options', array(select jsonb_build_object('answer', o.thing, 'name', y.name, 'about', z.body, 'emoji', (select d.value from detail d where d.thing = o.thing and d.label = 'emoji'),
          'roles', array(select i.of from includes i join role r on r.thing = i.of where i.stand = 'chose' and i.who = o.thing),
          'mine', exists (select 1 from chose c where c.poll = q.poll and c.person = $1 and c.answer = o.thing))
        from placed o left join named y on y.thing = o.thing left join said z on z.thing = o.thing where o.place = q.poll and o.rank is not null order by o.rank))
    from asks q join poll p on p.thing = q.poll left join named n on n.thing = q.poll left join said s on s.thing = q.poll where q.place = $2 order by q.rank, q.poll) as asks
from (select $2::bigint as place) o left join welcome w on w.place = o.place where can($1, 'see', $2)
