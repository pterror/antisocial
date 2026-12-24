-- Names being typed: people, places, tags, by the start of their handle.
-- $1 me, $2 what's typed so far, lower case, $3 how many
select h.name as handle, h.thing, n.name from handle h left join named n on n.thing = h.thing
where h.within = 1 and h.current and h.name >= $2 and h.name < $2 || U&'\+10FFFF' and can($1, 'see', h.thing)
order by h.name limit $3
