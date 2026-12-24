-- Who may touch the database itself, and the stream of changes.

-- What others' code may read of the tables made before there was a way to say so: what the person it runs for may see.
select guarded('placed', 'thing'), guarded('is_a', 'thing'), guarded('refers', 'thing'), guarded('handle', 'thing'), guarded('tally', 'thing');
alter table thing enable row level security, force row level security;
create policy see on thing for select using (may_i('see', id));
create policy see on member for select using (may_i('members', of));
alter table member enable row level security, force row level security;
create policy see on known_as for select using (may_i('members', place));
alter table known_as enable row level security, force row level security;
grant select on thing, member, known_as, kind, act, implies to maker;

grant usage on schema public to maker, world_server;
grant execute on function world(), me(), may_i(text, bigint), consent(text), need(text, bigint), refuse(text, text),
  new_thing(uuid, timestamptz), put(bigint, bigint, boolean, text, boolean, timestamptz), take_out(bigint, bigint, text),
  move(bigint, bigint, bigint, text), rename(bigint, text), edit(bigint, text),
  say(bigint, text, text, bigint, bigint, bigint[], bigint[], boolean, timestamptz, timestamptz, text, uuid),
  tell(bigint, text, bigint, bigint, bigint), like_it(bigint, boolean), give(bigint, bigint, numeric, text), make_exist(bigint),
  add_kind(regclass, boolean, name[]), add_fact(regclass, name, name[]), add_standing(text, regclass, name, name, name),
  counts(regclass, name, name, name), tells(regclass, name, name, name, name), remembers(regclass, name),
  add_act(text, regproc, text[], text), add_ranking(text, regproc)
  to maker;

grant select, insert, update, delete on all tables in schema public to world_server;
grant usage on all sequences in schema public to world_server;
grant execute on all functions in schema public to world_server;

-- Every committed transaction, whole and in order, with every table made later in it. The server follows
-- it to tell each open view what changed. Presence is unlogged and isn't in it.
create publication world for all tables;
