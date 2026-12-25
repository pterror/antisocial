-- What an invitation leads to, for whoever has its code and hasn't used it: no row if there's no such code, or it's to somewhere
-- that keeps them out. `state` as in invites.sql.
-- $1 me, $2 code
select i."to" as place, n.name, coalesce(c.about, s.body) as about, (select k.name from is_a a join kind k on k.id = a.kind where a.thing = i."to" and k.holds limit 1) as kind,
  array(select jsonb_build_object('use', x.use, 'picture', x.picture) from pictured x where x.thing = i."to") as pictures,
  coalesce((select sum(y.n) from tally y where y.thing = i."to" and y.what = 'member'), 0) as people,
  i.actor, (known(i.actor, i."to")).name as actor_name, i.until,
  case when i.until <= now() then 'over' when i.uses_left = 0 then 'used up'
    when exists (select 1 from invites_paused z where z.place = i."to" and (z.until is null or z.until > now())) then 'paused' else 'open' end as state,
  exists (select 1 from member m where m.of = i."to" and m.person = $1 and (m.until is null or m.until > now())) as mine
from invite i left join named n on n.thing = i."to" left join community c on c.thing = i."to" left join said s on s.thing = i."to"
where i.code = $2 and not exists (select 1 from may m where m.thing = i."to" and m.stand = 'self' and m.who = $1 and m.act = 'enter' and not m.yes and (m.until is null or m.until > now()))
