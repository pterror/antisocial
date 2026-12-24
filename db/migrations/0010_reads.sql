-- What several queries share. The queries themselves are in ../queries, one file each.

-- What a list shows of any thing, whatever its kind: who made it and as whom they're known in `place_`,
-- its name and words, every count kept about it, and what `me` said about it.
create function card(me bigint, thing_ bigint, place_ bigint)
returns table (key uuid, author bigint, author_name text, made_at timestamptz, dated timestamptz, name text, body text, kinds int[], counts jsonb, mine jsonb)
language sql stable parallel safe as $$
  select t.key, t.author, coalesce(k.name, a.name), t.made_at, t.dated, n.name, s.body,
    array(select i.kind from public.is_a i where i.thing = t.id),
    public.counts_of(t.id),
    public.marks_of(me, t.id, array(select distinct y.what from public.tally y where y.thing = t.id))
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

-- The best n replies to a thing by its votes, of those `me` may see.
create function best_replies(me bigint, to_ bigint, n int) returns table (thing bigint, score numeric) language sql stable parallel safe as $$
  with best as materialized (
    select r.thing, coalesce((select sum(y.total) from public.tally y where y.thing = r.thing and y.what = 'vote'), 0) as score
    from public.refers r where r.target = to_ and r.how = 'reply' order by 2 desc, 1)
  -- Twice as many as are wanted are checked together, and one at a time after those.
  (select b.thing, b.score from (select * from best limit n * 2) b
    where b.thing in (select x from public.allowed(me, 'see', array(select q.thing from best q limit n * 2)) x) order by b.score desc, b.thing limit n)
  union all
  select m.thing, m.score from (select * from best offset n * 2) m where public.can(me, 'see', m.thing)
  limit n
$$;
