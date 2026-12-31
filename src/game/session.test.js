import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DIFFICULTIES, REGIONS } from '../config/gameConfig.js';
import { COUNTRIES, inRegion } from '../data/countries.js';
import {
  answerChoices, canHint, createSession, guess, hint, isRevealed, nextRound,
  remainingIds, retryRound, roundIds, roundSummary, select, splitIntoRounds,
} from './session.js';

const start = (count = 6, size = 6) =>
  createSession(Array.from({ length: count }, (_, i) => `c${i}`), { size, points: 20 });
const right = (session) => guess(session, session.active);
const wrong = (session) => guess(session, 'nowhere');
const finishRound = (session) => {
  while (session.status === 'playing') session = right(session).session;
  return session;
};

test('rounds are even and lose nobody', () => {
  const ids = Array.from({ length: 16 }, (_, i) => i);
  assert.deepEqual(splitIntoRounds(ids, 15).map((r) => r.length), [16]);
  assert.deepEqual(splitIntoRounds(ids, 6).map((r) => r.length), [5, 6, 5]);
  assert.deepEqual(splitIntoRounds(ids, 6).flat(), ids);
  assert.deepEqual(splitIntoRounds([1, 2, 3], 6), [[1, 2, 3]]);
});

test('each mistake cuts the points, and the third shows the answer', () => {
  const expected = [20, 10, 5, 0];
  expected.forEach((points, mistakes) => {
    let session = start();
    for (let i = 0; i < mistakes; i++) session = wrong(session).session;
    assert.equal(isRevealed(session), mistakes === 3);
    assert.equal(right(session).points, points);
  });
});

test('taps after the answer is shown are ignored', () => {
  let session = start();
  for (let i = 0; i < 3; i++) session = wrong(session).session;
  assert.equal(wrong(session).correct, null);
  assert.equal(wrong(session).session, session);
});

test('three first tries in a row double the points; a mistake ends the streak', () => {
  let session = start();
  const points = [];
  for (let i = 0; i < 4; i++) {
    const turn = right(session);
    points.push(turn.points);
    session = turn.session;
  }
  assert.deepEqual(points, [20, 20, 40, 40]);
  session = wrong(session).session;
  assert.equal(session.streak, 0);
  assert.equal(right(session).points, 10);
});

test('a hint costs one mistake, once per country, and never gives the answer away', () => {
  let session = hint(start());
  assert.equal(canHint(session), false);
  assert.equal(hint(session), session);
  assert.equal(right(session).points, 10);
  session = wrong(wrong(start()).session).session;
  assert.equal(canHint(session), false);
});

test('already placed countries cannot be guessed or selected again', () => {
  const first = start();
  const { session } = right(first);
  assert.equal(guess(session, first.active).correct, null);
  assert.equal(select(session, first.active), session);
});

test('skipped countries come back round before the round ends', () => {
  let session = start(3);
  const ids = roundIds(session);
  session = select(session, ids[2]);
  session = right(session).session;
  assert.equal(session.active, ids[0]);
  assert.deepEqual(remainingIds(session), [ids[0], ids[1]]);
  assert.equal(finishRound(session).status, 'complete');
});

test('retrying a round gives its points back', () => {
  let session = nextRound(finishRound(start(12)));
  const before = session.score;
  for (let i = 0; i < 3; i++) {
    session = finishRound(session);
    assert.ok(session.score > before);
    session = retryRound(session);
    assert.equal(session.score, before);
    assert.equal(remainingIds(session).length, 6);
  }
});

test('the summary grades the round and lists what to review', () => {
  assert.deepEqual(roundSummary(finishRound(start(6))), { firstTry: 6, total: 6, points: 200, stars: 3, review: [] });
  let session = start(2);
  const missed = session.active;
  for (let i = 0; i < 3; i++) session = wrong(session).session;
  const summary = roundSummary(finishRound(session));
  assert.deepEqual([summary.firstTry, summary.stars, summary.review], [1, 1, [missed]]);
});

test('answer choices are four different countries including the right one', () => {
  for (let i = 0; i < 50; i++) {
    const choices = answerChoices('a', { borders: ['b', 'c'], sameRegion: ['a', 'b', 'c', 'd', 'e'] });
    assert.equal(new Set(choices).size, 4);
    assert.ok(choices.includes('a') && choices.includes('b') && choices.includes('c'));
  }
});

test('every region can be finished on every difficulty, using only countries on the map', () => {
  for (const detail of ['low', 'high']) {
    const map = JSON.parse(fs.readFileSync(new URL(`../../public/map/world-${detail}.json`, import.meta.url), 'utf8'));
    const shapes = new Map(map.objects.countries.geometries.map((g) => [g.properties.id, g]));
    for (const region of REGIONS) {
      for (const difficulty of DIFFICULTIES) {
        const ids = COUNTRIES.filter((c) => inRegion(c, region.id) && c.tier <= difficulty.tier).map((c) => c.id);
        assert.ok(ids.length >= 3, `${region.id} ${difficulty.id}`);
        for (const id of ids) assert.ok(shapes.get(id)?.arcs.length, `${id} is missing from world-${detail}`);
        let session = createSession(ids, { size: difficulty.round, points: difficulty.points });
        while (session.status !== 'complete') session = nextRound(finishRound(session));
        assert.equal(Object.keys(session.results).length, ids.length);
      }
    }
  }
});

test('every country has a flag', () => {
  for (const { id } of COUNTRIES) assert.ok(fs.existsSync(new URL(`../../public/flags/${id}.svg`, import.meta.url)), id);
});
