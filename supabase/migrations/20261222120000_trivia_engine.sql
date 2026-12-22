-- Trivia Night: the game engine.
--
-- Tables live in their own `trivia` schema, which the API never exposes. Browsers can
-- only call the public.trivia_* functions at the bottom of this file, so nobody can read
-- the answers early or hand themselves points.
--
-- A game moves through:  lobby → question → reveal → standings → question → … → finished

create schema if not exists trivia;
revoke all on schema trivia from public;


-- Tables ---------------------------------------------------------------------------------

create table trivia.questions (
  id        integer generated always as identity primary key,
  category  text not null,
  prompt    text not null unique,
  options   text[] not null,  -- the FIRST option is the right one; they get shuffled per game
  fact      text not null,
  constraint four_options check (cardinality(options) = 4)
);

create table trivia.rooms (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  phase       text not null default 'lobby'
              check (phase in ('lobby', 'question', 'reveal', 'standings', 'finished')),
  host_id     uuid,
  settings    jsonb not null,
  game        integer not null default 0,       -- goes up each time the room plays again
  deck        jsonb not null default '[]',      -- [{ "id": 12, "order": [3, 1, 4, 2] }, …]
  seen        integer[] not null default '{}',  -- questions this room has already had
  turn        integer not null default 0,       -- position in the deck, starting at 1
  opens_at    timestamptz,
  closes_at   timestamptz,                      -- null means "wait for the host"
  version     bigint not null default 0,
  sent_at     timestamptz not null default now(),
  created_at  timestamptz not null default now()
);

create table trivia.players (
  id         uuid primary key default gen_random_uuid(),
  room_id    uuid not null references trivia.rooms on delete cascade,
  secret     uuid not null default gen_random_uuid(),
  name       text not null,
  creature   text not null,
  playing    boolean not null default true,  -- false for a big screen that only shows the game
  score      integer not null default 0,
  streak     integer not null default 0,
  joined_at  timestamptz not null default clock_timestamp(),
  last_seen  timestamptz not null default now()
);
create index players_by_room on trivia.players (room_id);

create table trivia.answers (
  room_id    uuid not null references trivia.rooms on delete cascade,
  game       integer not null,
  turn       integer not null,
  player_id  uuid not null references trivia.players on delete cascade,
  choice     smallint not null check (choice between 0 and 3),  -- position on screen
  ms         integer not null,
  correct    boolean not null,
  points     integer not null,
  primary key (room_id, game, turn, player_id)
);
create index answers_by_player on trivia.answers (player_id);

alter table trivia.questions enable row level security;
alter table trivia.rooms     enable row level security;
alter table trivia.players   enable row level security;
alter table trivia.answers   enable row level security;


-- Reading the game -----------------------------------------------------------------------

create function trivia.is_online(last_seen timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select last_seen > now() - interval '25 seconds'
$$;

create function trivia.epoch_ms(t timestamptz) returns bigint
language sql immutable set search_path = '' as $$
  select (extract(epoch from t) * 1000)::bigint
$$;

-- One question as it appears on screen: options in this room's order, plus where the answer is.
create function trivia.card(deck jsonb, turn integer)
returns table (category text, prompt text, options jsonb, answer integer, fact text)
language sql stable set search_path = '' as $$
  select q.category, q.prompt,
         (select jsonb_agg(q.options[o.pick::integer] order by o.place)
            from jsonb_array_elements_text(c.card -> 'order') with ordinality as o (pick, place)),
         (select o.place::integer - 1
            from jsonb_array_elements_text(c.card -> 'order') with ordinality as o (pick, place)
           where o.pick = '1'),
         q.fact
    from (select deck -> (turn - 1) as card) c
    join trivia.questions q on q.id = (c.card ->> 'id')::integer
$$;

-- What every screen in the room is allowed to know right now.
create function trivia.snapshot(r trivia.rooms) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  c record;
  round jsonb;
begin
  if r.phase in ('question', 'reveal', 'standings') then
    select * into c from trivia.card(r.deck, r.turn);
    round := jsonb_build_object(
      'turn', r.turn,
      'total', jsonb_array_length(r.deck),
      'category', c.category,
      'prompt', c.prompt,
      'options', c.options,
      'opensAt', trivia.epoch_ms(r.opens_at),
      'closesAt', trivia.epoch_ms(r.closes_at)
    );
    if r.phase <> 'question' then
      round := round || jsonb_build_object(
        'answer', c.answer,
        'fact', c.fact,
        'picks', (
          select coalesce(jsonb_agg(jsonb_build_object(
                   'player', a.player_id, 'choice', a.choice, 'points', a.points, 'ms', a.ms
                 ) order by a.ms), '[]')
            from trivia.answers a
           where a.room_id = r.id and a.game = r.game and a.turn = r.turn)
      );
    end if;
  end if;

  return jsonb_build_object(
    'code', r.code,
    'version', r.version,
    'now', trivia.epoch_ms(clock_timestamp()),
    'phase', r.phase,
    'game', r.game,
    'hostId', r.host_id,
    'settings', r.settings,
    'round', round,
    'players', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', p.id,
               'name', p.name,
               'creature', p.creature,
               'playing', p.playing,
               'score', p.score,
               'streak', p.streak,
               'online', trivia.is_online(p.last_seen),
               'answered', a.player_id is not null
             ) order by p.joined_at, p.id), '[]')
        from trivia.players p
        left join trivia.answers a
          on a.room_id = r.id and a.game = r.game and a.turn = r.turn and a.player_id = p.id
       where p.room_id = r.id)
  );
