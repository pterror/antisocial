-- The words that people use lately and didn't before, in all that the asker may read.
-- Of what was said since then, and of what was said before, the newest `$4` things each are looked at. A word counts once
-- for each person, so nobody makes one trend alone, and for as much as it's said more often than before.
-- $1 me, $2 since, $3 how many, $4 among
with muted as materialized (select array(select m.who from mute m where m.person = $1 and (m.until is null or m.until > now())) as who),
from_ as materialized (select first_since($2) as id),
lately as materialized (select w.thing from words w where w.thing >= (select id from from_) order by w.thing desc limit $4),
earlier as materialized (select w.thing from words w where w.thing < (select id from from_) order by w.thing desc limit $4),
now_ as materialized (select w.tsv, coalesce(t.author, t.id) as by_ from allowed($1, 'see', array(select thing from lately)) a(thing) join thing t on t.id = a.thing join words w on w.thing = a.thing
  -- What was brought from elsewhere may be old.
  where coalesce(t.author, t.id) <> all ((select who from muted)::bigint[]) and (t.dated is null or t.dated >= $2) and not is_person(t.id)),
then_ as materialized (select w.tsv, coalesce(t.author, t.id) as by_ from allowed($1, 'see', array(select thing from earlier)) a(thing) join thing t on t.id = a.thing join words w on w.thing = a.thing where not is_person(t.id)),
many as materialized (select (select count(distinct by_) from now_)::float8 as now, (select count(distinct by_) from then_)::float8 as before),
said as (select x.lexeme as word, count(distinct n.by_) as people, count(*) as n from now_ n, unnest(n.tsv) x
  where x.lexeme ~ '[[:alpha:]]' and x.lexeme !~ '[/@]' and length(x.lexeme) > 1 group by 1 having count(distinct n.by_) > 1 or (select now from many) < 3),
before as (select x.lexeme as word, count(distinct n.by_) as people from then_ n, unnest(n.tsv) x where x.lexeme in (select word from said) group by 1)
select s.word, s.people, s.n from said s left join before b using (word), many m
-- How much more likely someone is to say it, as if half a person more had said it before, so that nothing is new without end.
where s.people / m.now > (coalesce(b.people, 0) + 0.5) / (m.before + 1)
order by s.people * ln((s.people / m.now) / ((coalesce(b.people, 0) + 0.5) / (m.before + 1))) desc, s.word limit $3
