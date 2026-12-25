-- A person's page above their posts, as another sees them.
-- $1 me, $2 person, $3 as known in this place (null: anywhere)
select p.id, p.key, h.name as handle, k.name, k.about, k.profile,
  array(select jsonb_build_object('use', x.use, 'picture', x.picture) from pictured x where x.thing = coalesce(k.profile, p.id)) as pictures,
  -- How they are in this place, over how they are elsewhere.
  array(select jsonb_build_object('label', d.label, 'value', d.value) from (
      select h.label, h.value, h.rank from known_detail h where h.person = p.id and h.place = $3
      union all select o.label, o.value, o.rank from detail o where o.thing = p.id and not exists (select 1 from known_detail h where h.person = p.id and h.place = $3 and h.label = o.label)) d
    order by d.rank, d.label) as details,
  (select coalesce(sum(y.n), 0) from tally y where y.thing = p.id and y.what = 'follow') as followers,
  (select count(*) from follow f where f.person = p.id) as following,
  (select a.n + a.points from amount_in a where a.place = p.id) as posts, p.made_at as joined,
  can($1, 'see', p.id, true) as open,
  -- What's there is only for those they let in (`go_private`).
  exists (select 1 from may m where m.thing = p.id and m.act = 'see' and m.stand = 'approved' and m.who = p.id and m.yes) as private,
  exists (select 1 from follow f where f.person = $1 and f.place = p.id) as i_follow,
  exists (select 1 from follow f where f.person = p.id and f.place = $1) as follows_me,
  exists (select 1 from friend f where f.person = $1 and f.who = p.id) as friends,
  exists (select 1 from approved a where a.person = p.id and a.who = $1 and a.friend) as approved_me,
  exists (select 1 from approved a where a.person = $1 and a.who = p.id and a.friend) as i_approved,
  exists (select 1 from approved a where a.person = $1 and a.who = p.id) as i_let_in,
  array(select o.of from member o join member u on u.of = o.of and u.person = $1 where o.person = p.id
    and exists (select 1 from community c where c.thing = o.of)) as both_in,
  array(select f.who from friend f join friend g on g.who = f.who and g.person = $1 where f.person = p.id) as both_know
from thing p
  left join handle h on h.thing = p.id and h.within = 1 and h.current
  left join lateral known(p.id, $3) k on true
where p.id = $2 and can($1, 'see', p.id)
