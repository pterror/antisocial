-- Everything someone made, for taking it with them. What kinds they are and their rows come from `rows_of`.
-- Not where others keep it for themselves.
-- $1 me, $2 after this thing (null: from the first), $3 how many
select t.id as thing, c.*, (select jsonb_agg(jsonb_build_object('place', p.place, 'pos', p.pos, 'rank', p.rank)) from placed p where p.thing = t.id and (p.actor = $1 or can($1, 'see', p.place))) as places,
  (select jsonb_agg(jsonb_build_object('how', r.how, 'target', g.key)) from refers r join thing g on g.id = r.target where r.thing = t.id) as refers
from thing t, lateral card($1, t.id, null) c where t.author = $1 and t.id > coalesce($2, 0) order by t.id limit $3
