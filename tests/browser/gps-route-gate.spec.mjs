import { test as base, expect } from '@playwright/test';
import { publicRoadEndpoints, routeResponse } from './helpers/osrm.mjs';
import { installControlledGps, emitGps, failGps, gpsSnapshot } from './helpers/gps.mjs';

// Every location, charger and road response here is a synthetic browser fixture.
// These tests exercise quality reported by the Geolocation API, not satellites.
const station = {
  id: 'gps-gate-fixture', name: 'Fixture GPS route station', city: 'Synthetic Paris', country: 'FR',
  lat: 48.8566, lng: 2.3522, power: 150, connector: 'CCS', connectors: [{ type: 'CCS', powerKw: 150 }],
  price: null, source: 'Synthetic browser fixture', verified: 'No verificada', availability: 'Desconocida',
  sourceUrl: 'https://example.org/synthetic-charger',
  dataProvider: { name: 'Synthetic test fixture', license: 'CC0-1.0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' },
};
const json = (route, body) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
const gps = page => page.getByRole('region', { name: 'Estado GPS para rutas', exact: true });
const calculate = page => page.getByRole('button', { name: 'Calcular ruta', exact: true });
const summary = page => page.getByLabel('Resumen visual del viaje', { exact: true });
const tab = (page, name) => page.locator('nav').getByRole('button', { name, exact: true }).click();
const gates = new Set();
const deferred = () => {
  let release;
  const gate = { resolved: false, promise: new Promise(resolve => { release = resolve; }),
    resolve: () => { gate.resolved = true; release(); } };
  gates.add(gate);
  return gate;
};
const nextPaints = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

const test = base.extend({
  gpsAvailable: [true, { option: true }],
  calls: async ({ page }, use) => {
    const calls = { road: [], geocoding: [] };
    await page.route(publicRoadEndpoints, route => {
      calls.road.push(route.request().url());
      return json(route, routeResponse(route.request().url()));
    });
    await page.route('https://photon.gps-fixture.example/api/**', route => {
      calls.geocoding.push(route.request().url());
      return json(route, { features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [2.3, 48.8] },
        properties: { countrycode: 'FR', name: 'Synthetic Paris' } }] });
    });
    await use(calls);
  },
  page: async ({ page, gpsAvailable }, use) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    // Install before application timers and watch callbacks exist, so virtual
    // time uses the same clock for provider timestamps and expiry checks.
    await page.clock.install();
    await installControlledGps(page, { available: gpsAvailable });
    // Unknown remote requests fail locally; no test contacts a live provider.
    await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
      ? route.continue() : route.abort('internetdisconnected'));
    await page.route('**/data/chargers-spain.json*', route => json(route, { updated: '2026-12-04T00:00:00Z', chargers: [station] }));
    await page.route('**/data/operator-tariffs.json*', route => json(route, { updated: '2026-12-04T00:00:00Z', operators: [] }));
    await page.route('**/data/international/index.json*', route => json(route, { schemaVersion: 1, countries: [] }));
    await page.route('**/geocoding-config.json', route => json(route, { photonEndpoint: 'https://photon.gps-fixture.example/api/' }));
    await page.route('**/tile.openstreetmap.org/**', route => route.fulfill({ contentType: 'image/png',
      body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64') }));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: station.name, exact: true })).toBeVisible();
    await use(page);
    expect(errors, 'GPS waiting, quality loss and recovery cause no uncaught browser errors').toEqual([]);
  },
});

test.afterEach(() => { for (const gate of gates) gate.resolve(); gates.clear(); });

async function enterTrip(page, origin = '48.8, 2.3', destination = '48.9, 2.3') {
  await tab(page, 'viaje');
  await page.getByLabel('Origen', { exact: true }).fill(origin);
  await page.getByLabel('Destino 1', { exact: true }).fill(destination);
  await page.getByLabel('SOC salida (%)', { exact: true }).fill('90');
}
async function startGps(page) {
  await gps(page).getByRole('button', { name: 'Comprobar GPS', exact: true }).click();
  await expect.poll(async () => (await gpsSnapshot(page)).active).toBe(1);
}
async function readyGps(page, fix = {}) {
  await emitGps(page, fix);
  await expect(gps(page)).toHaveAttribute('data-gps-ready', 'true');
  await expect(gps(page)).toContainText('Ubicación lista');
}
function firstRoadCoordinates(url) {
  return decodeURIComponent(new URL(url).pathname.split('/driving/')[1]).split(';')[0].split(',').map(Number);
}

