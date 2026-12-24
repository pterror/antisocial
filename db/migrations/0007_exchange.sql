-- Things that exist, beside information that copies.
--
-- Anything here can be copied, quoted and placed twice. What can't is who has it: a thing that exists
-- has one holder, and an amount of something is somewhere and nowhere else. What an amount is of
-- (a currency, a jumper in size M, a share, a seat) is any thing.

create table holds (
  thing bigint primary key references thing on delete cascade,
  holder bigint not null references thing,
  since timestamptz not null default now()
);
create index holds_holder on holds (holder);
select add_standing('holder', 'holds', 'thing', 'holder');
select remembers('holds', 'thing');

create table amount (
  holder bigint not null references thing,
  unit bigint not null references thing,
  n numeric not null default 0,
  -- How far below nothing they may go. A mint's is null: what it has issued is what it owes.
  floor numeric default 0,
  primary key (holder, unit),
  check (n >= floor)
);
create index amount_unit on amount (unit);

-- One exchange, however many sides and things it has. Everything in it happens or none of it does.
create table exchange (
  id bigint generated always as identity primary key,
  key uuid not null default uuidv7() unique,
  actor bigint,
  at timestamptz not null default now(),
  why text,
  about bigint references thing on delete set null
);
create index exchange_about on exchange (about);
-- Its parts: `n` of `unit` from one to another. For a thing that exists, `n` is 1 and `unit` is it.
create table passed (
  exchange bigint not null references exchange,
  line int not null,
  unit bigint not null references thing,
  "from" bigint not null references thing,
  "to" bigint not null references thing,
  n numeric not null check (n > 0),
  primary key (exchange, line),
  check ("from" <> "to")
);
create index passed_from on passed ("from", unit, exchange);
create index passed_to on passed ("to", unit, exchange);
create index passed_unit on passed (unit);

-- What someone is asking for something. Taking it is an exchange. `gives` is held by the seller, or an
-- amount of a unit; so is the price.
create table offer (
  thing bigint primary key,
  seller bigint not null references thing on delete cascade,
  gives bigint not null references thing on delete cascade,
  gives_n numeric not null default 1 check (gives_n > 0),
  wants bigint not null references thing on delete cascade,
  wants_n numeric not null check (wants_n > 0),
  -- How many times it can still be taken; null for as long as there is any.
  times int check (times >= 0),
  ends timestamptz
);
create index offer_seller on offer (seller);
create index offer_gives on offer (gives);
create index offer_wants on offer (wants);
select add_kind('offer');
select remembers('offer', 'thing');

-- Moves things and amounts in one exchange. Not an act: whoever calls it has made sure that everyone
-- who gives something agreed. Rows are taken in one order, so two exchanges can't wait for each other.
create type passing as (unit bigint, "from" bigint, "to" bigint, n numeric);
create function pass(parts passing[], by_ bigint, why_ text default null, about_ bigint default null, key_ uuid default uuidv7()) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare id_ bigint; r record;
begin
  insert into exchange (key, actor, why, about) values (key_, by_, why_, about_) returning id into id_;
  insert into passed select id_, ord, p.unit, p."from", p."to", p.n
    from unnest(parts) with ordinality p(unit, "from", "to", n, ord);
  for r in select unit, who, sum(d) d from (
      select unit, "from" who, -n d from passed where exchange = id_ union all select unit, "to", n from passed where exchange = id_) x
      group by 1, 2 having sum(d) <> 0 order by 1, 2 loop
    continue when exists (select 1 from holds where thing = r.unit);
    if r.d > 0 then
      insert into amount (holder, unit, n) values (r.who, r.unit, r.d)
        on conflict (holder, unit) do update set n = amount.n + excluded.n;
    else
      update amount set n = n + r.d where holder = r.who and unit = r.unit and (floor is null or n + r.d >= floor);
      if not found then perform refuse('AN409', 'there is not enough of it'); end if;
    end if;
  end loop;
  for r in select p.* from passed p join holds h on h.thing = p.unit where p.exchange = id_ order by p.unit, p.line loop
    update holds set holder = r."to", since = now() where thing = r.unit and holder = r."from" and r.n = 1;
    if not found then perform refuse('AN409', 'someone else has it now'); end if;
  end loop;
  return id_;
end $$;
