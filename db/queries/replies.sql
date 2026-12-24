-- A tree of replies: the best few under each, to a depth, with how many there are so the rest can be asked for.
-- $1 me, $2 thing, $3 how many under each, $4 how deep
with recursive tree as (
  select x.thing, $2::bigint as parent, 1 as depth, x.score from best_replies($1, $2, $3) x
  union all
  select x.thing, t.thing, t.depth + 1, x.score from tree t, lateral best_replies($1, t.thing, $3) x where t.depth < $4)
select t.thing, t.parent, t.depth, c.* from tree t, lateral card($1, t.thing, null) c order by t.depth, t.score desc, t.thing
