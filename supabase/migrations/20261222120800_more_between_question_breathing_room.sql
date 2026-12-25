-- Keep the existing question clock intact, but let the answer and standings moments breathe.
create or replace function trivia.reveal(p_room uuid) returns void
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
                          then clock_timestamp() + interval '17 seconds' end
   where id = p_room;
  perform trivia.publish(p_room);
end
$$;
create or replace function trivia.advance(p_room uuid) returns void
language plpgsql set search_path = '' as $$
declare r trivia.rooms;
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
                            then clock_timestamp() + interval '12 seconds' end
     where id = p_room;
    perform trivia.publish(p_room);
  end if;
end
$$;
