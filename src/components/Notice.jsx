import { useEffect, useState } from 'react';
import useGameStore, { currentSession } from '../store/gameStore';
import { countryById, flagUrl } from '../data/countries';
import borders from '../data/borders';
import { isRevealed } from '../game/session';

const bordersText = (id) => {
  const names = borders[id].map((other) => countryById[other].name);
  if (!names.length) return 'No land borders';
  const shown = names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names;
  return `Borders ${new Intl.ListFormat('en').format(shown)}`;
};

// One line of news over the map: what was just placed, the hint, or the answer.
export default function Notice() {
  const event = useGameStore((s) => s.event);
  const mode = useGameStore((s) => s.mode);
  const session = useGameStore(currentSession);
  const [faded, setFaded] = useState(0);

  useEffect(() => {
    if (event?.type !== 'correct') return;
    const timer = setTimeout(() => setFaded(event.n), 3200);
    return () => clearTimeout(timer);
  }, [event]);

  const playing = mode !== 'explore' && session?.status === 'playing';
  const asked = playing ? countryById[session.active] : null;
  let content = null;

  if (playing && mode === 'find' && isRevealed(session)) {
    content = <p><strong>{asked.name} is highlighted.</strong> Tap it to carry on.</p>;
  } else if (playing && mode === 'find' && session.hinted) {
    content = <p><strong>Capital: {asked.capital}.</strong> {bordersText(asked.id)}.</p>;
  } else if (event?.type === 'correct' && event.n !== faded) {
    const country = countryById[event.id];
    content = (
      <>
        <img src={flagUrl(country.id)} alt="" />
        <p><strong>{country.name}</strong> Capital: {country.capital}</p>
      </>
    );
  }

  return (
    <div className="notice-slot" role="status">
      {content && <div className="notice" key={event?.n ?? 0}>{content}</div>}
      {event?.type === 'wrong' && <span className="sr-only">Wrong, that is {countryById[event.id].name}.</span>}
    </div>
  );
}
