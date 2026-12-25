import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase } from '../server/database.mjs';

test('auto-play gives the answer reveal and standings extra breathing room without extending the answer clock', async () => {
  const db = await openDatabase();
  try {
    const { rows } = await db.query(`
      select pg_get_functiondef('trivia.deal(uuid)'::regprocedure) as deal,
             (select column_default from information_schema.columns where table_schema = 'trivia' and table_name = 'rooms' and column_name = 'settings') as default_settings,
             pg_get_functiondef('trivia.reveal(uuid)'::regprocedure) as reveal,
             pg_get_functiondef('trivia.advance(uuid)'::regprocedure) as advance
    `);
    assert.match(rows[0].deal, /interval '9\.5 seconds'/, 'give players five more seconds to read the category before the question timer starts');
    assert.match(rows[0].default_settings, /34/, 'the default question timer should be ten seconds longer');
    assert.match(rows[0].reveal, /interval '17 seconds'/, 'give players four extra seconds to see the answer');
    assert.match(rows[0].advance, /interval '12 seconds'/, 'give standings four extra seconds before the next question');
  } finally {
    await db.close();
  }
});
