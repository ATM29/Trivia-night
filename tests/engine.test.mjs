import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, rpc } from '../server/database.mjs';

let db;
before(async () => { db = await openDatabase(); });

// A tiny player: remembers who they are so tests read like a game.
const as = (code, { you, secret }) => {
  const id = { p_code: code, p_player: you, p_secret: secret };
  const call = (fn, extra) => rpc(db, `trivia_${fn}`, { ...id, ...extra });
  return {
    id: you,
    state: async () => (await call('state')).state,
    raw: () => call('state'),
    configure: (settings) => call('configure', { p_settings: settings }),
    start: () => call('start'),
    answer: (turn, choice) => call('answer', { p_turn: turn, p_choice: choice }),
    next: (phase, turn) => call('next', { p_phase: phase, p_turn: turn }),
    again: () => call('again'),
    remove: (target) => call('remove', { p_target: target }),
    leave: (forGood = false) => call('leave', { p_for_good: forGood }),
    recap: () => call('recap'),
  };
};
async function party(names, { host = {} } = {}) {
  const made = await rpc(db, 'trivia_create', { p_name: names[0], p_creature: 'otter', ...host });
  const code = made.state.code;
  const players = [as(code, made)];
  for (const name of names.slice(1)) {
    players.push(as(code, await rpc(db, 'trivia_join', { p_code: code, p_name: name, p_creature: 'crab' })));
  }
  return { code, players };
}
// Pretend `seconds` have passed since the question opened.
const openedAgo = (code, seconds) => db.query(
  `update trivia.rooms set closes_at = closes_at - (opens_at - (now() - make_interval(secs => $2))),
                           opens_at = now() - make_interval(secs => $2) where code = $1`, [code, seconds]);
const rightChoice = async (code) => (await db.query(
  'select c.answer from trivia.rooms r, trivia.card(r.deck, r.turn) c where r.code = $1', [code])).rows[0].answer;
const wentQuiet = (id, seconds) => db.query(
  'update trivia.players set last_seen = now() - make_interval(secs => $2) where id = $1', [id, seconds]);

test('the question bank is complete and well formed', async () => {
  const { rows } = await db.query('select * from trivia.questions');
  assert.equal(rows.length, 162);
  assert.equal(rows.filter((q) => q.category === 'egyptian').length, 18);
  for (const q of rows) {
    assert.equal(new Set(q.options.map((o) => o.toLowerCase())).size, 4, `duplicate option in: ${q.prompt}`);
    assert.ok(q.options.every((o) => o.length <= 34), `option too long for a phone: ${q.prompt}`);
    assert.ok(q.prompt.length <= 100, `question too long for a phone: ${q.prompt}`);
    assert.ok(q.fact.length <= 110, `fact too long for a phone: ${q.fact}`);
  }
});

test('the answer stays secret until the reveal, then everyone sees who picked what', async () => {
  const { code, players: [sara, omar, lily] } = await party(['Sara', 'Omar', 'Lily']);
  await sara.start();
  let state = await omar.state();
  assert.equal(state.phase, 'question');
  for (const key of ['answer', 'fact', 'picks']) assert.ok(!(key in state.round), `${key} leaked early`);

  await openedAgo(code, 5);
  const right = await rightChoice(code);
  const wrong = (right + 1) % 4;
  await sara.answer(1, right);
  const omarsView = await omar.answer(1, wrong);
  assert.equal(omarsView.choice, wrong, 'you can see your own pick');
  assert.equal(omarsView.state.phase, 'question', 'still waiting for Lily');
  assert.deepEqual(omarsView.state.players.map((p) => p.answered), [true, true, false]);
  assert.ok(omarsView.state.players.every((p) => p.score === 0), 'scores must not give the answer away');

  await lily.answer(1, right);
  state = await omar.state();
  assert.equal(state.phase, 'reveal', 'the last answer ends the question');
  assert.equal(state.round.answer, right);
  assert.deepEqual(new Map(state.round.picks.map((p) => [p.player, p.choice])),
    new Map([[sara.id, right], [omar.id, wrong], [lily.id, right]]));
  const score = Object.fromEntries(state.players.map((p) => [p.name, p.score]));
  assert.equal(score.Omar, 0);
  assert.ok(score.Sara > 500 && score.Sara <= 1000);
});

