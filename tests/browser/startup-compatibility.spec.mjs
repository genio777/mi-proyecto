import {test as base,expect} from '@playwright/test';

// These isolated fixtures simulate the missing browser APIs, not real stations.
const station={id:'startup-compat-fixture',name:'Fixture compatibilidad Madrid',city:'Madrid',country:'ES',lat:40.4168,lng:-3.7038,power:150,connector:'CCS',connectors:[{type:'CCS',powerKw:150}],price:null,source:'Synthetic browser fixture',verified:'No verificada'};
const saved={cg_favorites:JSON.stringify([station.id]),cg_vehicle_profiles_v2:JSON.stringify({'Tesla Model Y Standard Range':{battery:58,consumption:18,maxCharge:160,maxAc:11}})};
const json=(route,body)=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
const tab=(page,name)=>page.locator('nav').getByRole('button',{name,exact:true}).click();
const test=base.extend({page:async({page},use)=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(settings=>{
  Object.hasOwn=undefined;
  Array.prototype.at=undefined;
  AbortSignal.timeout=undefined;
  for(const [key,value]of Object.entries(settings))if(localStorage.getItem(key)===null)localStorage.setItem(key,value);
 },saved);
 await page.route('**/data/chargers-spain.json*',route=>json(route,{updated:'2026-12-04T00:00:00Z',chargers:[station],reveApi:{status:'cached'}}));
 await page.route('**/data/operator-tariffs.json*',route=>json(route,{updated:'2026-12-04T00:00:00Z',operators:[]}));
 await page.route('**/data/international/index.json*',route=>json(route,{schemaVersion:1,countries:[]}));
 await page.route('**/geocoding-config.json',route=>json(route,{photonEndpoint:'https://geocode.compat.example/api/'}));
 await page.route('**/tile.openstreetmap.org/**',route=>route.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')}));
 await page.goto('/');
 await expect(page.getByRole('heading',{name:station.name,exact:true})).toBeVisible();
 await use(page);
 expect(errors,'missing modern browser APIs must not blank the application').toEqual([]);
}});

test('older WebViews display and refresh the map while retaining favorites and vehicle profiles',async({page})=>{
 await expect(page.locator('#map')).toBeVisible();
 await expect(page.locator('#map .leaflet-tile').first()).toBeVisible();
 await expect(page.getByText(/REVE API: inventario conservado en caché/)).toBeVisible();
 await tab(page,'seguridad');
 const status=page.getByRole('region',{name:'Estado de los catálogos',exact:true});
 await expect(status).toHaveAttribute('aria-busy','false');
 const refreshed=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/data/chargers-spain.json'));
 await status.getByRole('button',{name:'Actualizar catálogos',exact:true}).click();
 await refreshed;
 await expect(status).toHaveAttribute('aria-busy','false');
 await expect(status).not.toContainText('No se ha podido obtener un catálogo válido');
 await tab(page,'mapa');await expect(page.locator('#map')).toBeVisible();
 await tab(page,'favoritos');await expect(page.getByRole('heading',{name:station.name,exact:true})).toBeVisible();
 await tab(page,'vehículo');await expect(page.getByLabel('Batería útil (kWh)',{exact:true})).toHaveValue('58');
 expect(await page.evaluate(()=>({cg_favorites:localStorage.getItem('cg_favorites'),cg_vehicle_profiles_v2:localStorage.getItem('cg_vehicle_profiles_v2')}))).toEqual(saved);
 await page.reload();await expect(page.locator('#map')).toBeVisible();
 await expect(page.getByRole('heading',{name:station.name,exact:true})).toBeVisible();
});

test('older WebViews can search a city and postcode with the configured geocoder',async({page})=>{
 let request;
 await page.route('https://geocode.compat.example/api/**',route=>{
  request=new URL(route.request().url());
  return json(route,{features:[{type:'Feature',geometry:{type:'Point',coordinates:[station.lng,station.lat]},properties:{countrycode:'ES'}}]});
 });
 await page.getByLabel('Buscar cargadores',{exact:true}).fill('28013, Madrid, España');
 await page.getByRole('button',{name:'Buscar zona',exact:true}).click();
 await expect(page.getByText('Cargadores a 15 km del punto buscado',{exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:station.name,exact:true})).toBeVisible();
 expect(request.searchParams.get('q')).toBe('28013, Madrid');
 expect(request.searchParams.get('countrycode')).toBe('ES');
 expect(await page.evaluate(()=>({cg_favorites:localStorage.getItem('cg_favorites'),cg_vehicle_profiles_v2:localStorage.getItem('cg_vehicle_profiles_v2')}))).toEqual(saved);
});