test('all routes wait for explicit GPS activation, including a manual address, before geocoding or road requests', async ({ page, calls }) => {
  expect((await gpsSnapshot(page)).calls).toHaveLength(0);
  await enterTrip(page, 'Paris, Francia', 'Lyon, Francia');
  await expect(calculate(page)).toBeDisabled();
  // The event handler must check the condition too: DOM controls alone are
  // insufficient when an old UI event runs after a location has expired.
  await calculate(page).evaluate(button => {
    const disabled = button.disabled;
    button.disabled = false;
    try { button.click(); } finally { button.disabled = disabled; }
  });
  await nextPaints(page);
  expect(calls.geocoding).toHaveLength(0);
  expect(calls.road).toHaveLength(0);
  expect((await gpsSnapshot(page)).calls).toHaveLength(0);
  await expect(summary(page)).toHaveCount(0);
  await startGps(page);
  const options = (await gpsSnapshot(page)).calls[0].options;
  expect(options.enableHighAccuracy).toBe(true);
  expect(options.maximumAge).toBe(0);
  await expect(gps(page)).toHaveAttribute('data-gps-ready', 'false');
  await expect(calculate(page)).toBeDisabled();
});

for (const [label, fix, status] of [
  ['poor accuracy', { coords: { accuracy: 200 } }, 'inaccurate'],
  ['missing accuracy', { coords: { accuracy: null } }, 'invalid'],
  ['zero accuracy', { coords: { accuracy: 0 } }, 'invalid'],
  ['an old position', { ageMs: 31_000 }, 'stale'],
  ['a position from the future', { ageMs: -6_000 }, 'invalid'],
  ['invalid coordinates', { coords: { latitude: 91 } }, 'invalid'],
]) {
  test(label + ' cannot enable even a manually entered trip; a later valid fix enables it without calculating automatically', async ({ page, calls }) => {
    await enterTrip(page);
    await startGps(page);
    await emitGps(page, fix);
    await expect(gps(page)).toHaveAttribute('data-gps-status', status);
    await expect(calculate(page)).toBeDisabled();
    expect(calls.road).toHaveLength(0);
    expect(calls.geocoding).toHaveLength(0);
    await readyGps(page);
    await expect(calculate(page)).toBeEnabled();
    expect(calls.road).toHaveLength(0);
    await expect(summary(page)).toHaveCount(0);
  });
}

for (const [code, status] of [[1, 'denied'], [2, 'unavailable'], [3, 'timeout']]) {
  test('browser geolocation error ' + code + ' revokes a previously valid position', async ({ page, calls }) => {
    await enterTrip(page);
    await startGps(page);
    await readyGps(page);
    await failGps(page, code);
    await expect(gps(page)).toHaveAttribute('data-gps-status', status);
    await expect(calculate(page)).toBeDisabled();
    expect(calls.road).toHaveLength(0);
  });
}

test('waiting for the first fix has a bounded timeout and keeps the trip blocked', async ({ page, calls }) => {
  await enterTrip(page);
  await startGps(page);
  await page.clock.fastForward(15_100);
  await expect(gps(page)).toHaveAttribute('data-gps-status', 'timeout');
  await expect(calculate(page)).toBeDisabled();
  expect(calls.road).toHaveLength(0);
});

test('a valid GPS check permits a manual origin without replacing it with the device position', async ({ page, calls }) => {
  await enterTrip(page);
  await startGps(page);
  // The device is in synthetic Madrid, while the manually chosen trip is Paris.
  await readyGps(page, { coords: { latitude: 40.4168, longitude: -3.7038 } });
  await calculate(page).click();
  await expect(summary(page)).toBeVisible();
  expect(firstRoadCoordinates(calls.road[0])).toEqual([2.3, 48.8]);
  await expect(page.getByLabel('Origen', { exact: true })).toHaveValue('48.8, 2.3');
});

test('Mi ubicación starts from the latest valid fix at calculation time', async ({ page, calls }) => {
  await enterTrip(page, 'Mi ubicación');
  await startGps(page);
  await readyGps(page, { coords: { latitude: 48.8, longitude: 2.3 } });
  await readyGps(page, { coords: { latitude: 48.81, longitude: 2.31 } });
  await calculate(page).click();
  await expect(summary(page)).toBeVisible();
  expect(firstRoadCoordinates(calls.road[0])).toEqual([2.31, 48.81]);
});