end
$$;

-- The reply to a player's own request: the shared snapshot plus what only they should know.
create function trivia.reply(p_room uuid, p_player uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  r trivia.rooms;
begin
  select * into r from trivia.rooms where id = p_room;
  return jsonb_build_object(
    'state', trivia.snapshot(r),
    'choice', (select a.choice from trivia.answers a
                where a.room_id = r.id and a.game = r.game and a.turn = r.turn
                  and a.player_id = p_player)
  );
end
$$;


-- Moving the game ------------------------------------------------------------------------

-- Push the new snapshot to every connected screen. Screens also poll, so if the live push
-- is ever unavailable the game carries on, just a beat slower.
create function trivia.publish(p_room uuid) returns void
language plpgsql set search_path = '' as $$
declare
  r trivia.rooms;
begin
  update trivia.rooms
     set version = version + 1, sent_at = clock_timestamp()
   where id = p_room
  returning * into r;
  begin
    perform realtime.send(trivia.snapshot(r), 'state', 'trivia:' || r.code, false);
  exception when others then
    raise warning 'trivia: live update skipped (%)', sqlerrm;
  end;
end
$$;

create function trivia.deal(p_room uuid) returns void
language plpgsql set search_path = '' as $$
declare
  opens timestamptz := clock_timestamp() + interval '3.8 seconds';  -- time for the category wave
begin
  update trivia.rooms
     set phase = 'question',
         turn = turn + 1,
         opens_at = opens,
         closes_at = opens + make_interval(secs => (settings ->> 'seconds')::integer)
   where id = p_room;
  perform trivia.publish(p_room);
end
$$;

create function trivia.reveal(p_room uuid) returns void
language plpgsql set search_path = '' as $$
begin
  update trivia.players p
     set (score, streak) = (
       select p.score + coalesce(sum(a.points), 0),
              case when bool_or(a.correct) then p.streak + 1 else 0 end
         from trivia.rooms r
         join trivia.answers a on a.room_id = r.id and a.game = r.game and a.turn = r.turn
        where r.id = p_room and a.player_id = p.id)
   where p.room_id = p_room;

  update trivia.rooms
     set phase = 'reveal',
         closes_at = case when (settings ->> 'auto')::boolean
                          then clock_timestamp() + interval '11 seconds' end
   where id = p_room;
  perform trivia.publish(p_room);
end
$$;

create function trivia.advance(p_room uuid) returns void
language plpgsql set search_path = '' as $$
declare
  r trivia.rooms;
begin
  select * into r from trivia.rooms where id = p_room;
  if r.phase = 'question' then
    perform trivia.reveal(p_room);
  elsif r.phase = 'standings' then
    perform trivia.deal(p_room);
  elsif r.phase = 'reveal' then
    update trivia.rooms
       set phase = case when turn >= jsonb_array_length(deck) then 'finished' else 'standings' end,
           closes_at = case when (settings ->> 'auto')::boolean
                            then clock_timestamp() + interval '6 seconds' end
     where id = p_room;
    perform trivia.publish(p_room);
  end if;
end
$$;

-- Everyone who is here and playing has locked in an answer.
create function trivia.all_in(r trivia.rooms) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from trivia.answers a
                  where a.room_id = r.id and a.game = r.game and a.turn = r.turn)
     and not exists (
       select 1 from trivia.players p
        where p.room_id = r.id and p.playing and trivia.is_online(p.last_seen)
          and not exists (select 1 from trivia.answers a
                           where a.room_id = r.id and a.game = r.game and a.turn = r.turn
                             and a.player_id = p.id))
$$;

