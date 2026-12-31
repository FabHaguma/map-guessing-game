import { useEffect, useRef } from 'react';
import { REGIONS } from '../config/gameConfig';
import useGameStore, { poolFor, sessionKey } from '../store/gameStore';

export default function RegionTabs() {
  const region = useGameStore((s) => s.region);
  const mode = useGameStore((s) => s.mode);
  const difficulty = useGameStore((s) => s.difficulty);
  const sessions = useGameStore((s) => s.sessions);
  const setRegion = useGameStore((s) => s.setRegion);
  const active = useRef(null);

  useEffect(() => {
    const center = () => active.current?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    center();
    document.fonts?.ready.then(center); // the labels change width when the font arrives
  }, [region]);

  return (
    <nav className="regions" aria-label="Region">
      {REGIONS.map(({ id, label }) => {
        const settings = { region: id, mode, difficulty };
        const placed = Object.keys(sessions[sessionKey(settings)]?.results ?? {}).length;
        const total = poolFor(settings).length;
        const current = id === region;
        return (
          <button
            key={id}
            ref={current ? active : null}
            className="region"
            aria-pressed={current}
            onClick={() => { if (!current) setRegion(id); }}
            style={{ '--placed': mode === 'explore' ? 0 : placed / total }}
          >
            {label}
          </button>
        );
      })}
    </nav>
  );
}
