-- Add ten seconds to the default answer window and let players read the category card
-- five seconds longer before the question timer starts.
alter table trivia.rooms alter column settings set default '{"questions":10,"seconds":34}'::jsonb;
update trivia.rooms
   set settings = jsonb_set(settings, '{seconds}', '34'::jsonb)
 where phase = 'lobby' and settings ->> 'seconds' = '24';

create or replace function trivia.deal(p_room uuid) returns void
language plpgsql set search_path = '' as $$
declare
  opens timestamptz := clock_timestamp() + interval '9.5 seconds';
begin
  update trivia.rooms set phase = 'question', turn = turn + 1, opens_at = opens,
         closes_at = opens + make_interval(secs => (settings ->> 'seconds')::integer)
   where id = p_room;
  perform trivia.publish(p_room);
end
$$;