-- Do whatever is due: close a question, move on by itself, or replace a host who vanished.
-- Any player's request can trigger this, so the game never hangs on one person's phone.
create function trivia.tick(p_room uuid) returns void
language plpgsql set search_path = '' as $$
declare
  r trivia.rooms;
  heir uuid;
begin
  select * into r from trivia.rooms where id = p_room;

  if not exists (select 1 from trivia.players p
                  where p.id = r.host_id and p.last_seen > now() - interval '40 seconds') then
    select p.id into heir from trivia.players p
     where p.room_id = r.id and trivia.is_online(p.last_seen)
     order by p.joined_at limit 1;
    if heir is not null then
      update trivia.rooms set host_id = heir where id = r.id;
      perform trivia.publish(r.id);
    end if;
  end if;

  if r.phase = 'question' and clock_timestamp() >= r.opens_at
     and (clock_timestamp() >= r.closes_at + interval '0.5 seconds' or trivia.all_in(r)) then
    perform trivia.reveal(r.id);
  elsif r.phase in ('reveal', 'standings') and clock_timestamp() >= r.closes_at then
    perform trivia.advance(r.id);
  end if;
end
$$;


-- Who is asking --------------------------------------------------------------------------

-- Every request locks the room before it touches anything else. Requests for one room run
-- one at a time, in the same order, so simultaneous answers can't deadlock or double-score.
create function trivia.whoami(p_code text, p_player uuid, p_secret uuid) returns uuid
language plpgsql set search_path = '' as $$
declare
  room uuid;
begin
  select r.id into room from trivia.rooms r where r.code = upper(trim(p_code)) for update;
  if room is null then
    raise exception 'room_not_found';
  end if;
  update trivia.players set last_seen = now()
   where id = p_player and secret = p_secret and room_id = room;
  if not found then
    raise exception 'not_in_room';
  end if;
  return room;
end
$$;

create function trivia.host_room(p_code text, p_player uuid, p_secret uuid) returns trivia.rooms
language plpgsql set search_path = '' as $$
declare
  r trivia.rooms;
begin
  select * into r from trivia.rooms where id = trivia.whoami(p_code, p_player, p_secret);
  if r.host_id is distinct from p_player then
    raise exception 'host_only';
  end if;
  return r;
end
$$;

create function trivia.add_player(p_room uuid, p_name text, p_creature text, p_playing boolean)
returns trivia.players
language plpgsql set search_path = '' as $$
declare
  base text := left(trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 16);
  final text;
  n integer := 1;
  p trivia.players;
begin
  if base = '' then
    if p_playing then
      raise exception 'name_required';
    end if;
    base := 'Big screen';
  end if;
  final := base;
  while exists (select 1 from trivia.players x where x.room_id = p_room and lower(x.name) = lower(final)) loop
    n := n + 1;
    final := left(base, 13) || ' ' || n;
  end loop;
  insert into trivia.players (room_id, name, creature, playing)
  values (p_room, final,
          case when p_creature ~ '^[a-z-]{2,24}$' then p_creature else 'fish' end,
          p_playing)
  returning * into p;
  return p;
end
$$;


-- The API: the only functions a browser can call -----------------------------------------

create function public.trivia_create(p_name text, p_creature text, p_playing boolean default true)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  letters constant text := 'BCDFGHJKLMNPRSTVWXZ';  -- no vowels, so no accidental words
  new_code text;
  room uuid;
  me trivia.players;
begin
  delete from trivia.rooms where created_at < now() - interval '2 days';

  loop
    select string_agg(substr(letters, 1 + floor(random() * length(letters))::integer, 1), '')
      into new_code from generate_series(1, 4);
    insert into trivia.rooms (code, settings)
    values (new_code, jsonb_build_object(
      'count', 10,
      'seconds', 20,
      'auto', false,
      'categories', (select jsonb_agg(distinct q.category) from trivia.questions q)))
    on conflict (code) do nothing
    returning id into room;
    exit when room is not null;
  end loop;

  me := trivia.add_player(room, p_name, p_creature, coalesce(p_playing, true));
  update trivia.rooms set host_id = me.id where id = room;
  return trivia.reply(room, me.id) || jsonb_build_object('you', me.id, 'secret', me.secret);
end
$$;

