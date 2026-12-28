export type Result = {lat:number; lng:number; name:string; address:string};

type Feature = {
  geometry:{coordinates:[number,number]};
  properties:Record<string,string>;
};

export async function searchPlaces(query:string, origin:{lat:number;lng:number}, signal:AbortSignal) {
  const params = new URLSearchParams({
    q:query, limit:'6', lat:origin.lat.toFixed(1), lon:origin.lng.toFixed(1)
  });
  const response = await fetch('https://photon.komoot.io/api/?'+params,{signal,referrerPolicy:'no-referrer'});
  if (!response.ok) throw Error('Search unavailable');
  const {features}:{features:Feature[]} = await response.json();
  if (!Array.isArray(features)) throw Error('Invalid search results');
  return features.slice(0,6).filter(f=>Array.isArray(f?.geometry?.coordinates) &&
    f.properties && typeof f.properties==='object').map(({geometry,properties:p})=>{
    const [lng,lat] = geometry.coordinates;
    const street = [p.street,p.housenumber].filter(v=>typeof v==='string' && v.trim()).join(' ');
    const parts = [...new Set([p.name,street,p.district,p.city,p.state,p.country].filter(v=>typeof v==='string' && v.trim()))];
    const name = parts.shift() || query;
    return {lat,lng,name,address:parts.join(', ')};
  }).filter(p=>Number.isFinite(p.lat) && Math.abs(p.lat)<=90 && Number.isFinite(p.lng) && Math.abs(p.lng)<=180);
}
