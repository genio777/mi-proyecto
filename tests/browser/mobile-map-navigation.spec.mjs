import {test,expect} from '@playwright/test';

const station={id:'mobile-map-fixture',name:'Fixture Madrid navegación',city:'Madrid',lat:40.4168,lng:-3.7038,power:100,connector:'CCS',connectors:[{type:'CCS',powerKw:100}],price:0,source:'Synthetic browser fixture',verified:'Fixture only'};
const json=(route,body)=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});

test.use({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
test.beforeEach(async({page})=>{
 await page.route('**/data/chargers-spain.json*',route=>json(route,{updated:'2026-12-04T09:00:00Z',chargers:[station]}));
 await page.route('**/data/operator-tariffs.json*',route=>json(route,{updated:'2026-12-04T09:00:00Z',operators:[]}));
 await page.route('**/data/international/index.json*',route=>json(route,{schemaVersion:1,countries:[]}));
 await page.route('**/tile.openstreetmap.org/**',route=>route.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')}));
 await page.addInitScript(id=>{localStorage.setItem('cg_favorites',JSON.stringify([id]));},station.id);
 await page.goto('/');
 await expect(page.getByRole('heading',{name:station.name,exact:true})).toBeAttached();
});

test('opening preserves the visible legal notice and pressing Mapa reaches and focuses the map',async({page})=>{
 const map=page.getByRole('region',{name:'Mapa de cargadores',exact:true});
 await expect(page.locator('.legalNotice')).toBeInViewport({ratio:.5});
 expect(await page.evaluate(()=>scrollY)).toBe(0);
 expect(await page.locator('.legalNotice').evaluate(element=>Boolean(element.compareDocumentPosition(document.querySelector('#map'))&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
 await expect(map).not.toBeInViewport();
 await page.locator('nav').getByRole('button',{name:'mapa',exact:true}).click();
 await expect(map).toBeInViewport({ratio:.5});
 await expect(map).toBeFocused();
 await expect(map.locator('.leaflet-control-zoom a')).toHaveCount(2);
});

test('returning from Costes reaches the map while keeping search, filters and favorites',async({page})=>{
 await page.getByLabel('Buscar cargadores',{exact:true}).fill('Madrid');
 await page.getByLabel('CCS',{exact:true}).check();
 await page.getByLabel('Solo gratis',{exact:true}).check();
 await page.locator('nav').getByRole('button',{name:'costes',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Comparador de costes',exact:true})).toBeVisible();
 await expect(page.locator('#map')).toHaveCount(0);
 await page.locator('nav').getByRole('button',{name:'mapa',exact:true}).click();
 const map=page.getByRole('region',{name:'Mapa de cargadores',exact:true});
 await expect(map).toBeInViewport({ratio:.5});
 await expect(map).toBeFocused();
 await expect(page.getByLabel('Buscar cargadores',{exact:true})).toHaveValue('Madrid');
 await expect(page.getByLabel('CCS',{exact:true})).toBeChecked();
 await expect(page.getByLabel('Solo gratis',{exact:true})).toBeChecked();
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('cg_favorites')))).toEqual([station.id]);
 await page.locator('nav').getByRole('button',{name:'favoritos',exact:true}).click();
 await expect(page.getByRole('heading',{name:station.name,exact:true})).toBeVisible();
});
