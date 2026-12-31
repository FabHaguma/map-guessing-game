import { useMemo, useState } from 'react';
import useGameStore from '../store/gameStore';
import { COUNTRIES, countryById, flagUrl, inRegion } from '../data/countries';
import borders from '../data/borders';
import { regionById } from '../config/gameConfig';

const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function Card({ country }) {
  const region = useGameStore((s) => s.region);
  const explore = useGameStore((s) => s.explore);
  const near = borders[country.id].filter((id) => inRegion(countryById[id], region));
  return (
    <div className="card">
      <img className="flag large" src={flagUrl(country.id)} alt={`Flag of ${country.name}`} />
      <div>
        <h2>{country.name}</h2>
        <p>Capital: {country.capital}. {regionById[country.region].label}.</p>
      </div>
      {near.length > 0 && (
        <ul className="chips" aria-label="Neighbours">
          {near.map((id) => (
            <li key={id}><button className="chip" onClick={() => explore(id)}><img src={flagUrl(id)} alt="" />{countryById[id].name}</button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Explore() {
  const region = useGameStore((s) => s.region);
  const explored = useGameStore((s) => s.explored);
  const explore = useGameStore((s) => s.explore);
  const [search, setSearch] = useState('');
  const matches = useMemo(() => COUNTRIES
    .filter((c) => inRegion(c, region) && plain(c.name).includes(plain(search.trim())))
    .sort((a, b) => a.name.localeCompare(b.name)), [region, search]);

  return (
    <>
      {explored ? <Card country={countryById[explored]} /> : <p className="explore-help">Tap any country to see its flag, capital and neighbours.</p>}
      <input
        type="search"
        placeholder="Search countries"
        aria-label="Search countries"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {matches.length ? (
        <ul className="chips">
          {matches.map(({ id, name }) => (
            <li key={id}>
              <button className="chip" aria-pressed={id === explored} onClick={() => explore(id)}><img src={flagUrl(id)} alt="" loading="lazy" />{name}</button>
            </li>
          ))}
        </ul>
      ) : <p className="explore-help">No country here matches “{search}”.</p>}
    </>
  );
}
