import assert from 'node:assert/strict';
import {meters,entered,arrivals} from '../web/src/geo.mjs';
const inside = new Set();
assert.equal(entered(inside,'a',501),false);
assert.equal(entered(inside,'a',500),true);
assert.equal(entered(inside,'a',490),false);
assert.equal(entered(inside,'b',10),true);
entered(inside,'a',550);
assert.equal(entered(inside,'a',480),false);
entered(inside,'a',601);
assert.equal(entered(inside,'a',480),true);
assert.equal(Math.round(meters({lat:0,lng:179.999},{lat:0,lng:-179.999})),222);
assert.equal(Math.round(meters({lat:60,lng:0},{lat:60,lng:0.01})),556);

const stops = [
  {id:'x',name:'Station',lat:0,lng:0},
  {id:'y',name:'Cafe',lat:0,lng:0.001}
];
const seen = new Set();
const sample = (lat,age=0,target='x') =>
  arrivals(seen,stops,target,{lat,lng:0,at:40000-age},40000).join(',');
assert.equal(sample(0,31000),'');
assert.equal(sample(0),'Station');
assert.equal(sample(.01,31000),'');
assert.equal(sample(0),'');
assert.equal(sample(.005),'');
assert.equal(sample(0),'');
assert.equal(sample(.006),'');
assert.equal(sample(0,0,''),'Station,Cafe');
assert.equal(sample(0,0,''),'');

import {coordinates, nearest} from '../web/src/geo.mjs';
assert.deepEqual(coordinates(' 19.43, -99.13 '),{lat:19.43,lng:-99.13});
assert.equal(coordinates('91, 0'),null);
assert.equal(coordinates('0, -181'),null);
assert.equal(coordinates('Calle 5, CDMX'),undefined);
const points = [{lat:0,lng:2},{lat:0,lng:1}];
assert.deepEqual(nearest(points,{lat:0,lng:0}),[points[1],points[0]]);
assert.equal(points[0].lng,2);
