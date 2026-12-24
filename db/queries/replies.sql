-- A tree of replies: the best few under each, to a depth, with how many there are so the rest can be asked for.
-- $1 me, $2 thing, $3 how many under each, $4 how deep
with recursive tree as (
  select x.thing, $2::bigint as parent, 1 as depth, x.score from (
    select r.thing, coalesce((select sum(y.total) from tally y where y.thing = r.thing and y.what = 'vote'), 0) as score
    from refers r where r.target = $2 and r.how = 'reply'
      and r.thing in (select x from allowed($1, 'see', array(select q.thing from refers q where q.target = $2 and q.how = 'reply')) x)
    order by 2 desc, 1 limit $3) x
  union all
  select x.thing, t.thing, t.depth + 1, x.score from tree t, lateral (
    select r.thing, coalesce((select sum(y.total) from tally y where y.thing = r.thing and y.what = 'vote'), 0) as score
    from refers r where r.target = t.thing and r.how = 'reply'
      and r.thing in (select x from allowed($1, 'see', array(select q.thing from refers q where q.target = t.thing and q.how = 'reply')) x)
    order by 2 desc, 1 limit $3) x
  where t.depth < $4)
select t.thing, t.parent, t.depth, c.* from tree t, lateral card($1, t.thing, null) c order by t.depth, t.score desc, t.thing
