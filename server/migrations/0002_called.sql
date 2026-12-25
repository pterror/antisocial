-- What someone is called and looks like in a place, or anywhere when that's null: as `known` says, with their own
-- picture where they have no other. In one place, since names go out from several.
create function server.called(person_ bigint, place_ bigint) returns jsonb language sql stable parallel safe as $$
  select jsonb_build_object('name', k.name, 'picture', coalesce(k.picture, (select v.picture from public.pictured v where v.thing = person_ and v.use = 'avatar')), 'profile', k.profile)
  from public.known(person_, place_) k
$$;
grant execute on function server.called(bigint, bigint) to world_server;