create function public.trivia_join(p_code text, p_name text, p_creature text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  room uuid;
  me trivia.players;
begin
  select r.id into room from trivia.rooms r where r.code = upper(trim(p_code)) for update;
  if room is null then
    raise exception 'room_not_found';
  end if;
  if (select count(*) from trivia.players p where p.room_id = room) >= 80 then
    raise exception 'room_full';
  end if;
  me := trivia.add_player(room, p_name, p_creature, true);
  perform trivia.publish(room);
  return trivia.reply(room, me.id) || jsonb_build_object('you', me.id, 'secret', me.secret);
end
$$;

-- Is there a game behind this code? Lets the join screen speak up before anyone types a name.
create function public.trivia_peek(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'code', r.code,
           'phase', r.phase,
           'host', (select p.name from trivia.players p where p.id = r.host_id and p.playing),
           'creatures', (select coalesce(jsonb_agg(p.creature), '[]') from trivia.players p
                          where p.room_id = r.id and p.playing))
    from trivia.rooms r where r.code = upper(trim(p_code))
$$;

-- Every screen calls this on a timer. It doubles as "I'm still here".
create function public.trivia_state(p_code text, p_player uuid, p_secret uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  was_online boolean := exists (select 1 from trivia.players p
                                 where p.id = p_player and trivia.is_online(p.last_seen));
  room uuid := trivia.whoami(p_code, p_player, p_secret);
begin
  perform trivia.tick(room);
  if not was_online then
    perform trivia.publish(room);
  end if;
  return trivia.reply(room, p_player);
end
$$;

create function public.trivia_configure(p_code text, p_player uuid, p_secret uuid, p_settings jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r trivia.rooms := trivia.host_room(p_code, p_player, p_secret);
  wanted jsonb := r.settings || coalesce(p_settings, '{}');
  topics jsonb;
begin
  if r.phase = 'lobby' then
    select jsonb_agg(distinct q.category) into topics
      from trivia.questions q
     where q.category in (select jsonb_array_elements_text(wanted -> 'categories'));
    update trivia.rooms
       set settings = jsonb_build_object(
             'count',      least(greatest((wanted ->> 'count')::integer, 3), 30),
             'seconds',    least(greatest((wanted ->> 'seconds')::integer, 5), 60),
             'auto',       (wanted ->> 'auto')::boolean,
             'categories', coalesce(topics, r.settings -> 'categories'))
     where id = r.id;
    perform trivia.publish(r.id);
  end if;
  return trivia.reply(r.id, p_player);
end
$$;

create function public.trivia_start(p_code text, p_player uuid, p_secret uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r trivia.rooms := trivia.host_room(p_code, p_player, p_secret);
  new_deck jsonb;
begin
  if r.phase <> 'lobby' then
    return trivia.reply(r.id, p_player);
  end if;
  if not exists (select 1 from trivia.players p
                  where p.room_id = r.id and p.playing and trivia.is_online(p.last_seen)) then
    raise exception 'nobody_playing';
  end if;

  -- Go round the chosen categories in turn, using questions this room hasn't had yet first.
  with pool as materialized (
    select q.id, q.category, q.id = any (r.seen) as seen, random() as dice
      from trivia.questions q
     where q.category in (select jsonb_array_elements_text(r.settings -> 'categories'))
  ), ranked as (
    select *, row_number() over (partition by category order by seen, dice) as nth from pool
  ), placed as (
    select id, row_number() over (order by seen, nth, dice) as place from ranked
  )
  select jsonb_agg(jsonb_build_object(
           'id', placed.id,
           'order', (select jsonb_agg(o order by random())
                       from generate_series(1, 4) o where placed.id is not null)
         ) order by placed.place)
    into new_deck
    from placed
   where placed.place <= (r.settings ->> 'count')::integer;

  delete from trivia.players p
   where p.room_id = r.id and p.last_seen < now() - interval '3 minutes';
  update trivia.players set score = 0, streak = 0 where room_id = r.id;
  update trivia.rooms
     set game = game + 1,
         turn = 0,
         deck = new_deck,
         seen = seen || array(select (c ->> 'id')::integer from jsonb_array_elements(new_deck) c)
   where id = r.id;
  perform trivia.deal(r.id);
  return trivia.reply(r.id, p_player);
end
$$;

create function public.trivia_answer(
  p_code text, p_player uuid, p_secret uuid, p_turn integer, p_choice integer
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  room uuid := trivia.whoami(p_code, p_player, p_secret);
  r trivia.rooms;
  me trivia.players;
  full_ms integer;
  took integer;
  is_right boolean;
  people integer;
begin
  select * into r from trivia.rooms where id = room;
  select * into me from trivia.players where id = p_player;

  -- now() is when the request arrived, so waiting for the lock never costs anyone points.
  if r.phase = 'question' and r.turn = p_turn and me.playing
     and now() >= r.opens_at and now() <= r.closes_at + interval '1 second' then
    full_ms := (r.settings ->> 'seconds')::integer * 1000;
    took := least(greatest(extract(epoch from now() - r.opens_at) * 1000, 0), full_ms)::integer;
    is_right := p_choice = (select c.answer from trivia.card(r.deck, r.turn) c);

    -- 500 for being right, up to 500 more for being quick, and 50 per question on a streak.
    insert into trivia.answers (room_id, game, turn, player_id, choice, ms, correct, points)
    values (r.id, r.game, r.turn, me.id, p_choice, took, is_right,
            case when is_right
                 then 500 + round((1 - took::numeric / full_ms) * 50) * 10 + least(me.streak, 4) * 50
                 else 0 end)
    on conflict do nothing;

    if trivia.all_in(r) then
      perform trivia.reveal(r.id);
    else
      -- Supabase's free plan allows 100 live messages a second, so big rooms update in batches.
      select count(*) into people from trivia.players p
       where p.room_id = r.id and trivia.is_online(p.last_seen);
      if clock_timestamp() >= r.sent_at + make_interval(secs => people / 50.0) then
        perform trivia.publish(r.id);
      end if;
    end if;
  end if;
  return trivia.reply(r.id, p_player);
end
$$;

-- The host's "next" button. Phase and turn say what they were looking at, so a double tap
-- can't skip a question.
create function public.trivia_next(
  p_code text, p_player uuid, p_secret uuid, p_phase text, p_turn integer
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r trivia.rooms := trivia.host_room(p_code, p_player, p_secret);
begin
  if r.phase = p_phase and r.turn = p_turn
     and (r.phase <> 'question' or clock_timestamp() >= r.opens_at) then
    perform trivia.advance(r.id);
  end if;
  return trivia.reply(r.id, p_player);
end
$$;

-- Back to the lobby with the same people, ready for another game.
create function public.trivia_again(p_code text, p_player uuid, p_secret uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r trivia.rooms := trivia.host_room(p_code, p_player, p_secret);
begin
  if r.phase = 'finished' then
    update trivia.rooms set phase = 'lobby', turn = 0, closes_at = null where id = r.id;
    perform trivia.publish(r.id);
  end if;
  return trivia.reply(r.id, p_player);
end
$$;

create function public.trivia_remove(p_code text, p_player uuid, p_secret uuid, p_target uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r trivia.rooms := trivia.host_room(p_code, p_player, p_secret);
begin
  if p_target <> p_player then
    delete from trivia.players where id = p_target and room_id = r.id;
    perform trivia.publish(r.id);
  end if;
  return trivia.reply(r.id, p_player);
end
$$;

-- p_for_good = false is sent when a tab closes or reloads. They get a few seconds to come
-- back before anyone stops waiting for their answer.
create function public.trivia_leave(
  p_code text, p_player uuid, p_secret uuid, p_for_good boolean default false
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  room uuid := trivia.whoami(p_code, p_player, p_secret);
  r trivia.rooms;
begin
  select * into r from trivia.rooms where id = room;
  if not p_for_good then
    update trivia.players set last_seen = now() - interval '17 seconds' where id = p_player;
    return;
  end if;
  if r.phase = 'lobby' then
    delete from trivia.players where id = p_player;
  else
    update trivia.players set last_seen = now() - interval '26 seconds' where id = p_player;
  end if;
  perform trivia.publish(room);
end
$$;

-- Once the game is over: every question, the right answer, and who picked what.
create function public.trivia_recap(p_code text, p_player uuid, p_secret uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r trivia.rooms;
begin
  select * into r from trivia.rooms where id = trivia.whoami(p_code, p_player, p_secret);
  if r.phase <> 'finished' then
    return '[]';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'turn', t.turn,
             'category', c.category,
             'prompt', c.prompt,
             'options', c.options,
             'answer', c.answer,
             'fact', c.fact,
             'picks', (select coalesce(jsonb_agg(jsonb_build_object(
                                'player', a.player_id, 'choice', a.choice, 'points', a.points, 'ms', a.ms
                              ) order by a.ms), '[]')
                         from trivia.answers a
                        where a.room_id = r.id and a.game = r.game and a.turn = t.turn)
           ) order by t.turn), '[]')
      from generate_series(1, jsonb_array_length(r.deck)) as t (turn)
      cross join lateral trivia.card(r.deck, t.turn) c);
end
$$;


-- Permissions ----------------------------------------------------------------------------

revoke all on all tables in schema trivia from public, anon, authenticated;
revoke execute on all functions in schema trivia from public, anon, authenticated;

do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'trivia\_%'
  loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end
$$;
