import { DIFFICULTIES, MODES } from '../config/gameConfig';
import useGameStore, { currentSession } from '../store/gameStore';
import { countryById, flagUrl } from '../data/countries';
import { canHint, remainingIds, roundIds } from '../game/session';
import CountryChips from './CountryChips';
import Explore from './Explore';
import Results from './Results';

function Settings() {
  const { mode, difficulty, setMode, setDifficulty } = useGameStore();
  return (
    <div className="settings">
      <div className="modes" role="group" aria-label="Game mode">
        {MODES.map(({ id, label }) => (
          <button key={id} aria-pressed={id === mode} onClick={() => { if (id !== mode) setMode(id); }}>{label}</button>
        ))}
      </div>
      {mode !== 'explore' && (
        <select aria-label="Difficulty" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
          {DIFFICULTIES.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select>
      )}
    </div>
  );
}

function FindIt({ session, mapRef }) {
  const hint = useGameStore((s) => s.hint);
  const country = countryById[session.active];
  return (
    <>
      <div className="prompt">
        <img className="flag" src={flagUrl(country.id)} alt="" />
        <h2 key={country.id}><span>Find</span> {country.name}</h2>
        <button className="button" onClick={hint} disabled={!canHint(session)}>Hint</button>
      </div>
      <CountryChips ids={remainingIds(session)} active={session.active} mapRef={mapRef} />
    </>
  );
}

function NameIt({ session }) {
  const choose = useGameStore((s) => s.choose);
  const { options, struck } = session.quiz;
  return (
    <>
      <div className="prompt"><h2>Which country is highlighted?</h2></div>
      <div className="answers">
        {options.map((id) => (
          <button key={`${session.active}-${id}`} className="answer" disabled={struck.includes(id)} onClick={() => choose(id)}>
            {countryById[id].name}
          </button>
        ))}
      </div>
    </>
  );
}

function Progress({ session }) {
  const restart = useGameStore((s) => s.restart);
  const total = roundIds(session).length;
  const done = total - remainingIds(session).length;
  const started = Object.keys(session.results).length > 0;
  return (
    <div className="progress">
      <p>
        Round {session.roundIndex + 1} of {session.rounds.length}
        <span className="pips" role="img" aria-label={`${done} of ${total} done`}>
          {roundIds(session).map((id) => <i key={id} data-mistakes={session.results[id]} />)}
        </span>
      </p>
      {started && (
        <button className="link" onClick={() => { if (window.confirm('Start this region over? Its score and progress will be cleared.')) restart(); }}>
          Start over
        </button>
      )}
    </div>
  );
}

export default function GamePanel({ mapRef }) {
  const mode = useGameStore((s) => s.mode);
  const session = useGameStore(currentSession);

  let body = null;
  if (mode === 'explore') body = <Explore />;
  else if (session?.status === 'playing') {
    body = (
      <>
        {mode === 'find' ? <FindIt session={session} mapRef={mapRef} /> : <NameIt session={session} />}
        <Progress session={session} />
      </>
    );
  } else if (session) body = <Results session={session} mapRef={mapRef} />;

  return <><Settings />{body}</>;
}
