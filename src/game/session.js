// The rules of the game, as plain functions over plain data. Nothing here touches React,
// the map or storage, so the rules can be tested on their own (see session.test.js).
import { MAX_MISTAKES, POINTS_LEFT, STREAK_FOR_DOUBLE } from '../config/gameConfig.js';

export function shuffle(items, random = Math.random) {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// Splits into even rounds of about `size`, so nobody ends on a round of one country.
export function splitIntoRounds(ids, size) {
  const count = Math.max(1, Math.round(ids.length / size));
  return Array.from({ length: count }, (_, i) =>
    ids.slice(Math.round((i * ids.length) / count), Math.round(((i + 1) * ids.length) / count)));
}

const freshRound = (session, roundIndex) => ({
  ...session,
  roundIndex,
  status: 'playing',
  active: session.rounds[roundIndex][0],
  mistakes: {},
  hinted: false,
  roundStart: { score: session.score, streak: session.streak },
});

export function createSession(ids, { size, points }, random = Math.random) {
  return freshRound({
    rounds: splitIntoRounds(shuffle(ids, random), size),
    points,
    score: 0,
    streak: 0,
    results: {}, // country ID -> mistakes made before it was found (MAX_MISTAKES = shown)
  }, 0);
}

export const roundIds = (session) => session.rounds[session.roundIndex];
export const remainingIds = (session) => roundIds(session).filter((id) => !(id in session.results));
export const mistakesOn = (session, id) => session.mistakes[id] ?? 0;
export const isRevealed = (session) => mistakesOn(session, session.active) >= MAX_MISTAKES;

export function select(session, id) {
  if (session.status !== 'playing' || id === session.active || !remainingIds(session).includes(id)) return session;
  return { ...session, active: id, hinted: false };
}

const withMistake = (session) => ({
  ...session,
  streak: 0,
  mistakes: { ...session.mistakes, [session.active]: Math.min(MAX_MISTAKES, mistakesOn(session, session.active) + 1) },
});

// A hint costs the same as a wrong guess, but can never be the mistake that gives it away.
export const canHint = (session) =>
  session.status === 'playing' && !session.hinted && mistakesOn(session, session.active) < MAX_MISTAKES - 1;

export const hint = (session) => (canHint(session) ? { ...withMistake(session), hinted: true } : session);

/** Returns { session, correct, points }. `correct` is null when the guess was ignored. */
export function guess(session, id) {
  if (session.status !== 'playing' || id in session.results) return { session, correct: null, points: 0 };
  const { active } = session;

  if (id !== active) {
    // Once the answer has been shown, stray taps are not worth punishing.
    if (isRevealed(session)) return { session, correct: null, points: 0 };
    return { session: withMistake(session), correct: false, points: 0 };
  }

  const mistakes = mistakesOn(session, active);
  const streak = mistakes === 0 ? session.streak + 1 : 0;
  const double = streak >= STREAK_FOR_DOUBLE ? 2 : 1;
  const points = Math.ceil(session.points * POINTS_LEFT[mistakes]) * double;
  const results = { ...session.results, [active]: mistakes };

  // Carry on from where the player is in the list, wrapping round to anything skipped.
  const ids = roundIds(session);
  const start = ids.indexOf(active);
  const next = [...ids.slice(start + 1), ...ids.slice(0, start)].find((other) => !(other in results));
  const isLastRound = session.roundIndex === session.rounds.length - 1;

  return {
    session: {
      ...session,
      results,
      streak,
      score: session.score + points,
      active: next ?? null,
      hinted: false,
      status: next ? 'playing' : isLastRound ? 'complete' : 'roundOver',
    },
    correct: true,
    points,
  };
}

export const nextRound = (session) =>
  (session.status === 'roundOver' ? freshRound(session, session.roundIndex + 1) : session);

// Replaying a round hands back the points it earned, so it cannot be farmed for score.
export function retryRound(session) {
  const results = { ...session.results };
  for (const id of roundIds(session)) delete results[id];
  return freshRound({ ...session, results, score: session.roundStart.score, streak: session.roundStart.streak }, session.roundIndex);
}

export function roundSummary(session) {
  const ids = roundIds(session);
  const firstTry = ids.filter((id) => session.results[id] === 0).length;
  const share = ids.reduce((sum, id) => sum + (POINTS_LEFT[session.results[id]] ?? 0), 0) / ids.length;
  return {
    firstTry,
    total: ids.length,
    points: session.score - session.roundStart.score,
    stars: share >= 0.9 ? 3 : share >= 0.6 ? 2 : 1,
    review: ids.filter((id) => session.results[id] > 0),
  };
}

// Wrong answers for "Name it": neighbours first because they are the tempting ones, then
// others from the same region.
export function answerChoices(id, { borders, sameRegion }, random = Math.random) {
  const others = [...new Set([...shuffle(borders, random), ...shuffle(sameRegion, random)])].filter((other) => other !== id);
  return shuffle([id, ...others.slice(0, 3)], random);
}
