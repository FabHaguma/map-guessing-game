import useGameStore, { currentSession } from '../store/gameStore';
import { STREAK_FOR_DOUBLE } from '../config/gameConfig';
import Icon from './Icon';

export default function TopBar() {
  const session = useGameStore(currentSession);
  const mode = useGameStore((s) => s.mode);
  const sound = useGameStore((s) => s.sound);
  const toggleSound = useGameStore((s) => s.toggleSound);
  const streak = session?.streak ?? 0;

  return (
    <header className="topbar">
      <h1>Map Guessing Game</h1>
      {mode !== 'explore' && session && (
        <p className="score">
          {/* The next first try completes the streak, so say so before it is played. */}
          {session.status === 'playing' && streak >= STREAK_FOR_DOUBLE - 1 && <span className="streak">2×<span> points</span></span>}
          <span className="score-label">Score</span>
          <strong key={session.score}>{session.score}</strong>
        </p>
      )}
      <button className="icon-button" onClick={toggleSound} aria-pressed={sound} aria-label="Sound">
        <Icon name={sound ? 'sound' : 'muted'} />
      </button>
    </header>
  );
}
