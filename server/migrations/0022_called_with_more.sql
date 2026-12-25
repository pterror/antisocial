-- With their handle, and what they say of themselves by headings, so that a list needn't ask about each.
create or replace function server.called(person_ bigint, place_ bigint) returns jsonb language sql stable parallel safe as $$
  select jsonb_build_object('name', k.name, 'picture', coalesce(k.picture, (select v.picture from public.pictured v where v.thing = person_ and v.use = 'avatar')), 'profile', k.profile,
    'handle', (select h.name from public.handle h where h.thing = person_ and h.within = 1 and h.current), 'details', public.details_of(person_, place_))
  from public.known(person_, place_) k
$$;
