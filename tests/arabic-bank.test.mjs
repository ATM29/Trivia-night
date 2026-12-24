import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { openDatabase } from '../server/database.mjs';

test('Arabic question and answer choices cover every non-Egyptian trivia question', async () => {
  const text = fs.readFileSync(new URL('../src/questions.ar.general.ts', import.meta.url), 'utf8');
  const records = new Map();
  for (const line of text.split('\n')) {
    const match = line.match(/^  ("(?:\\.|[^"])*"): (\{.*\}),$/);
    if (match) records.set(JSON.parse(match[1]), JSON.parse(match[2]));
  }
  const db = await openDatabase();
  try {
    const { rows } = await db.query("select category, prompt, options from trivia.questions where category <> 'egyptian' order by category, id");
    assert.equal(rows.length, 144);
    assert.equal(records.size, rows.length, 'Arabic catalogue must include every non-Egyptian question');
    for (const row of rows) {
      const translated = records.get(row.prompt);
      assert.ok(translated, `missing Arabic prompt: ${row.prompt}`);
      assert.match(translated.prompt, /[\u0600-\u06ff]/, `prompt is not Arabic: ${row.prompt}`);
      assert.deepEqual(translated.sourceOptions, row.options, `source option order changed: ${row.prompt}`);
      assert.equal(translated.options.length, 4, `expected four translated choices: ${row.prompt}`);
      assert.ok(translated.options.every((option) => typeof option === 'string' && option.length > 0));
    }
  } finally {
    await db.close();
  }
});

test('Egyptian-culture Arabic translations cover that whole category too', async () => {
  const text = fs.readFileSync(new URL('../src/questions.ar.ts', import.meta.url), 'utf8');
  const translatedPrompts = new Set([...text.matchAll(/^  '(.+)': \{ sourceOptions:/gm)].map((match) => match[1]));
  const db = await openDatabase();
  try {
    const { rows } = await db.query("select prompt from trivia.questions where category = 'egyptian'");
    assert.equal(rows.length, 18);
    assert.equal(translatedPrompts.size, rows.length);
    for (const { prompt } of rows) assert.ok(translatedPrompts.has(prompt), `missing Arabic Egyptian prompt: ${prompt}`);
  } finally {
    await db.close();
  }
});
