-- A sort of thing somebody added while the world was running: recipes, and who cooked them.
-- Run by its maker, as the role `add_maker` gave them, in their schema `kitchen`.

create table kitchen.recipe (
  thing bigint primary key,
  steps text not null,
  minutes int check (minutes > 0)
);
select add_kind('kitchen.recipe', false, 'steps');
select remembers('kitchen.recipe', 'thing');

create table kitchen.cooked (
  recipe bigint not null,
  person bigint not null,
  stars int not null check (stars between 1 and 5),
  at timestamptz not null default now(),
  primary key (recipe, person)
);
select add_fact('kitchen.cooked', 'recipe', 'person');
select counts('kitchen.cooked', 'recipe', null, 'stars');
select tells('kitchen.cooked', 'person', 'recipe');
select add_standing('kitchen.cooked', 'kitchen.cooked', 'recipe', 'person');

create function kitchen.write_down(place bigint, name text, steps text, minutes int default null) returns bigint
language plpgsql security definer set search_path = kitchen, public, pg_temp as $$
declare id bigint := new_thing();
begin
  perform put(id, place);
  perform rename(id, name);
  insert into recipe values (id, steps, minutes);
  return id;
end $$;
create function kitchen.cook(recipe bigint, stars int) returns void
language plpgsql security definer set search_path = kitchen, public, pg_temp as $$
begin
  insert into cooked values (recipe, need('react', recipe), stars)
    on conflict on constraint cooked_pkey do update set stars = excluded.stars;
end $$;
-- Looks at every recipe there is, and gets those the person asking may see.
create function kitchen.quick(minutes int) returns setof kitchen.recipe
language sql stable security definer set search_path = kitchen, public, pg_temp as $$
  select * from recipe r where r.minutes <= quick.minutes order by r.thing
$$;
create function kitchen.score(counts jsonb, made timestamptz) returns float8
language sql immutable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce((counts->'kitchen.cooked'->>1)::float8 / (counts->'kitchen.cooked'->>0)::float8, 0)
$$;
grant execute on function kitchen.quick(int) to world_server;

select add_act('kitchen.write_down', 'kitchen.write_down', '{add,see,write}');
select add_act('kitchen.cook', 'kitchen.cook', '{react}');
select add_ranking('kitchen.best', 'kitchen.score');
