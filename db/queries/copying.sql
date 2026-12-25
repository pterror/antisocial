-- One's own copies: those being made, those only asked about, and for a day those that are done.
-- $1 me, $2 how many of what's left behind to name in each
select c.key, c.what, c.place, c.name, case c.at when 'clearing' then 'done' when 'looking' then 'asking' when 'asked' then 'asked' when 'undoing' then 'stopping' when 'done' then 'done'
    when 'finding' then case when c.only_ask then 'asking' else 'copying' end else 'copying' end as at,
  c.found, c.made, c.since,
  array(select jsonb_build_object('fact', l.fact, 'needs', l.needs, 'opens', l.opens, 'thing', l.thing, 'n', l.n) from copying_lacks l where l.job = c.id
    order by l.opens desc, l.n desc, l.fact, l.needs limit $2) as lacks
from copying c where c.actor = $1 and (c.at <> 'clearing' or c.since > '-infinity') order by c.id desc
