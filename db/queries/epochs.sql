-- The keys of a place's epochs, wrapped to the asker, and who has one of the newest.
-- $1 me, $2 place
select k.epoch, encode(k.wrapped, 'base64') as wrapped, k.actor,
  case when k.epoch = max(k.epoch) over () then array(select o.reader from epoch_key o where o.place = $2 and o.epoch = k.epoch) end as readers
from epoch_key k where k.place = $2 and k.reader = $1 and can($1, 'see', $2, true) order by k.epoch
