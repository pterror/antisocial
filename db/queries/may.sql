-- What someone may do with a thing, for showing only what will work.
-- $1 me, $2 thing, $3 acts
select a.act, can($1, a.act, $2) as yes from unnest($3::text[]) a(act)
