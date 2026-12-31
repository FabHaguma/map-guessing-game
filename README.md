# Map Guessing Game

Spin the globe, find the countries and fill in the map, one continent at a time.
Live at https://map-game.haguma.com

- **Find it**: a country is named, tap it on the map (or drag its name there).
- **Name it**: a country is highlighted, pick its name from four.
- **Explore**: tap any country for its flag, capital and neighbours.

Each mistake or hint cuts the points for that country, and the third shows the answer.
Three first tries in a row double the points. Every region, mode and difficulty keeps its own
progress in the browser; there is no server.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the game locally |
| `npm test` | Test the rules, and that every country is on the map |
| `npm run build:map` | Rebuild the map and flags after editing `src/data/countries.js` |
| `npm run deploy` | Build and publish to GitHub Pages |

## Where things are

- `src/data/countries.js`: the countries, with capital and difficulty tier
- `src/config/gameConfig.js`: regions, round sizes and points
- `src/game/session.js`: the rules
- `src/map/`: the globe, drawn on a canvas
- `src/components/`: the interface

## Credits

Outlines from [Natural Earth](https://www.naturalearthdata.com) (public domain) via
[world-atlas](https://github.com/topojson/world-atlas). Flags from
[country-flag-icons](https://gitlab.com/catamphetamine/country-flag-icons) (MIT).
Typeface: Bricolage Grotesque (OFL).
