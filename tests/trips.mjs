import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

process.env.TRIP_A = randomUUID();
process.env.TRIP_B = randomUUID();
const { Trips } = await import('../api/src/trips.ts');
const a = 'Bearer ' + process.env.TRIP_A;
const b = 'Bearer ' + process.env.TRIP_B;
const pins = [];
const api = new Trips({
  async list() { return [...pins]; },
  async add(pin) { pins.push(pin); },
  async remove(id) { pins.splice(pins.findIndex(p=>p.id===id),1); }
});

test('authenticated state works with old clients and omits unchanged places',async()=>{
  await assert.rejects(api.state(''),{status:401});
  const initial = await api.state(a);
  assert.deepEqual(initial.places,[]);
  assert.equal((await api.state(a,initial.revision)).places,undefined);
  await assert.rejects(api.state(a,['bad']),{status:400});
  await api.add(a,{name:' Station ',lat:1,lng:2});
  const changed = await api.state(b,initial.revision);
  assert.equal(changed.places[0].name,'Station');
  assert.notEqual(changed.revision,initial.revision);
  await api.remove(b,changed.places[0].id);
  assert.deepEqual((await api.state(a)).places,[]);
});

test('partner location is independent of place storage and expires from fix time',t=>{
  t.mock.timers.enable({apis:['Date'],now:100000});
  const controller = new Trips({list:()=>{throw Error('unavailable');}});
  const fix = {lat:1,lng:2,accuracy:20,at:90000};
  controller.update(a,fix);
  assert.equal(controller.location(a).other,null);
  assert.deepEqual(controller.location(b).other,fix);
  controller.update(a,{...fix,at:80000});
  assert.deepEqual(controller.location(b).other,fix);
  assert.throws(()=>controller.update(a,{...fix,at:0}),{status:400});
  t.mock.timers.tick(50000);
  assert.equal(controller.location(b).other,null);
  controller.update(a,{...fix,at:150000});
  controller.stop(a);
  assert.equal(controller.location(b).other,null);
});
