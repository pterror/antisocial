-- What a thing was before, newest first, for whoever sees it now. Of what was removed, only for whoever it was, and those who may remove it.
-- $1 me, $2 thing
select h.at, h.actor, h.tbl::text as what, h.op,
  case when (h.was ->> 'place_in') is null or can($1, 'see', (h.was ->> 'place_in')::bigint) then h.was else h.was - 'place_in' end as was from history h
where h.thing = $2 and h.tbl in ('named'::regclass, 'said'::regclass, 'event'::regclass) and can($1, 'see', $2)
  and (not is_empty($2) or can($1, 'delete', $2) or $1 = (select g.author from gone g where g.thing = $2)) order by h.id desc
