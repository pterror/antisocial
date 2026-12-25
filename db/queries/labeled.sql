-- What in a place has a label, newest first.
-- $1 me, $2 place, $3 label, $4 before this position (null: from the newest), $5 how many
with page as materialized (
  select s.* from labeled l join placed x on x.thing = l.thing and x.place = $2, lateral (
    select x.thing, x.pos, x.actor, x.shares where (x.plain or ((not x.held or x.actor = $1) and (x.until is null or x.until > now()))) and can($1, 'see', x.thing)) s
  where l.label = $3 and x.pos < coalesce($4, 9223372036854775807) and (select can($1, 'see', $2, true)) order by x.pos desc limit $5)
select p.thing, p.pos, p.actor, p.shares, c.* from page p, lateral card($1, p.thing, $2) c order by p.pos desc
