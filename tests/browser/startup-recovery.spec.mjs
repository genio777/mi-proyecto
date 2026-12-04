import fs from 'node:fs/promises';
import {test,expect} from '@playwright/test';

const station={id:'recovery-fixture',name:'Fixture de recuperación',city:'Madrid',lat:40.4168,lng:-3.7038,power:22,connector:'Tipo2',connectors:[{type:'Tipo2',powerKw:22}],price:null,source:'Synthetic browser fixture',verified:'No verificada'};
const favorites=JSON.stringify([station.id]);
const json=(route,body)=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
const mainBundle='**/assets/index-*.js*';

async function prepare(page,{mapFailure=false}={}){
 await page.route('**/data/chargers-spain.json*',route=>json(route,{updated:'2026-12-04T09:00:00Z',chargers:[station]}));
 await page.route('**/data/operator-tariffs.json*',route=>json(route,{updated:'2026-12-04T09:00:00Z',operators:[]}));
 await page.route('**/data/international/index.json*',route=>json(route,{schemaVersion:1,countries:[]}));
 await page.route('**/tile.openstreetmap.org/**',route=>route.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')}));
 await page.addInitScript(({favorites,mapFailure})=>{
  if(localStorage.getItem('cg_favorites')===null){
   localStorage.setItem('cg_favorites',favorites);
   localStorage.setItem('cg_vehicle_profiles_v2',JSON.stringify({'Tesla Model Y Standard Range':{battery:58,consumption:18,maxCharge:160,maxAc:11}}));
   localStorage.setItem('cg_geo_photon_v1_private','synthetic-address-not-for-export');
   localStorage.setItem('recovery-unrelated-setting','keep');
  }
  if(mapFailure&&!sessionStorage.getItem('recovery-map-fault-used')){
   const append=Node.prototype.appendChild;
   Node.prototype.appendChild=function(child){
    if(this instanceof HTMLElement&&this.id==='map'&&child instanceof HTMLElement&&child.classList.contains('leaflet-pane')){
     sessionStorage.setItem('recovery-map-fault-used','true');
     throw Error('Fallo de prueba al dibujar el mapa');
    }
    return append.call(this,child);
   };
  }
 },{favorites,mapFailure});
}

test('a map failure preserves a usable backup screen and the bootstrap watchdog respects it',async({page})=>{
 await page.clock.install({time:new Date('2026-12-04T10:00:00Z')});
 await prepare(page,{mapFailure:true});await page.goto('/');
 const recovery=page.locator('[data-app-recovery="react"]');
 await expect(recovery.getByRole('heading',{name:'No se ha podido abrir Carga Gratis',exact:true})).toBeVisible();
 await expect(page.locator('#root')).toHaveAttribute('data-app-state','recovery');
 await expect(recovery.getByText('Fallo de prueba al dibujar el mapa',{exact:false})).toBeHidden();
 await page.clock.fastForward(13000);
 await expect(recovery).toBeVisible();
 await expect(page.locator('[data-app-recovery="bootstrap"]')).toHaveCount(0);
 const downloaded=page.waitForEvent('download');await recovery.getByRole('button',{name:'Exportar copia JSON',exact:true}).click();
 const download=await downloaded,body=await fs.readFile(await download.path(),'utf8'),copy=JSON.parse(body);
 expect(copy.format).toBe('cargagratis-personal-data');
 expect(copy.settings.cg_favorites).toEqual([station.id]);
 expect(copy.settings.cg_vehicle_profiles_v2['Tesla Model Y Standard Range'].battery).toBe(58);
 expect(body).not.toContain('synthetic-address-not-for-export');
 expect(await page.evaluate(()=>localStorage.getItem('cg_favorites'))).toBe(favorites);
 expect(await page.evaluate(()=>localStorage.getItem('recovery-unrelated-setting'))).toBe('keep');
 // The existing restore flow remains explicit and usable inside recovery.
 const restored={...copy,settings:{...copy.settings,cg_soc:55}};
 await recovery.getByLabel('Seleccionar copia JSON',{exact:true}).setInputFiles({name:download.suggestedFilename(),mimeType:'application/json',buffer:Buffer.from(JSON.stringify(restored))});
 await expect(recovery.getByRole('heading',{name:'Revisar copia',exact:true})).toBeVisible();
 await expect(recovery.getByRole('button',{name:'Restaurar esta copia',exact:true})).toBeEnabled();
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('cg_soc')))).toBe(90);
 await recovery.getByRole('button',{name:'Restaurar esta copia',exact:true}).click();
 await expect(page.locator('#map')).toBeVisible();
 await page.locator('nav').getByRole('button',{name:'viaje',exact:true}).click();
 await expect(page.getByLabel('SOC salida (%)',{exact:true})).toHaveValue('55');
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('cg_favorites')))).toEqual([station.id]);
});

