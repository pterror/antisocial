-- A place's invitations, for whoever may let people in: all of them for those who keep order, or else one's own.
-- $1 me, $2 place
select i.code, i.actor, n.name as actor_name, i.made_at, i.until, i.used, i.uses_left,
  case when i.until <= now() then 'over' when i.uses_left = 0 then 'used up'
    when exists (select 1 from invites_paused z where z.place = $2 and (z.until is null or z.until > now())) then 'paused' else 'open' end as state,
  array(select r.role from invite_role r where r.code = i.code) as roles
from invite i left join named n on n.thing = i.actor
where i."to" = $2 and (select can($1, 'invite', $2)) and (i.actor = $1 or (select can($1, 'moderate', $2))) order by i.made_at desc
