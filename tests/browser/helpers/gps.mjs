// Synthetic browser positions. These helpers do not query or simulate actual
// satellite reception, and no fixture coordinates enter production sources.
export async function installHealthyGps(page, { latitude = 40.4168, longitude = -3.7038, accuracy = 8 } = {}) {
  await page.addInitScript(({ latitude, longitude, accuracy }) => {
    let nextId = 1;
    const watches = new Map();
    const position = () => ({ coords: { latitude, longitude, accuracy, altitude: null,
      altitudeAccuracy: null, heading: null, speed: null }, timestamp: Date.now() });
    const watchPosition = success => {
      const id = nextId++;
      const first = setTimeout(() => { if (watches.has(id)) success(position()); }, 0);
      // Keep the fix recent in the existing virtual-clock deadline tests too.
      const refresh = setInterval(() => { if (watches.has(id)) success(position()); }, 5000);
      watches.set(id, { first, refresh });
      return id;
    };
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
      watchPosition,
      clearWatch: id => {
        const watch = watches.get(id);
        if (watch) { clearTimeout(watch.first); clearInterval(watch.refresh); watches.delete(id); }
      },
      getCurrentPosition: success => setTimeout(() => success(position()), 0),
    } });
  }, { latitude, longitude, accuracy });
}

export async function activateHealthyGps(page) {
  const status = page.getByRole('region', { name: 'Estado GPS para rutas', exact: true });
  await status.getByRole('button', { name: 'Comprobar GPS', exact: true }).click();
  // Avoid importing the test runner into fixtures which only install the API.
  await page.waitForFunction(() => document.querySelector('[aria-label="Estado GPS para rutas"][data-gps-ready="true"]') !== null);
}

export async function installControlledGps(page, { available = true } = {}) {
  await page.addInitScript(({ available }) => {
    const watches = new Map();
    const calls = [];
    const cleared = [];
    const opened = [];
    let nextId = 1;
    window.open = (...args) => { opened.push(args.map(String)); return null; };
    const makePosition = (fix = {}) => ({
      coords: { latitude: 40.4168, longitude: -3.7038, accuracy: 8, altitude: null,
        altitudeAccuracy: null, heading: null, speed: null, ...fix.coords },
      timestamp: fix.timestamp === undefined ? Date.now() - (fix.ageMs || 0) : fix.timestamp,
    });
    Object.defineProperty(window, '__gpsFixture', { value: {
      emit: fix => { for (const callbacks of [...watches.values()]) callbacks.success(makePosition(fix)); },
      fail: (code, message = 'Synthetic browser location error') => {
        for (const callbacks of [...watches.values()]) callbacks.error({ code, message });
      },
      snapshot: () => ({ calls, cleared, active: watches.size, opened }),
    } });
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: available ? {
      watchPosition: (success, error, options) => {
        const id = nextId++;
        calls.push({ method: 'watchPosition', id, options });
        watches.set(id, { success, error });
        return id;
      },
      clearWatch: id => { cleared.push(id); watches.delete(id); },
      getCurrentPosition: () => { calls.push({ method: 'getCurrentPosition' }); },
    } : undefined });
  }, { available });
}

export const emitGps = (page, fix = {}) => page.evaluate(fix => window.__gpsFixture.emit(fix), fix);
export const failGps = (page, code, message) => page.evaluate(({ code, message }) => window.__gpsFixture.fail(code, message), { code, message });
export const gpsSnapshot = page => page.evaluate(() => window.__gpsFixture.snapshot());
