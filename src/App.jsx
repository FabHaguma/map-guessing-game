import { useEffect, useLayoutEffect, useRef } from 'react';
import useGameStore from './store/gameStore';
import GamePanel from './components/GamePanel';
import MapCanvas from './components/MapCanvas';
import MapTools from './components/MapTools';
import Notice from './components/Notice';
import RegionTabs from './components/RegionTabs';
import TopBar from './components/TopBar';
import './App.css';

export default function App() {
  const mapRef = useRef(null);
  const topRef = useRef(null);
  const panelRef = useRef(null);
  const start = useGameStore((s) => s.start);

  useEffect(() => { start(); }, [start]);

  // Tell the map how much of the screen the bars and the panel cover, so that it centres
  // the globe in what is left.
  useLayoutEffect(() => {
    const measure = () => {
      const top = topRef.current.getBoundingClientRect();
      const panel = panelRef.current.getBoundingClientRect();
      const beside = panel.width < window.innerWidth * 0.6;
      mapRef.current?.setInsets({
        top: Math.round(top.bottom) + 8,
        right: 8,
        bottom: beside ? 8 : Math.round(window.innerHeight - panel.top) + 8,
        left: beside ? Math.round(panel.right) + 8 : 8,
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(topRef.current);
    observer.observe(panelRef.current);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  return (
    <div className="app">
      <MapCanvas mapRef={mapRef} />
      <div className="top" ref={topRef}>
        <TopBar />
        <RegionTabs />
      </div>
      <main className="panel" ref={panelRef}>
        <GamePanel mapRef={mapRef} />
      </main>
      <div className="over-map">
        <Notice />
        <MapTools mapRef={mapRef} />
      </div>
    </div>
  );
}
