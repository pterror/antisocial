-- A maker's table can have a column of any name, also that of an alias: `to_jsonb(x)` is then that column and no longer the row.
create or replace function rows_of(things bigint[])
 RETURNS TABLE(thing bigint, kind text, row_ jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare k record;
begin
  for k in select x.name, x.tbl from kind x where x.name not in ('named', 'said')
      and x.id in (select i.kind from is_a i where i.thing = any (things)) loop
    return query execute format('select x.thing, %L::text, to_jsonb(x.*) from %s x where x.thing = any ($1)', k.name, k.tbl) using things;
  end loop;
end $function$
;
create or replace function facts_of(things bigint[])
 RETURNS TABLE(thing bigint, fact text, row_ jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare t record;
begin
  for t in select x.tbl, x.about, short_name(x.tbl) as name from travels x where x.shown and not exists (select 1 from kind k where k.tbl = x.tbl) loop
    return query execute format('select x.%1$I, %2$L::text, to_jsonb(x.*) - %1$L from %3$s x where x.%1$I = any ($1)', t.about, t.name, t.tbl) using things;
  end loop;
end $function$
;
create or replace function copying_tables()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare t record; a record; cols text; vals text; joined text; must text; lacks text; out_ jsonb := '[]'; f text;
  -- Asked once: it goes through every foreign key there is.
  held jsonb := (select jsonb_agg(h.tbl::oid || '.' || h.col) from holds_things h);
begin
  for t in select v.* from goes_along v order by v.tbl loop
    cols := ''; vals := ''; joined := ''; must := ''; lacks := '';
    for a in select x.attname, x.attnotnull, held ? (x.attrelid || '.' || x.attname) and x.attname <> 'actor' as holds, x.attname = 'actor' and held ? (x.attrelid || '.' || x.attname) as actor, x.atttypid = 'bigint[]'::regtype as many
        from pg_attribute x where x.attrelid = t.tbl and x.attnum > 0 and not x.attisdropped and x.attname <> t.about and x.attgenerated = '' and x.attidentity = '' order by x.attnum loop
      cols := cols || format(', %I', a.attname);
      if a.actor then vals := vals || ', (select c.actor from copying c where c.id = $1)';
      elsif a.holds and a.many then
        vals := vals || format(', array(select y from (select copied_as($1, v, %L) as y, n from unnest(x.%I) with ordinality u(v, n)) z where y is not null order by n)', t.inside, a.attname);
      elsif a.holds then
        vals := vals || format(', r.%I', a.attname);
        joined := joined || format(', copied_as($1, x.%1$I, %2$L) as %1$I', a.attname, t.inside);
        if a.attnotnull then must := must || format(' and r.%I is not null', a.attname); end if;
        lacks := lacks || format(' union all select x.%1$I, x.%2$I from %3$s x join copying_of m on m.job = $1 and m.old = x.%1$I where x.%1$I = any ($2) and takes($3, m.picks, to_jsonb(x.*)) and x.%2$I is not null
          and copied_as($1, x.%2$I, %4$L) is null and not is_person(x.%2$I)', t.about, a.attname, t.tbl, t.inside);
      else vals := vals || format(', x.%I', a.attname); end if;
    end loop;
    f := format('from %s x join copying_of m on m.job = $1 and m.old = x.%I', t.tbl, t.about);
    out_ := out_ || jsonb_build_array(jsonb_build_object('name', t.name, 'kind', t.kind, 'needs', t.needs,
      'about', format('select array(select distinct x.%1$I from %2$s x where x.%1$I = any ($1))', t.about, t.tbl),
      'copy', format('insert into %s (%I%s) select m.new%s %s%s where x.%I = any ($2) and m.new is not null and takes($3, m.picks, to_jsonb(x.*))%s on conflict do nothing', t.tbl, t.about, cols, vals, f,
        case when joined = '' then '' else ', lateral (select ' || substr(joined, 3) || ') r' end, t.about, must),
      'lacks', nullif(substr(lacks, 12), '')));
  end loop;
  return out_;
end $function$
;
create or replace function read_as(person_ bigint, name_ text, args_ jsonb default '{}'::jsonb, up_to integer default NULL::integer)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare p record; c record; sql text; out_ jsonb;
begin
  select q.fn, f.proowner as role, r.rolsuper ours into p from reading q join pg_proc f on f.oid = q.fn join pg_roles r on r.oid = f.proowner where q.name = name_;
  if not found then perform refuse('AN404', 'nobody knows how to answer that'); end if;
  if not current_setting('transaction_read_only')::boolean then
    perform act_as(person_);
  elsif me() is distinct from person_ then perform refuse('AN400', 'one transaction reads for one person'); end if;
  c := call_of(p.fn, name_, args_);
  sql := format('select jsonb_agg(y.x) from (select to_jsonb(x.*) from %s%s(%s) x limit %s) y(x)',
    coalesce(nullif(c.source, '') || ', ', ''), p.fn::oid::regproc, c.names, coalesce(up_to::text, 'all'));
  if p.ours then
    execute sql into out_ using c.args;
  else
    perform set_config('transaction_read_only', 'on', true);
    out_ := run_as_maker(p.role, sql, c.args);
  end if;
  return query select e from jsonb_array_elements(out_) e;
end $function$
;
create or replace function marks_again()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare body text; names text[]; bodies text[];
begin
  select string_agg(format('select %L::text as what, x.%I as thing, x.person, to_jsonb(x.*) - %3$L - ''person'' as said from %4$s x', m.what, m.about, m.about, m.tbl), ' union all ' order by m.what)
    into body from mark m;
  execute 'create or replace view public.marks as ' || body;
  select array_agg(m.what order by m.what), array_agg(format($f$select b.got || coalesce(jsonb_agg(to_jsonb(x.*) - %L - 'person' || jsonb_build_object('what', %L)), '[]') into got from %s x where x.%I = marks_of.thing_ and x.person = marks_of.me;$f$,
      m.about, m.what, (select format('%I.%I', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = m.tbl), m.about) order by m.what)
    into names, bodies from mark m;
  execute format('create or replace function public.marks_of(me bigint, thing_ bigint, counted text[]) returns jsonb language plpgsql stable parallel safe as %L',
    '<<b>> declare got jsonb; w text; begin if me is null then return null; end if;
     select coalesce(jsonb_agg(jsonb_build_object(''what'', ''kept'', ''place'', p.place)), ''[]'') into got from public.placed p where p.actor = me and p.thing = thing_ and not p.shares;
     for w in select unnest(counted) union select k.what from public.marked k where k.thing = thing_ order by 1 loop ' || coalesce(by_halves('w', names, bodies), 'null;') || ' end loop;
     return nullif(got, ''[]''); end');
end $function$
;
select marks_again();
create or replace function remembers(tbl regclass, thing_col name)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare fn text := format('kept.%I', 'history ' || short_name(tbl));
begin
  perform must_own(tbl);
  execute format($f$create function %s() returns trigger language plpgsql security definer set search_path = public, pg_temp as $b$
    begin
      insert into history (thing, tbl, op, actor, was) values (old.%I, %L::regclass, lower(tg_op), me(), to_jsonb(old));
      return null;
    end $b$ $f$, fn, thing_col, tbl);
  execute format('create trigger history after delete on %s for each row execute function %s()', tbl, fn);
  execute format('create trigger history_changed after update on %s for each row when (old.* is distinct from new.*) execute function %s()', tbl, fn);
end $function$
;

grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;
