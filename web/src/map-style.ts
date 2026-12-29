import type {TileLayerOptions} from 'leaflet';
import type {Place} from './trip';

export type MapTab = 'Find' | 'Pins' | 'Alarm';

// Standard OSM tiles are 256 px. Keep the source zoom matched to the map.
export const osmTiles = {
  tileSize: 256,
  zoomOffset: 0,
  minZoom: 0,
  maxZoom: 19,
  className: 'base-tiles',
  updateWhenZooming: false,
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
} satisfies TileLayerOptions;

export function mapPins(places: Place[], tab: MapTab, target: string, editing: boolean) {
  if (editing || tab === 'Find') return [];
  if (tab === 'Alarm') return places.filter(place => place.id === target);
  return places;
}
