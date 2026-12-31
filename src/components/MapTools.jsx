import Icon from './Icon';

export default function MapTools({ mapRef }) {
  return (
    <div className="map-tools" role="group" aria-label="Map view">
      <button className="icon-button" onClick={() => mapRef.current?.zoomBy(1.6)} aria-label="Zoom in"><Icon name="plus" /></button>
      <button className="icon-button" onClick={() => mapRef.current?.zoomBy(1 / 1.6)} aria-label="Zoom out"><Icon name="minus" /></button>
      <button className="icon-button" onClick={() => mapRef.current?.goHome()} aria-label="Fit the whole region"><Icon name="home" /></button>
    </div>
  );
}
