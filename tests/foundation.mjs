import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { TripApi, parseState, Unauthorized } from '../web/src/trip.ts';
import { filePlaces, validatePlaces, createPlaces } from '../api/src/places.ts';
import { collectionPlaces, atlasPlaces } from '../api/atlas/index.cjs';
import { arrivals } from '../web/src/geo.mjs';

const pin = {id:'station', lat:0, lng:0, name:'Station'};
const data = {me:0, places:[pin], revision:'a'.repeat(64), now:100000,
  other:{at:99000, lat:5, lng:7, accuracy:20}};

function device() {
  const storage = new Map();
  const api = new TripApi({
    origin: 'https://example.invalid',
    async read(key) { return storage.get(key); },
    async write(key, value) { storage.set(key,value); },
    async clear() { storage.clear(); }
  });
  return {api,storage};
}

test('device restores saved pins and one alarm, never partner fixes or live status',async()=>{
  const {api,storage} = device();
  const code = randomUUID();
  await api.cache(data,code);
  await api.configure({destination:pin,radius:5000});
  const cached = await api.restore();
  assert.equal(cached.code,code);
  assert.deepEqual(cached.pins,{me:0,revision:data.revision,places:[pin]});
  assert.deepEqual(cached.selection,{destination:pin,radius:5000});
  assert.equal(storage.get('places').includes(code),false);
  await Promise.all([api.cache(data),api.clear()]);
  assert.equal(storage.size,0);
  assert.equal(await api.restore(),undefined);
});

test('invalid cache and missing session cannot unlock old places',async()=>{
  const {api,storage} = device();
  storage.set('places',JSON.stringify(data));
  assert.equal(await api.restore(),undefined);
  storage.set('session',randomUUID());
  storage.set('places','{');
  assert.equal((await api.restore()).pins,undefined);
});

test('conditional refresh and location polls reuse only the right snapshot',()=>{
  const previous = parseState(data);
  const unchanged = {...data, places:undefined};
  assert.equal(parseState(unchanged,previous).places,previous.places);
  assert.equal(parseState({...unchanged,revision:undefined},previous,true).places,previous.places);
  assert.throws(()=>parseState({...unchanged,revision:'b'.repeat(64)},previous));
  assert.throws(()=>parseState({...unchanged,me:1},previous,true));
  assert.equal(parseState({...data,now:159000}).other,null);
  assert.throws(()=>parseState({...data,other:{...data.other,at:100001}}));
});

test('malformed or duplicate pins are rejected by server and client',()=>{
  for(const pins of [[pin,pin],[{...pin,lat:91}],[{...pin,lng:NaN}],[{...pin,id:'../bad'}]]) {
    assert.throws(()=>validatePlaces(pins));
    assert.throws(()=>parseState({...data,places:pins}));
  }
});

test('credential rejection is distinguishable from sync failure',async t=>{
  const {api} = device();
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,'https://example.invalid/api/state');
    assert.equal(options.redirect,'error');
    assert.equal(options.cache,'no-store');
    return new Response(null,{status:401});
  });
  await assert.rejects(api.request(randomUUID(),'state'), Unauthorized);
});

test('file storage preserves existing places across restarts',async t=>{
  const file = resolve('tests',randomUUID()+'.json');
  t.after(()=>{if(existsSync(file)) unlinkSync(file);});
  await filePlaces(file).add(pin);
  assert.deepEqual(await filePlaces(file).list(),[pin]);
  await filePlaces(file).remove(pin.id);
  assert.deepEqual(await filePlaces(file).list(),[]);
});

test('Atlas setup fails closed with an invalid URI or insecure TLS',()=>{
  const original=process.env.MONGODB_URI;
  try {
    process.env.MONGODB_URI='';
    assert.throws(()=>createPlaces(),/Atlas configuration/);
    assert.throws(()=>atlasPlaces('mongodb+srv://example.invalid/?tls=false'),/TLS/);
  } finally {
    if (original===undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI=original;
  }
});

test('Atlas import preserves IDs, excludes extra fields and never overwrites edits',async()=>{
  const docs = new Map();
  const store = collectionPlaces({
    async insertOne(doc) { docs.set(doc._id,doc); },
    async updateOne({_id},update,options) {
      assert.deepEqual(options,{upsert:true});
      if(!docs.has(_id)) docs.set(_id,update.$setOnInsert);
    },
    find() {return {map: map=>({toArray:()=>[...docs.values()].map(map)})};},
    async deleteOne({_id}) {docs.delete(_id);}
  },async()=>{});
  await store.importMissing([{...pin,other:data.other}]);
  assert.deepEqual([...docs.values()],[{_id:pin.id,lat:0,lng:0,name:'Station'}]);
  await store.importMissing([{...pin,name:'Outdated'}]);
  assert.deepEqual(await store.list(),[pin]);
  await store.remove(pin.id);
  assert.deepEqual(await store.list(),[]);
  await store.add(pin);
  assert.deepEqual(await store.list(),[pin]);
});

test('configured radius changes detection and rearming for a single destination',()=>{
  const seen = new Set();
  const sample = lat=>arrivals(seen,[pin,{...pin,id:'second'}],pin.id,{lat,lng:0,at:1000},1000,3000);
  assert.deepEqual(sample(.02),['Station']);
  assert.deepEqual(sample(.03),[]);
  assert.deepEqual(sample(.02),[]);
  assert.deepEqual(sample(.04),[]);
  assert.deepEqual(sample(.02),['Station']);
});

test('Photon ignores invalid coordinates and malformed feature data',async t=>{
  const {searchPlaces} = await import('../web/src/search.ts');
  t.mock.method(globalThis,'fetch',async ()=>Response.json({features:[
    null,
    {geometry:{coordinates:[1,100]},properties:{name:'Out of range'}},
    {geometry:{coordinates:[2,1]},properties:{name:'Station',street:{}}}
  ]}));
  assert.deepEqual(await searchPlaces('Station',pin,new AbortController().signal),
    [{lat:1,lng:2,name:'Station',address:''}]);
});
