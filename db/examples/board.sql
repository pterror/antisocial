-- A game with its own rules, by someone else again. The rules hold for everyone, since there's no other way to move.

create table board.game (
  thing bigint primary key,
  x bigint,
  o bigint,
  winner text check (winner in ('x', 'o', 'nobody'))
);
select add_kind('board.game');
-- Who plays is told as people are, and not as our numbers for them.
select holds_thing('board.game', 'x'), holds_thing('board.game', 'o');
create table board.move (
  game bigint not null references board.game on delete cascade,
  n int not null,
  cell int not null check (cell between 0 and 8),
  primary key (game, n),
  unique (game, cell)
);
select add_fact('board.move', 'game');

create function board.start(place bigint) returns bigint
language plpgsql security definer set search_path = board, public, pg_temp as $$
declare id bigint := new_thing();
begin
  perform put(id, place);
  insert into game values (id);
  return id;
end $$;
-- Taking a side: the first to ask has it.
create function board.sit(game bigint, side text) returns void
language plpgsql security definer set search_path = board, public, pg_temp as $$
declare me bigint := need('react', game);
begin
  update game g set x = case when side = 'x' then me else g.x end, o = case when side = 'o' then me else g.o end
    where g.thing = sit.game and case side when 'x' then g.x when 'o' then g.o else 0 end is null;
  if not found then perform refuse('AN409', format('%s is taken', side)); end if;
end $$;
create function board.play(game bigint, cell int) returns text
language plpgsql security definer set search_path = board, public, pg_temp as $$
declare me bigint := need('react', game); g game; k int; mine int[];
begin
  select * into g from game q where q.thing = play.game for update;
  select count(*) into k from move m where m.game = play.game;
  if g.winner is not null then perform refuse('AN410', 'the game is over'); end if;
  if me is distinct from (case when k % 2 = 0 then g.x else g.o end) then perform refuse('AN403', 'it is not your turn'); end if;
  if exists (select 1 from move m where m.game = play.game and m.cell = play.cell) then perform refuse('AN409', 'that cell is taken'); end if;
  insert into move values (play.game, k, play.cell);
  select array_agg(m.cell) into mine from move m where m.game = play.game and m.n % 2 = k % 2;
  if exists (select 1 from (values ('{0,1,2}'::int[]), ('{3,4,5}'), ('{6,7,8}'), ('{0,3,6}'), ('{1,4,7}'), ('{2,5,8}'), ('{0,4,8}'), ('{2,4,6}')) l(line) where line <@ mine) then
    g.winner := case when k % 2 = 0 then 'x' else 'o' end;
  elsif k = 8 then g.winner := 'nobody'; end if;
  update game q set winner = g.winner where q.thing = play.game;
  return g.winner;
end $$;

select add_act('board.start', 'board.start', '{add}');
select add_act('board.sit', 'board.sit', '{react}');
select add_act('board.play', 'board.play', '{react}');
