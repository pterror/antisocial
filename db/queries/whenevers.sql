-- "When this happens, do that": my own ones, or everyone's in a place whose rules I say.
-- $1 me, $2 place (null: mine, everywhere)
select w.id, w.person, w.place, w.what, w.ends, w.fits, w.words, w.at_least, w.once, w.act, w.args from whenever w
where case when $2::bigint is null then w.person = $1 else w.place = $2 and (w.person = $1 or (select can($1, 'rule', $2))) end order by w.id
