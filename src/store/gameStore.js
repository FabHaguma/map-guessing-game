import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DIFFICULTIES, GAME_STORAGE_KEY, MODES, REGIONS, difficultyById, regionById } from '../config/gameConfig';
import borders from '../data/borders';
import { COUNTRIES, countryById, inRegion } from '../data/countries';
import * as rules from '../game/session';
import { play } from '../game/sounds';

// Every region, mode and difficulty keeps its own game, so switching never loses progress.
export const sessionKey = ({ region, mode, difficulty }) => `${region}/${mode}/${difficulty}`;

export const poolFor = ({ region, difficulty }) =>
  COUNTRIES.filter((c) => inRegion(c, region) && c.tier <= difficultyById[difficulty].tier).map((c) => c.id);

const newSession = (state) => {
  const { round, points } = difficultyById[state.difficulty];
  return rules.createSession(poolFor(state), { size: round, points });
};

// "Name it" needs four answers to choose from, drawn once per country asked.
function withChoices(session, { mode, region }) {
  if (mode !== 'name' || !session.active || session.quiz?.id === session.active) return session;
  const id = session.active;
  const sameRegion = COUNTRIES.filter((c) => c.region === countryById[id].region).map((c) => c.id);
  const near = borders[id].filter((other) => inRegion(countryById[other], region));
  return { ...session, quiz: { id, options: rules.answerChoices(id, { borders: near, sameRegion }), struck: [] } };
}

export const currentSession = (state) => state.sessions[sessionKey(state)];

const useGameStore = create(persist((set, get) => {
  // Makes sure there is a game for the chosen settings, then applies `change` to it.
  const update = (change = (s) => s, extra = {}) => {
    const state = { ...get(), ...extra };
    if (state.mode === 'explore') return set(extra);
    const key = sessionKey(state);
    const session = withChoices(change(state.sessions[key] ?? newSession(state)), state);
    set({ ...extra, sessions: { ...state.sessions, [key]: session } });
  };

  const announce = (event) => set((state) => ({ event: { ...event, n: (state.event?.n ?? 0) + 1 } }));
  const sound = (name) => { if (get().sound) play(name); };

  const answer = (id, point) => {
    const state = get();
    const before = currentSession(state);
    const { session, correct, points } = rules.guess(before, id);
    if (correct === null) return;
    if (correct) {
      const key = sessionKey(state);
      update(() => session, { best: { ...state.best, [key]: Math.max(state.best[key] ?? 0, session.score) } });
      sound('correct');
      if (session.status !== 'playing') sound('round');
      announce({ type: 'correct', id, point, points });
    } else {
      update(() => (session.quiz ? { ...session, quiz: { ...session.quiz, struck: [...session.quiz.struck, id] } } : session));
      sound('wrong');
      navigator.vibrate?.(60);
      announce({ type: 'wrong', id, point });
    }
  };

  return {
    region: 'world',
    mode: 'find',
    difficulty: 'easy',
    sound: true,
    sessions: {},
    best: {},
    event: null, // the last thing that happened, for the map and the messages to react to
    explored: null,

    start: () => update(),
    setRegion: (region) => update(undefined, { region, explored: null, event: null }),
    setMode: (mode) => update(undefined, { mode, explored: null, event: null }),
    setDifficulty: (difficulty) => update(undefined, { difficulty, event: null }),
    toggleSound: () => set((state) => ({ sound: !state.sound })),

    tapCountry: (id, point) => {
      const { mode } = get();
      if (mode === 'explore') {
        if (countryById[id]) set({ explored: id });
        else announce({ type: 'territory', id, point });
      } else if (mode === 'find') {
        // Territories are on the map but never asked for, so tapping one is not a mistake.
        if (countryById[id]) answer(id, point);
        else announce({ type: 'territory', id, point });
      }
    },
    choose: (id) => answer(id, null),
    explore: (id) => set({ explored: id }),
    select: (id) => update((session) => rules.select(session, id)),
    hint: () => update(rules.hint),
    nextRound: () => update(rules.nextRound, { event: null }),
    retryRound: () => update((session) => ({ ...rules.retryRound(session), quiz: null }), { event: null }),
    restart: () => update(() => newSession(get()), { event: null }),
  };
}, {
  name: GAME_STORAGE_KEY,
  partialize: ({ region, mode, difficulty, sound, sessions, best }) => ({ region, mode, difficulty, sound, sessions, best }),
  // Saved games can outlive a change to the country list or the settings; drop any that no longer fit.
  merge: (saved, initial) => {
    const state = { ...initial, ...saved };
    if (!regionById[state.region]) state.region = REGIONS[0].id;
    if (!MODES.some((m) => m.id === state.mode)) state.mode = MODES[0].id;
    if (!difficultyById[state.difficulty]) state.difficulty = DIFFICULTIES[0].id;
    state.sessions = Object.fromEntries(Object.entries(state.sessions ?? {}).filter(([, session]) =>
      session?.rounds?.length && session.rounds.flat().every((id) => countryById[id])));
    return state;
  },
}));

export default useGameStore;
