import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mapPins, osmTiles} from '../web/src/map-style.ts';

test('OpenStreetMap tiles use native resolution without enlarging lower-zoom images', () => {
  assert.equal(osmTiles.tileSize,256);
  assert.equal(osmTiles.zoomOffset,0);
  assert.equal(osmTiles.minZoom,0);
  assert.equal(osmTiles.maxZoom,19);
});

test('Find, Alarm and draft editing hide unrelated pins without changing the saved list', () => {
  const pins = [{id:'a',name:'Cafe',lat:0,lng:1},{id:'b',name:'Station',lat:1,lng:0}];
  assert.deepEqual(mapPins(pins,'Find','b',false),[]);
  assert.deepEqual(mapPins(pins,'Alarm','b',false),[pins[1]]);
  assert.deepEqual(mapPins(pins,'Alarm','',false),[]);
  assert.deepEqual(mapPins(pins,'Pins','b',true),[]);
  assert.deepEqual(mapPins(pins,'Pins','b',false).map(pin=>pin.id),['a','b']);
});
