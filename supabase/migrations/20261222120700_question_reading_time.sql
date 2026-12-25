-- Let players read the question and choices briefly before the answer timer begins.
create or replace function trivia.deal(p_room uuid) returns void
language plpgsql set search_path = '' as $$
declare
  opens timestamptz := clock_timestamp() + interval '4.5 seconds'; -- card rises, then a short read before the timer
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
