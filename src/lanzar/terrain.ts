// Ground elevation, as Bateleur's Atlas draws it: Mapterhorn's Terrarium-encoded WebP tiles (512 px, no key; Copernicus
// GLO-30 where nothing finer exists) as a raster-dem source. A soft hillshade shades the ground from zoom 4, and from
// zoom 10 MapLibre raises it at its real height (exaggeration 1), so a pad's hills and the coast around it stand up.
// The adapted-data notice is the one the Copernicus WorldDEM-30 licence (article 6b) requires.

import type { Map as MlMap } from 'maplibre-gl';

const sourceId = 'terrain-dem';
const hillshadeId = 'terrain-hillshade';
const tileUrl = 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp';
const attribution =
  '<a href="https://mapterhorn.com/attribution" target="_blank" rel="noopener">© Mapterhorn</a> · produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved';

const reliefFromZoom = 4;
const terrainFromZoom = 10;

// Under roads, buildings and labels, so it shades the ground without greying them.
function hillshadeBefore(map: MlMap) {
  return map.getStyle().layers.find((l) => l.type === 'symbol' || l.type === 'fill-extrusion' || /^(tunnel|road|highway|bridge|building)/.test(l.id))?.id;
}

export function addTerrain(map: MlMap) {
  if (map.getSource(sourceId)) return;
  map.addSource(sourceId, { type: 'raster-dem', tiles: [tileUrl], tileSize: 512, maxzoom: 12, encoding: 'terrarium', attribution });
  map.addLayer(
    {
      id: hillshadeId,
      type: 'hillshade',
      source: sourceId,
      minzoom: reliefFromZoom,
      paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': '#5b5248', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#7d736a' },
    },
    hillshadeBefore(map),
  );
  syncTerrain(map);
}

/** Real heights close in, flat ground further out (raising every layer costs frames on wide views). */
export function syncTerrain(map: MlMap) {
  if (!map.getSource(sourceId)) return;
  const wanted = map.getZoom() >= terrainFromZoom;
  if (wanted === Boolean(map.getTerrain())) return;
  map.setTerrain(wanted ? { source: sourceId, exaggeration: 1 } : null);
}
