-- What several queries share. The queries themselves are in ../queries, one file each.

-- What a list shows of any thing, whatever its kind: who made it and as whom they're known in `place_`,
-- its name and words, every count kept about it, and what `me` said about it.
create function card(me bigint, thing_ bigint, place_ bigint)
returns table (key uuid, author bigint, author_name text, made_at timestamptz, dated timestamptz, name text, body text, kinds int[], counts jsonb, mine jsonb)
language sql stable parallel safe as $$
  select t.key, t.author, coalesce(k.name, a.name), t.made_at, t.dated, n.name, s.body,
    array(select i.kind from public.is_a i where i.thing = t.id),
    public.counts_of(t.id),
    (select jsonb_agg(m.said || jsonb_build_object('what', m.what)) from public.marks m where m.thing = t.id and m.person = me)
  from public.thing t
    left join public.named n on n.thing = t.id
    left join public.said s on s.thing = t.id
    left join public.named a on a.thing = t.author
    left join public.known_as k on k.person = t.author and k.place = place_
  where t.id = thing_
$$;

-- The rows of whatever kinds these things are, for the kinds `card` doesn't show. The caller has made sure they may be seen.
create function rows_of(things bigint[]) returns table (thing bigint, kind text, row_ jsonb) language plpgsql stable set search_path = public, pg_temp as $$
declare k record;
begin
  for k in select x.name, x.tbl from kind x where x.name not in ('named', 'said')
      and x.id in (select i.kind from is_a i where i.thing = any (things)) loop
    return query execute format('select x.thing, %L::text, to_jsonb(x) from %s x where x.thing = any ($1)', k.name, k.tbl) using things;
  end loop;
end $$;
