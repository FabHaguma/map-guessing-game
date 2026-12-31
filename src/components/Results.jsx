import useGameStore, { sessionKey } from '../store/gameStore';
import { countryById, flagUrl } from '../data/countries';
import { regionById } from '../config/gameConfig';
import { roundSummary } from '../game/session';
import { Star } from './Icon';

export default function Results({ session, mapRef }) {
  const nextRound = useGameStore((s) => s.nextRound);
  const retryRound = useGameStore((s) => s.retryRound);
  const restart = useGameStore((s) => s.restart);
  const region = useGameStore((s) => s.region);
  const best = useGameStore((s) => s.best[sessionKey(s)]);
  const { firstTry, total, points, stars, review } = roundSummary(session);
  const complete = session.status === 'complete';

  return (
    <div className="results">
      <div className="stars" role="img" aria-label={`${stars} of 3 stars`}>
        {[1, 2, 3].map((n) => <Star key={n} on={n <= stars} />)}
      </div>
      <h2>{complete ? `${regionById[region].label} complete` : `Round ${session.roundIndex + 1} complete`}</h2>
      <p>
        {firstTry} of {total} on the first try, +{points} points.
        {complete && ` Final score ${session.score}, best ${best}.`}
      </p>
      {review.length > 0 && (
        <>
          <h3>Look at these again</h3>
          <ul className="chips">
            {review.map((id) => (
              <li key={id}>
                <button className="chip" onClick={() => mapRef.current?.showCountry(id)}><img src={flagUrl(id)} alt="" />{countryById[id].name}</button>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="actions">
        <button className="button primary" onClick={complete ? restart : nextRound}>{complete ? 'Play again' : 'Next round'}</button>
        <button className="button" onClick={retryRound}>Retry round</button>
      </div>
    </div>
  );
}