test('valid position updates do not cancel an in-progress calculation', async ({ page }) => {
  const captured = deferred(), release = deferred();
  let first = true;
  await page.route(publicRoadEndpoints, async route => {
    if (first) { first = false; captured.resolve(); await release.promise; }
    try { await json(route, routeResponse(route.request().url())); } catch { /* Teardown can close an aborted client. */ }
  });
  await enterTrip(page, 'Mi ubicación');
  await startGps(page);
  await readyGps(page, { coords: { latitude: 48.8, longitude: 2.3 } });
  await calculate(page).click();
  await expect.poll(() => captured.resolved).toBe(true);
  await readyGps(page, { coords: { latitude: 48.81, longitude: 2.31 } });
  await expect(page.getByRole('button', { name: 'Cancelar cálculo', exact: true })).toBeVisible();
  release.resolve();
  await expect(summary(page)).toBeVisible();
});

test('quality loss cancels a pending route and its late response cannot replace a new trip after recovery', async ({ page }) => {
  const captured = deferred(), release = deferred(), delivered = deferred();
  let first = true;
  await page.route(publicRoadEndpoints, async route => {
    if (first) {
      first = false; captured.resolve(); await release.promise;
      try { await json(route, routeResponse(route.request().url())); } catch { /* The GPS guard has aborted this request. */ }
      delivered.resolve();
    } else await json(route, routeResponse(route.request().url()));
  });
  await enterTrip(page);
  await startGps(page);
  await readyGps(page);
  await calculate(page).click();
  await expect.poll(() => captured.resolved).toBe(true);
  await emitGps(page, { coords: { accuracy: 300 } });
  await expect(calculate(page)).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Cancelar cálculo', exact: true })).toHaveCount(0);
  await expect(summary(page)).toHaveCount(0);
  await readyGps(page);
  await page.getByLabel('Destino 1', { exact: true }).fill('49, 2.3');
  await calculate(page).click();
  await expect(summary(page)).toBeVisible();
  const newTrip = await summary(page).innerText();
  release.resolve(); await delivered.promise; await nextPaints(page);
  await expect(summary(page)).toHaveText(newTrip, { useInnerText: true });
});

test('a fix expires after thirty seconds even if no new geolocation callback arrives', async ({ page, calls }) => {
  await enterTrip(page);
  await startGps(page);
  await readyGps(page);
  await page.clock.fastForward(30_100);
  await expect(gps(page)).toHaveAttribute('data-gps-status', 'stale');
  await expect(calculate(page)).toBeDisabled();
  expect(calls.road).toHaveLength(0);
});

test('stopping GPS clears the browser watch and immediately blocks further calculations', async ({ page, calls }) => {
  await enterTrip(page);
  await startGps(page);
  await readyGps(page);
  const watchId = (await gpsSnapshot(page)).calls[0].id;
  await gps(page).getByRole('button', { name: 'Detener GPS', exact: true }).click();
  await expect(gps(page)).toHaveAttribute('data-gps-status', 'idle');
  await expect(calculate(page)).toBeDisabled();
  const stopped = await gpsSnapshot(page);
  expect(stopped.active).toBe(0);
  expect(stopped.cleared).toContain(watchId);
  await emitGps(page);
  await expect(calculate(page)).toBeDisabled();
  expect(calls.road).toHaveLength(0);
});

test('pagehide clears a valid GPS watch and returning from the back-forward cache does not restart tracking', async ({ page, calls }) => {
  await enterTrip(page);
  await startGps(page);
  await readyGps(page);
  const watchId = (await gpsSnapshot(page)).calls[0].id;
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
  await expect(gps(page)).toHaveAttribute('data-gps-status', 'idle');
  await expect(calculate(page)).toBeDisabled();
  const suspended = await gpsSnapshot(page);
  expect(suspended.active).toBe(0);
  expect(suspended.cleared).toContain(watchId);
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    window.dispatchEvent(new Event('focus'));
  });
  await nextPaints(page);
  await expect(gps(page)).toHaveAttribute('data-gps-status', 'idle');
  await expect(gps(page)).toHaveAttribute('data-gps-ready', 'false');
  await expect(calculate(page)).toBeDisabled();
  const resumed = await gpsSnapshot(page);
  expect(resumed.calls).toHaveLength(1);
  expect(resumed.active).toBe(0);
  expect(calls.road).toHaveLength(0);
  expect(calls.geocoding).toHaveLength(0);
});