test('faster answers and streaks are worth more', async () => {
  const { code, players: [sara, omar] } = await party(['Sara', 'Omar']);
  await sara.start();
  await openedAgo(code, 0);
  await sara.answer(1, await rightChoice(code));
  await openedAgo(code, 10);
  let { state } = await omar.answer(1, await rightChoice(code));
  const points = (id) => state.round.picks.find((p) => p.player === id).points;
  assert.ok(points(sara.id) >= 990, `instant answer scored ${points(sara.id)}`);
  assert.ok(Math.abs(points(omar.id) - 750) <= 10, `half-time answer scored ${points(omar.id)}`);

  await sara.next('reveal', 1);
  await sara.next('standings', 1);
  await openedAgo(code, 10);
  const right = await rightChoice(code);
  await sara.answer(2, right);
  ({ state } = await omar.answer(2, (right + 2) % 4));
  assert.ok(Math.abs(points(sara.id) - 800) <= 10, 'second in a row earns 50 extra');
  assert.deepEqual(state.players.map((p) => p.streak), [2, 0]);
});

test('answers only count once, on time, and for the current question', async () => {
  const { code, players: [sara, omar] } = await party(['Sara', 'Omar']);
  await sara.start();
  assert.equal((await omar.answer(1, 0)).choice, null, 'before the question opens');
  await openedAgo(code, 2);
  assert.equal((await omar.answer(2, 0)).choice, null, 'for a question that has not come up');
  await omar.answer(1, 3);
  assert.equal((await omar.answer(1, 1)).choice, 3, 'the first answer is final');
  await openedAgo(code, 25);
  assert.equal((await sara.answer(1, 0)).choice, null, 'after time is up');
});

test('time running out ends the question even if nobody answers', async () => {
  const { code, players: [sara, omar] } = await party(['Sara', 'Omar']);
  await sara.start();
  await openedAgo(code, 21);
  const state = await omar.state();
  assert.equal(state.phase, 'reveal');
  assert.deepEqual(state.round.picks, []);
});

test('someone who wandered off does not hold everyone up', async () => {
  const { code, players: [sara, omar, lily] } = await party(['Sara', 'Omar', 'Lily']);
  await sara.start();
  await openedAgo(code, 3);
  await wentQuiet(lily.id, 30);
  await sara.answer(1, 0);
  assert.equal((await omar.answer(1, 0)).state.phase, 'reveal');
});

test('reloading the page does not end the question without you', async () => {
  const { code, players: [sara, omar] } = await party(['Sara', 'Omar']);
  await sara.start();
  await openedAgo(code, 3);
  await omar.leave();
  assert.equal((await sara.answer(1, 0)).state.phase, 'question', 'Omar has a few seconds to come back');
  await db.query("update trivia.players set last_seen = last_seen - interval '9 seconds' where id = $1", [omar.id]);
  assert.equal((await sara.state()).phase, 'reveal', 'but the game does not wait forever');
});

test('a double tap on next cannot skip a question, and only the host can press it', async () => {
  const { code, players: [sara, omar] } = await party(['Sara', 'Omar']);
  await sara.start();
  await openedAgo(code, 21);
  await sara.state();
  await assert.rejects(omar.next('reveal', 1), /host_only/);
  await sara.next('reveal', 1);
  assert.equal((await sara.next('reveal', 1)).state.phase, 'standings');
  await sara.next('standings', 1);
  const { state } = await sara.next('standings', 1);
  assert.equal(state.phase, 'question');
  assert.equal(state.round.turn, 2);
});

test('the game can run itself', async () => {
  const { code, players: [sara, omar] } = await party(['Sara', 'Omar']);
  await sara.configure({ auto: true, count: 3 });
  await sara.start();
  const skip = () => db.query("update trivia.rooms set opens_at = opens_at - interval '1 minute', closes_at = closes_at - interval '1 minute' where code = $1", [code]);
  const seen = [];
  for (let i = 0; i < 12 && seen.at(-1) !== 'finished'; i++) { await skip(); seen.push((await omar.state()).phase); }
  assert.deepEqual(seen, ['reveal', 'standings', 'question', 'reveal', 'standings', 'question', 'reveal', 'finished']);
});

