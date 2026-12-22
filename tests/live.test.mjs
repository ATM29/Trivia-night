// Plays through the same client library the website uses, over a real connection.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { startParty } from '../server/party.mjs';

let party;
const clients = [];
const connect = () => {
  const client = createClient(`http://localhost:${party.port}`, 'local', { auth: { persistSession: false } });
  clients.push(client);
  return client;
};
before(async () => { party = await startParty({ port: 0 }); });
after(async () => { await Promise.all(clients.map((c) => c.removeAllChannels())); party.close(); });

test('everyone in the room hears about changes, and nobody outside it does', async () => {
  const [sara, omar, stranger] = [connect(), connect(), connect()];
  const { data: made } = await sara.rpc('trivia_create', { p_name: 'Sara', p_creature: 'otter' });
  const { data: other } = await stranger.rpc('trivia_create', { p_name: 'Zed', p_creature: 'crab' });
  const code = made.state.code;

  const heard = { sara: [], stranger: [] };
  const follow = (client, room, log) => new Promise((ready) => {
    client.channel(`trivia:${room}`)
      .on('broadcast', { event: 'state' }, ({ payload }) => log.push(payload))
      .subscribe((status) => status === 'SUBSCRIBED' && ready());
  });
  await follow(sara, code, heard.sara);
  await follow(stranger, other.state.code, heard.stranger);

  const { data: joined } = await omar.rpc('trivia_join', { p_code: code, p_name: 'Omar', p_creature: 'crab' });
  assert.equal(joined.state.players.length, 2);
  for (let i = 0; i < 50 && !heard.sara.length; i++) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(heard.sara[0].players.map((p) => p.name), ['Sara', 'Omar']);
  assert.ok(!('secret' in heard.sara[0]) && !JSON.stringify(heard.sara[0]).includes(joined.secret));
  assert.equal(heard.stranger.length, 0);
});

test('errors arrive in words the site can act on', async () => {
  const { error } = await connect().rpc('trivia_join', { p_code: 'NOPE', p_name: 'x', p_creature: 'crab' });
  assert.equal(error.message, 'room_not_found');
});
