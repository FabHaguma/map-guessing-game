import { useEffect, useRef, useState } from 'react';
import useGameStore from '../store/gameStore';
import { countryById, flagUrl } from '../data/countries';

const TOUCH_LIFT = 52; // px the pin floats above a finger, so the finger never hides the map

// The countries left in this round. Tap one to look for it next, or drag it onto the map.
export default function CountryChips({ ids, active, mapRef }) {
  const select = useGameStore((s) => s.select);
  const tapCountry = useGameStore((s) => s.tapCountry);
  const [drag, setDrag] = useState(null);
  const press = useRef(null);
  const list = useRef(null);
  const sorted = [...ids].sort((a, b) => countryById[a].name.localeCompare(countryById[b].name));

  useEffect(() => {
    list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [active]);

  const stop = () => {
    press.current = null;
    setDrag(null);
    mapRef.current?.hoverAt(null);
  };

  const onPointerMove = (event) => {
    const from = press.current;
    if (!from) return;
    if (!from.dragging && Math.hypot(event.clientX - from.x, event.clientY - from.y) < 9) return;
    if (!from.dragging) event.currentTarget.setPointerCapture(event.pointerId);
    from.dragging = true;
    const y = event.clientY - (event.pointerType === 'touch' ? TOUCH_LIFT : 0);
    from.over = document.elementFromPoint(event.clientX, y)?.classList.contains('map') ? [event.clientX, y] : null;
    mapRef.current?.hoverAt(from.over, 8);
    setDrag({ id: from.id, x: event.clientX, y });
  };

  const onPointerUp = () => {
    const from = press.current;
    if (from?.over) {
      select(from.id);
      const hit = mapRef.current?.pick(from.over, 8);
      if (hit) tapCountry(hit, from.over);
    }
    stop();
  };

  return (
    <>
      <ul className="chips" ref={list}>
        {sorted.map((id) => (
          <li key={id}>
            <button
              className="chip"
              aria-pressed={id === active}
              onClick={() => select(id)}
              onPointerDown={(event) => {
                if (event.button) return;
                press.current = { id, x: event.clientX, y: event.clientY };
              }}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={stop}
            >
              <img src={flagUrl(id)} alt="" draggable="false" />
              {countryById[id].name}
            </button>
          </li>
        ))}
      </ul>
      {drag && (
        <div className="pin" style={{ transform: `translate(${drag.x}px, ${drag.y}px)` }}>
          <span>{countryById[drag.id].name}</span>
        </div>
      )}
    </>
  );
}