test('retry recovers from a transient map failure without deleting favorites or profiles',async({page})=>{
 await prepare(page,{mapFailure:true});await page.goto('/?origen=prueba#inicio');
 const recovery=page.locator('[data-app-recovery="react"]');
 await expect(recovery).toBeVisible();
 await recovery.getByRole('button',{name:'Reintentar',exact:true}).click();
 await expect(page.locator('#map')).toBeVisible();
 await expect(page.getByRole('heading',{name:station.name,exact:true})).toBeVisible();
 expect(new URL(page.url()).searchParams.get('origen')).toBe('prueba');
 expect(new URL(page.url()).searchParams.has('recarga')).toBe(true);
 expect(new URL(page.url()).hash).toBe('#inicio');
 await expect(page.locator('[data-app-recovery]')).toHaveCount(0);
 await page.locator('nav').getByRole('button',{name:'favoritos',exact:true}).click();
 await expect(page.getByRole('heading',{name:station.name,exact:true})).toBeVisible();
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('cg_vehicle_profiles_v2'))['Tesla Model Y Standard Range'].battery)).toBe(58);
 expect(await page.evaluate(()=>localStorage.getItem('recovery-unrelated-setting'))).toBe('keep');
});

test('a failed main script offers a non-destructive retry before React can mount',async({page})=>{
 await prepare(page);await page.route(mainBundle,route=>route.abort('failed'));
 await page.goto('/');
 const recovery=page.locator('[data-app-recovery="bootstrap"]');
 await expect(recovery.getByRole('heading',{name:'No se ha podido abrir Carga Gratis',exact:true})).toBeVisible();
 await expect(recovery.getByText(/Tus datos guardados no se borran/)).toBeVisible();
 expect(await page.evaluate(()=>localStorage.getItem('cg_favorites'))).toBe(favorites);
 await page.unroute(mainBundle);await recovery.getByRole('button',{name:'Reintentar',exact:true}).click();
 await expect(page.locator('#map')).toBeVisible();
 await page.locator('nav').getByRole('button',{name:'favoritos',exact:true}).click();
 await expect(page.getByRole('heading',{name:station.name,exact:true})).toBeVisible();
});

test('a script failure after the loading message disappears still leaves recovery controls',async({page})=>{
 await prepare(page);
 await page.route(mainBundle,route=>route.fulfill({status:200,contentType:'application/javascript',body:"document.getElementById('root').textContent=''; throw new Error('Fallo sintético antes de React');"}));
 await page.goto('/');
 const recovery=page.locator('[data-app-recovery="bootstrap"]');
 await expect(recovery.getByRole('heading',{name:'No se ha podido abrir Carga Gratis',exact:true})).toBeVisible();
 await expect(recovery.getByRole('button',{name:'Reintentar',exact:true})).toBeEnabled();
 await expect(recovery.getByText('Fallo sintético antes de React',{exact:false})).toBeHidden();
 await recovery.getByText('Ver diagnóstico',{exact:true}).click();
 await expect(recovery.locator('details')).toContainText('Fallo sintético antes de React');
 expect(await page.evaluate(()=>localStorage.getItem('cg_favorites'))).toBe(favorites);
});
