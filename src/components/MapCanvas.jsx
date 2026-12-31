import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import useGameStore, { currentSession, poolFor } from '../store/gameStore';
import { isRevealed } from '../game/session';
import AtlasMap from '../map/AtlasMap';

const load = async (detail) => {
  const response = await fetch(`${import.meta.env.BASE_URL}map/world-${detail}.json`);
  if (!response.ok) throw new Error(`Map request failed with status ${response.status}`);
  return response.json();
};

export default function MapCanvas({ mapRef }) {
  const canvasRef = useRef(null);
  const [status, setStatus] = useState('loading');
  const [attempt, setAttempt] = useState(0);
  const region = useGameStore((s) => s.region);
  const mode = useGameStore((s) => s.mode);
  const difficulty = useGameStore((s) => s.difficulty);
  const event = useGameStore((s) => s.event);
  const explored = useGameStore((s) => s.explored);
  const session = useGameStore(currentSession);

  // A layout effect, so that the map exists by the time App measures the space it has.
  useLayoutEffect(() => {
    const map = new AtlasMap(canvasRef.current, { onTap: (id, point) => useGameStore.getState().tapCountry(id, point) });
    mapRef.current = map;
    if (import.meta.env.DEV) window.atlas = map;
    return () => {
      map.destroy();
      mapRef.current = null;
    };
  }, [mapRef]);

  useEffect(() => {
    let current = true;
    (async () => {
      try {
        const outlines = await load('low');
        if (!current) return;
        mapRef.current.setOutlines(outlines);
        setStatus('ready');
      } catch {
        if (current) setStatus('failed');
        return;
      }
      // The game is playable already; the finer coastlines arrive when they arrive.
      const detail = await load('high').catch(() => null);
      if (current && detail) mapRef.current.setOutlines(detail);
    })();
    return () => { current = false; };
  }, [mapRef, attempt]);

  useEffect(() => { mapRef.current.openRegion(region); }, [mapRef, region]);

  const playing = mode !== 'explore' && session?.status === 'playing';
  const revealed = playing && isRevealed(session);
  const target = mode === 'explore' ? explored : playing && (mode === 'name' || revealed) ? session.active : null;
  const results = session?.results;

  const scene = useMemo(() => {
    const playable = new Set(poolFor({ region, difficulty: mode === 'explore' ? 'hard' : difficulty }));
    return { playable, colored: mode === 'explore' ? playable : new Set(Object.keys(results ?? {})), target };
  }, [region, mode, difficulty, results, target]);

  useEffect(() => { mapRef.current.setScene(scene); }, [mapRef, scene]);

  // Go to the country in question, giving the last answer a moment to be seen first.
  useEffect(() => {
    if (status !== 'ready') return;
    const pause = useGameStore.getState().event?.type === 'correct' ? 750 : 0;
    const timer = setTimeout(() => {
      if (target) mapRef.current?.showCountry(target);
      else if (mode !== 'find' || !playing) mapRef.current?.goHome();
    }, pause);
    return () => clearTimeout(timer);
  }, [mapRef, status, target, mode, playing, region]);

  useEffect(() => {
    if (!event) return;
    if (event.type === 'correct') mapRef.current.celebrate(event.id, event.point, event.points ? `+${event.points}` : null);
    else mapRef.current.reject(event.id, event.point);
  }, [mapRef, event]);

  return (
    <>
      <canvas
        ref={canvasRef}
        className="map"
        tabIndex={0}
        role="application"
        aria-label="Map. Arrow keys move it, plus and minus zoom, zero resets the view, Enter picks the country under the crosshair."
      />
      {status !== 'ready' && (
        <div className="map-status" role="status">
          {status === 'loading' ? 'Unrolling the map…' : (
            <>
              <p>The map did not load. Check your connection and try again.</p>
              <button className="button primary" onClick={() => { setStatus('loading'); setAttempt((n) => n + 1); }}>Try again</button>
            </>
          )}
        </div>
      )}
    </>
  );
}