test('charger navigation and the external itinerary cannot bypass the GPS check, including an expired link still on screen', async ({ page }) => {
  const externalCaption = 'Abrir itinerario directo en Google Maps (sin cálculo de recargas)';
  const popups = [];
  page.on('popup', popup => { popups.push(popup); void popup.close(); });
  await page.context().route('https://www.google.com/**', route => route.abort('internetdisconnected'));
  await page.getByRole('button', { name: 'Navegar', exact: true }).click();
  expect((await gpsSnapshot(page)).opened).toHaveLength(0);
  await enterTrip(page);
  await expect(page.getByRole('link', { name: externalCaption, exact: true })).toHaveCount(0);
  await startGps(page);
  await readyGps(page);
  const external = page.getByRole('link', { name: externalCaption, exact: true });
  await expect(external).toHaveAttribute('href', /google\.com\/maps\/dir\//);
  await tab(page, 'mapa');
  await page.getByRole('button', { name: 'Navegar', exact: true }).click();
  const opened = (await gpsSnapshot(page)).opened;
  expect(opened).toHaveLength(1);
  expect(opened[0][0]).toContain('https://www.google.com/maps/dir/');
  await tab(page, 'viaje');
  await expect(external).toBeVisible();
  const now = await page.evaluate(() => Date.now());
  await page.clock.setSystemTime(new Date(now + 31_000));
  // The rendered link is still present until its own click handler validates.
  await external.evaluate(anchor => anchor.click());
  await expect(gps(page)).toHaveAttribute('data-gps-status', 'stale');
  await expect(external).toHaveCount(0);
  await nextPaints(page);
  expect((await gpsSnapshot(page)).opened).toHaveLength(1);
  expect(popups).toHaveLength(0);
  expect(new URL(page.url()).hostname).toBe('127.0.0.1');
});

test('the calculation handler rechecks fix age when browser timers have not run after a clock change', async ({ page, calls }) => {
  await enterTrip(page, 'Paris, Francia', 'Lyon, Francia');
  await startGps(page);
  await readyGps(page);
  const now = await page.evaluate(() => Date.now());
  // Unlike fastForward, setSystemTime changes Date.now without firing timers.
  await page.clock.setSystemTime(new Date(now + 31_000));
  await calculate(page).evaluate(button => button.click());
  await expect(gps(page)).toHaveAttribute('data-gps-status', 'stale');
  await expect(calculate(page)).toBeDisabled();
  expect(calls.road).toHaveLength(0);
  expect(calls.geocoding).toHaveLength(0);
});

test('returning focus to the app revalidates an old fix without starting a new watch or a route', async ({ page, calls }) => {
  await enterTrip(page);
  await startGps(page);
  await readyGps(page);
  const now = await page.evaluate(() => Date.now());
  await page.clock.setSystemTime(new Date(now + 31_000));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(gps(page)).toHaveAttribute('data-gps-status', 'stale');
  await expect(calculate(page)).toBeDisabled();
  expect((await gpsSnapshot(page)).calls).toHaveLength(1);
  expect(calls.road).toHaveLength(0);
});

test('map browsing, profiles, favourites and cost inputs remain usable without GPS, and reload does not restore permission or a fix', async ({ page }) => {
  expect((await gpsSnapshot(page)).calls).toHaveLength(0);
  await page.getByRole('button', { name: '☆ Favorito', exact: true }).click();
  await tab(page, 'favoritos');
  await expect(page.getByRole('heading', { name: station.name, exact: true })).toBeVisible();
  await tab(page, 'vehículo');
  await page.getByRole('button', { name: 'Renault Zoe R90', exact: true }).click();
  await expect(page.getByLabel('Batería útil (kWh)', { exact: true })).toHaveValue('41');
  await tab(page, 'costes');
  await page.getByLabel('Energía (kWh)', { exact: true }).fill('12');
  await expect(page.getByLabel('Energía (kWh)', { exact: true })).toHaveValue('12');
  await tab(page, 'mapa');
  await expect(page.getByRole('region', { name: 'Mapa de cargadores', exact: true })).toBeVisible();
  await enterTrip(page);
  await startGps(page);
  await readyGps(page);
  await page.reload();
  expect((await gpsSnapshot(page)).calls).toHaveLength(0);
  await enterTrip(page);
  await expect(calculate(page)).toBeDisabled();
  await expect(gps(page)).toHaveAttribute('data-gps-ready', 'false');
});

test.describe('a browser without geolocation', () => {
  test.use({ gpsAvailable: false });
  test('shows an explicit unavailable state and keeps every trip blocked', async ({ page, calls }) => {
    await enterTrip(page);
    await gps(page).getByRole('button', { name: 'Comprobar GPS', exact: true }).click();
    await expect(gps(page)).toHaveAttribute('data-gps-status', 'unavailable');
    await expect(calculate(page)).toBeDisabled();
    expect(calls.road).toHaveLength(0);
    expect(calls.geocoding).toHaveLength(0);
  });
});
