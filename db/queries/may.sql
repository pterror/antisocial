-- What someone may do with a thing, for showing only what will work. An act with what it would be done with after it, like
-- `vote {"value": -1}`, asks only whether that's ruled out there: whether they may vote at all is asked beside it.
-- $1 me, $2 thing, $3 acts
select a.act, case when strpos(a.act, ' ') = 0 then can($1, a.act, $2)
  else pg_input_is_valid(substr(a.act, strpos(a.act, ' ') + 1), 'jsonb') and not ruled_out($1, split_part(a.act, ' ', 1),
    case when pg_input_is_valid(substr(a.act, strpos(a.act, ' ') + 1), 'jsonb') then substr(a.act, strpos(a.act, ' ') + 1)::jsonb end, $2) end as yes
from unnest($3::text[]) a(act)
