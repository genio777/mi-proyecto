import {test as base,expect} from '@playwright/test';

// Controlled publications reproduce the ordering race, without live services.
const national={id:'startup-national',name:'Fixture nacional Madrid',city:'Madrid',country:'ES',lat:40.45,lng:-3.7038,power:22,connector:'Tipo2',connectors:[{type:'Tipo2',powerKw:22}],price:null,source:'Synthetic browser fixture',verified:'No verificada'};
const russian={...national,id:'ocm-global-RU-startup',name:'Fixture búsqueda Moscú',city:'Москва',country:'RU',lat:55.75,lng:37.61,sourceUrl:'https://example.org/fixture/moscow',dataProvider:{name:'Synthetic fixture',license:'CC BY 4.0',licenseUrl:'https://creativecommons.org/licenses/by/4.0/'}};
const json=(route,body)=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
const gate=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
const test=base.extend({page:async({page},use)=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort('internetdisconnected'));
 await page.route('**/data/operator-tariffs.json*',route=>json(route,{updated:'2026-12-04T00:00:00Z',operators:[]}));
 await use(page);expect(errors,'concurrent catalogue reads must not crash the map').toEqual([]);
}});
const startSearch=async(page,coordinates)=>{
 await page.goto('/');
 await expect(page.locator('#map')).toBeVisible();
 await page.getByLabel('Buscar cargadores',{exact:true}).fill(coordinates);
 await page.getByRole('button',{name:'Buscar zona',exact:true}).click();
};
const nationalApplied=page=>expect(page.locator('.titleRow .muted').first()).toContainText('puntos cargados de catálogo');

test('a national snapshot arriving during an international search does not abort its country read',async({page})=>{
 const releaseNational=gate(),countryStarted=gate(),releaseCountry=gate();
 await page.route('**/data/chargers-spain.json*',async route=>{await releaseNational.promise;await json(route,{updated:'2026-12-04T00:00:00Z',chargers:[national]});});
 await page.route('**/data/international/index.json*',route=>json(route,{schemaVersion:1,countries:[{code:'RU',file:'RU.json',count:1,bbox:[37,55,38,56]}]}));
 await page.route('**/data/international/RU.json*',async route=>{countryStarted.resolve();await releaseCountry.promise;try{await json(route,{country:'RU',chargers:[russian]});}catch{/* A failed regression may have aborted the original request. */}});
 try{
  await startSearch(page,'55.75, 37.61');await countryStarted.promise;
  releaseNational.resolve();await nationalApplied(page);
  releaseCountry.resolve();
  await expect(page.getByText('Cargadores a 15 km del punto buscado',{exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:russian.name,exact:true})).toBeVisible();
  await expect(page.getByText('Resultados: 1 puntos')).toBeVisible();
 }finally{releaseNational.resolve();releaseCountry.resolve();}
});

test('a search finishing after national startup uses current records and updates its empty notice with the radius',async({page})=>{
 const releaseNational=gate(),indexStarted=gate(),releaseIndex=gate();
 await page.route('**/data/chargers-spain.json*',async route=>{await releaseNational.promise;await json(route,{updated:'2026-12-04T00:00:00Z',chargers:[national]});});
 await page.route('**/data/international/index.json*',async route=>{indexStarted.resolve();await releaseIndex.promise;try{await json(route,{schemaVersion:1,countries:[]});}catch{/* A failed regression may have aborted the original request. */}});
 try{
  await startSearch(page,'40.4168, -3.7038');await indexStarted.promise;
  releaseNational.resolve();await nationalApplied(page);
  releaseIndex.resolve();
  await expect(page.getByText('Cargadores a 15 km del punto buscado',{exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:national.name,exact:true})).toBeVisible();
  await expect(page.getByText(/No hay cargadores registrados dentro/)).toHaveCount(0);
  await page.getByLabel('Radio de búsqueda (km)',{exact:true}).fill('1');
  await expect(page.getByText('No hay cargadores registrados dentro de 1 km. Puedes ampliar el radio.',{exact:true})).toBeVisible();
  await page.getByLabel('Radio de búsqueda (km)',{exact:true}).fill('15');
  await expect(page.getByRole('heading',{name:national.name,exact:true})).toBeVisible();
  await expect(page.getByText(/No hay cargadores registrados dentro/)).toHaveCount(0);
 }finally{releaseNational.resolve();releaseIndex.resolve();}
});
