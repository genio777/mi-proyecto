import test from 'node:test';
import assert from 'node:assert/strict';
import {describeCatalog} from '../src/catalog-presentation.mjs';
import {sameCatalogData} from '../src/catalog-merge.mjs';
import {prepareLocationQuery} from '../src/geocoding.mjs';

test('catalogue startup and refresh keep working when Object.hasOwn is unavailable',()=>{
 const original=Object.hasOwn;let summary,unknown,equal,inherited;
 Object.hasOwn=undefined;
 try{
  summary=describeCatalog({chargers:[],reveApi:{status:'cached'}});
  unknown=describeCatalog({chargers:[],reveApi:{status:'constructor'}});
  equal=sameCatalogData({chargers:[{id:'one',price:null}]},{chargers:[{id:'one',price:null}]});
  inherited=sameCatalogData({updated:'same'},Object.assign(Object.create({updated:'same'}),{other:'same'}));
 }finally{Object.hasOwn=original;}
 assert.match(summary,/inventario conservado en caché/);
 assert.match(unknown,/estado de sincronización no indicado/);
 assert.equal(equal,true);
 assert.equal(inherited,false,'an inherited field must not count as a JSON property');
});

test('country and postal-address parsing do not require Array.prototype.at',()=>{
 const original=Array.prototype.at;let postal,russian;
 Array.prototype.at=undefined;
 try{
  postal=prepareLocationQuery('28013, Madrid, España');
  russian=prepareLocationQuery('Москва, Россия');
 }finally{Array.prototype.at=original;}
 assert.deepEqual(postal,{query:'28013, Madrid',country:'ES'});
 assert.deepEqual(russian,{query:'Москва',country:'RU'});
});

const feature=country=>({geometry:{type:'Point',coordinates:[-3.7038,40.4168]},properties:{countrycode:country}});

test('runtime geocoder configuration works without AbortSignal.timeout and clears its timer',async()=>{
 const originalTimeout=AbortSignal.timeout,originalFetch=globalThis.fetch,originalSetTimeout=globalThis.setTimeout,originalClearTimeout=globalThis.clearTimeout;
 const calls=[];let configurationTimer,configurationTimerCleared=false;
 AbortSignal.timeout=undefined;
 globalThis.setTimeout=(callback,delay,...args)=>{
  const timer=originalSetTimeout(callback,delay,...args);
  if(delay===4000)configurationTimer=timer;
  return timer;
 };
 globalThis.clearTimeout=timer=>{if(timer===configurationTimer)configurationTimerCleared=true;return originalClearTimeout(timer);};
 globalThis.fetch=async(input,init)=>{
  calls.push(String(input));
  if(String(input)==='./geocoding-config.json'){
   assert.equal(init.signal instanceof AbortSignal,true);
   return {ok:true,json:async()=>({photonEndpoint:'https://geocode.compat.example/api/'})};
  }
  const url=new URL(input);
  assert.equal(url.origin,'https://geocode.compat.example');
  return {ok:true,json:async()=>({features:[feature(url.searchParams.get('countrycode'))]})};
 };
 let result;
 try{
  const {geocodeLocation}=await import('../src/geocoding.mjs?compat-config-success');
  result=await geocodeLocation('28013, Madrid, España');
 }finally{
  AbortSignal.timeout=originalTimeout;globalThis.fetch=originalFetch;
  globalThis.setTimeout=originalSetTimeout;globalThis.clearTimeout=originalClearTimeout;
  if(configurationTimer)originalClearTimeout(configurationTimer);
 }
 assert.deepEqual(result,[40.4168,-3.7038]);
 assert.equal(calls.length,2);
 assert.equal(configurationTimerCleared,true,'successful configuration must not leave a pending abort timer');
});

test('a stalled configuration is aborted at its four-second deadline and geocoding falls back',async()=>{
 const originalTimeout=AbortSignal.timeout,originalFetch=globalThis.fetch,originalSetTimeout=globalThis.setTimeout;
 let expired=false,requestedDeadline,configurationTimer,photonRequest;
 AbortSignal.timeout=undefined;
 // Advance just the configuration deadline; the observable request must abort
 // and the independent Photon lookup must still complete after that failure.
 globalThis.setTimeout=(callback,delay,...args)=>{
  if(delay===4000){requestedDeadline=delay;configurationTimer=originalSetTimeout(callback,10,...args);return configurationTimer;}
  return originalSetTimeout(callback,delay,...args);
 };
 globalThis.fetch=(input,init)=>{
  if(String(input)==='./geocoding-config.json')return new Promise((_resolve,reject)=>{
   init.signal.addEventListener('abort',()=>{expired=true;reject(init.signal.reason);},{once:true});
  });
  photonRequest=new URL(input);
  return Promise.resolve({ok:true,json:async()=>({features:[feature('ES')]})});
 };
 let result;
 try{
  const {geocodeLocation}=await import('../src/geocoding.mjs?compat-config-timeout');
  result=await geocodeLocation('Madrid, España');
 }finally{
  AbortSignal.timeout=originalTimeout;globalThis.fetch=originalFetch;globalThis.setTimeout=originalSetTimeout;
  if(configurationTimer)clearTimeout(configurationTimer);
 }
 assert.equal(requestedDeadline,4000);
 assert.equal(expired,true);
 assert.equal(photonRequest.origin,'https://photon.komoot.io');
 assert.deepEqual(result,[40.4168,-3.7038]);
});