test('if the host disappears, someone else can run the game', async () => {
  const { players: [sara, omar, lily] } = await party(['Sara', 'Omar', 'Lily']);
  await wentQuiet(sara.id, 30);
  assert.equal((await omar.state()).hostId, sara.id, 'a quick refresh does not lose the job');
  await wentQuiet(sara.id, 60);
  assert.equal((await lily.state()).hostId, omar.id);
});

test('nobody can act for someone else', async () => {
  const { code, players: [, omar] } = await party(['Sara', 'Omar']);
  const forged = as(code, { you: omar.id, secret: '00000000-0000-0000-0000-000000000000' });
  await assert.rejects(forged.state(), /not_in_room/);
  await assert.rejects(rpc(db, 'trivia_join', { p_code: 'NOPE', p_name: 'x', p_creature: 'crab' }), /room_not_found/);
  assert.equal(await rpc(db, 'trivia_peek', { p_code: 'NOPE' }), null);
  const found = await rpc(db, 'trivia_peek', { p_code: code.toLowerCase() });
  assert.deepEqual(found, { code, phase: 'lobby', host: 'Sara', creatures: ['otter', 'crab'] });
});

test('a big screen can host without playing', async () => {
  const { code, players: [screen, omar] } = await party(['', 'Omar'], { host: { p_playing: false } });
  await screen.start();
  await openedAgo(code, 2);
  assert.equal((await screen.answer(1, 0)).choice, null);
  assert.equal((await omar.answer(1, 0)).state.phase, 'reveal', 'only waits for real players');
});

test('names are tidied and kept apart', async () => {
  const { code, players: [sara] } = await party(['  Sara   Ali ', 'sara ali', 'A name that is far too long']);
  assert.deepEqual((await sara.state()).players.map((p) => p.name), ['Sara Ali', 'sara ali 2', 'A name that is f']);
  await assert.rejects(rpc(db, 'trivia_join', { p_code: code, p_name: '   ', p_creature: 'crab' }), /name_required/);
});

test('the host can remove a player, and people can leave the lobby', async () => {
  const { players: [sara, omar, lily] } = await party(['Sara', 'Omar', 'Lily']);
  await sara.remove(omar.id);
  await assert.rejects(omar.state(), /not_in_room/);
  await lily.leave(true);
  assert.deepEqual((await sara.state()).players.map((p) => p.name), ['Sara']);
});

test('a full game ends with a recap, and playing again brings new questions', async () => {
  const { code, players: [sara, omar] } = await party(['Sara', 'Omar']);
  await sara.configure({ count: 5, categories: ['disney', 'marvel', 'nonsense'] });
  const prompts = [];
  for (let game = 1; game <= 2; game++) {
    await sara.start();
    for (let turn = 1; turn <= 5; turn++) {
      await openedAgo(code, 4);
      await sara.answer(turn, await rightChoice(code));
      const { state } = await omar.answer(turn, 0);
      assert.ok(['disney', 'marvel'].includes(state.round.category));
      assert.deepEqual(await sara.recap(), [], 'no peeking at the recap mid-game');
      await sara.next('reveal', turn);
      if (turn < 5) await sara.next('standings', turn);
    }
    const state = await omar.state();
    assert.equal(state.phase, 'finished');
    assert.ok(state.players[0].score > 2500);
    const recap = await omar.recap();
    assert.equal(recap.length, 5);
    assert.ok(recap.every((q) => q.picks.length === 2 && q.options.length === 4 && q.fact));
    prompts.push(...recap.map((q) => q.prompt));
    await sara.again();
    assert.equal((await omar.state()).phase, 'lobby');
  }
  assert.equal(new Set(prompts).size, 10, 'no question comes up twice');
});

test('the correct answer lands in every position', async () => {
  const { code, players: [sara] } = await party(['Sara']);
  await sara.configure({ count: 30 });
  await sara.start();
  const { rows } = await db.query(
    'select distinct c.answer from trivia.rooms r, generate_series(1, 30) t, trivia.card(r.deck, t) c where r.code = $1', [code]);
  assert.equal(rows.length, 4);
});
