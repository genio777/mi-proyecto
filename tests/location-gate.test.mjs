import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessLocation, createLocationGate, GPS_MAX_ACCURACY_METRES,
  GPS_MAX_AGE_MS, GPS_FUTURE_TOLERANCE_MS,
} from '../src/location-gate.mjs';

const START = 1_000_000;
const fix = (timestamp = START, accuracy = 12, latitude = 40.4, longitude = -3.7) => ({
  timestamp, coords: {latitude, longitude, accuracy},
});

test('un parámetro nativo inválido no se presenta como permiso denegado', () => {
  const {gate, watchers} = harness();
  gate.start();
  watchers[0].success(fix());
  watchers[0].error({code: 'OS-PLUG-GLOC-0005'});
  assert.equal(gate.getState().status, 'invalid');
  assert.equal(gate.getState().ready, false);
  gate.dispose();
});

function fakeClock() {
  let current = START;
  let nextId = 0;
  const timers = new Map();
  return {
    now: () => current,
    setTimeout(callback, delay) {
      const id = ++nextId;
      timers.set(id, {at: current + delay, callback});
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    jump(milliseconds) { current += milliseconds; },
    advance(milliseconds) {
      const target = current + milliseconds;
      while (true) {
        const due = [...timers.entries()].filter(([, timer]) => timer.at <= target)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        current = due[1].at;
        timers.delete(due[0]);
        due[1].callback();
      }
      current = target;
    },
    pending: () => timers.size,
  };
}

function harness(overrides = {}) {
  const clock = fakeClock();
  const watchers = [];
  const cleared = [];
  const gate = createLocationGate({
    ...clock,
    watchPosition(success, error) {
      watchers.push({success, error});
      return watchers.length - 1;
    },
    clearWatch(id) { cleared.push(id); },
    ...overrides,
  });
  return {clock, watchers, cleared, gate};
}

test('solo autoriza coordenadas reales con precisión positiva de hasta 50 metros', () => {
  assert.equal(GPS_MAX_ACCURACY_METRES, 50);
  assert.equal(assessLocation(fix(START, 50, 0, 0), START).ready, true);
  assert.equal(assessLocation(fix(START, 0.1, 90, -180), START).ready, true);
  for (const accuracy of [undefined, null, 0, -1, NaN, Infinity, '10']) {
    const position = fix();
    position.coords.accuracy = accuracy;
    assert.equal(assessLocation(position, START).reason, 'invalid-accuracy');
  }
  assert.equal(assessLocation(fix(START, 50.01), START).reason, 'inaccurate');
  for (const [lat, lng] of [[90.01, 0], [0, -180.01], [NaN, 0], [0, Infinity], ['40', 1]]) {
    const result = assessLocation(fix(START, 5, lat, lng), START);
    assert.equal(result.ready, false);
    assert.equal(result.coordinates, null);
  }
  assert.equal(assessLocation(null, START).ready, false);
});

test('no confunde una posición antigua o futura con una señal actual', () => {
  assert.equal(GPS_MAX_AGE_MS, 30000);
  assert.equal(GPS_FUTURE_TOLERANCE_MS, 5000);
  assert.equal(assessLocation(fix(START - 30000), START).ready, true);
  assert.equal(assessLocation(fix(START - 30001), START).reason, 'stale');
  assert.equal(assessLocation(fix(START + 5000), START).ready, true);
  assert.equal(assessLocation(fix(START + 5001), START).reason, 'future');
  for (const timestamp of [0, -1, null, NaN, Infinity, '1000000']) {
    assert.equal(assessLocation({...fix(), timestamp}, START).reason, 'invalid-timestamp');
  }
  assert.equal(assessLocation({coords: fix().coords}, START).reason, 'invalid-timestamp');
  assert.equal(assessLocation(fix(), NaN).ready, false);
});

test('el seguimiento solo arranca bajo petición y start es idempotente', () => {
  const {gate, clock, watchers, cleared} = harness();
  assert.equal(gate.getState().status, 'idle');
  assert.equal(gate.getState().ready, false);
  assert.equal(watchers.length, 0);
  assert.equal(clock.pending(), 0);
  gate.start();
  gate.start();
  assert.equal(watchers.length, 1);
  assert.equal(gate.getState().status, 'watching');
  assert.equal(gate.getState().tracking, true);
  watchers[0].success(fix());
  assert.equal(gate.validateNow().ready, true);
  gate.stop();
  assert.equal(gate.getState().status, 'idle');
  assert.equal(gate.getState().coordinates, null);
  assert.equal(gate.getState().tracking, false);
  assert.deepEqual(cleared, [0]);
  assert.equal(clock.pending(), 0);
});

test('un error posterior a una buena posición revoca el permiso para rutas y el mismo watch puede recuperarse', () => {
  const {gate, watchers, clock} = harness();
  gate.start();
  watchers[0].success(fix());
  assert.equal(gate.getState().ready, true);
  watchers[0].error({code: 2});
  assert.equal(gate.validateNow().ready, false);
  assert.equal(gate.getState().status, 'unavailable');
  assert.equal(gate.getState().tracking, true);
  assert.equal(gate.getState().coordinates, null);
  assert.equal(clock.pending(), 0);
  watchers[0].success(fix());
  assert.equal(gate.getState().ready, true);
  watchers[0].success(fix(START, 300));
  assert.equal(gate.validateNow().status, 'inaccurate');
  assert.equal(gate.getState().ready, false);
  gate.dispose();
});

test('distingue permiso denegado, indisponibilidad y tiempo agotado sin conservar una posición previa', () => {
  const {gate, watchers} = harness();
  gate.start();
  for (const [code, status] of [[1, 'denied'], [2, 'unavailable'], [3, 'timeout'], ['OS-PLUG-GLOC-0003', 'denied'], ['OS-PLUG-GLOC-0010', 'timeout'], ['denied', 'denied'], ['invalid', 'invalid']]) {
    watchers[0].success(fix());
    watchers[0].error({code});
    assert.equal(gate.getState().status, status);
    assert.equal(gate.validateNow().ready, false);
    assert.equal(gate.getState().timestamp, null);
  }
  gate.dispose();
});

test('el vigilante caduca la posición aun cuando no llega ningún evento del proveedor', () => {
  const {gate, watchers, clock} = harness();
  gate.start();
  watchers[0].success(fix());
  clock.advance(30000);
  assert.equal(gate.getState().ready, true);
  clock.advance(1);
  assert.equal(gate.getState().ready, false);
  assert.equal(gate.getState().status, 'stale');
  assert.equal(clock.pending(), 0);
  watchers[0].success(fix(clock.now(), 15));
  assert.equal(gate.getState().ready, true);
  gate.dispose();
});

test('una nueva posición reemplaza el vencimiento anterior sin acumular temporizadores', () => {
  const {gate, watchers, clock} = harness();
  gate.start();
  watchers[0].success(fix());
  clock.advance(20000);
  watchers[0].success(fix(clock.now()));
  assert.equal(clock.pending(), 1);
  clock.advance(10001);
  assert.equal(gate.getState().ready, true);
  clock.advance(20000);
  assert.equal(gate.getState().status, 'stale');
  gate.dispose();
});

test('validateNow bloquea de inmediato una posición vencida aunque se hayan suspendido los temporizadores', () => {
  const {gate, watchers, clock} = harness();
  gate.start();
  watchers[0].success(fix());
  clock.jump(30001);
  assert.equal(gate.getState().ready, true);
  assert.equal(gate.validateNow().status, 'stale');
  assert.equal(gate.validateNow().ready, false);
  assert.equal(clock.pending(), 0);
  clock.jump(-30001);
  assert.equal(gate.validateNow().ready, false, 'un cambio de reloj no resucita un permiso ya revocado');
  gate.dispose();
});

test('no renueva la antigüedad si el proveedor modifica un objeto ya entregado sin un nuevo callback', () => {
  const {gate, watchers, clock} = harness();
  const position = fix();
  gate.start();
  watchers[0].success(position);
  clock.jump(30001);
  position.timestamp = clock.now();
  assert.equal(gate.validateNow().status, 'stale');
  gate.dispose();
});

test('el primer intento termina a los 15 segundos sin autorizar fixes imprecisos y puede recuperarse', () => {
  const {gate, watchers, clock} = harness();
  gate.start();
  for (let second = 1; second <= 14; second += 1) {
    clock.advance(1000);
    watchers[0].success(fix(clock.now(), 500));
    assert.equal(gate.getState().ready, false);
  }
  clock.advance(1000);
  assert.equal(gate.getState().status, 'timeout');
  assert.equal(gate.getState().tracking, true);
  watchers[0].success(fix(clock.now(), 5));
  assert.equal(gate.getState().ready, true);
  gate.dispose();
});

test('ignora callbacks de una generación detenida y solo libera su propio identificador', () => {
  const {gate, watchers, cleared} = harness();
  gate.start();
  gate.stop();
  gate.start();
  watchers[0].success(fix());
  watchers[0].error({code: 1});
  assert.equal(gate.getState().status, 'watching');
  watchers[1].success(fix());
  assert.equal(gate.getState().ready, true);
  gate.dispose();
  watchers[1].success(fix());
  assert.equal(gate.getState().ready, false);
  assert.deepEqual(cleared, [0, 1]);
});

test('admite un fix síncrono antes del identificador nativo y limpia un ID que llega después de stop', async () => {
  let resolveId;
  let success;
  const cleared = [];
  const {gate} = harness({
    watchPosition(onSuccess) {
      success = onSuccess;
      onSuccess(fix());
      return new Promise(resolve => { resolveId = resolve; });
    },
    clearWatch(id) { cleared.push(id); },
  });
  gate.start();
  assert.equal(gate.getState().ready, true);
  gate.stop();
  success(fix());
  assert.equal(gate.getState().ready, false);
  resolveId('native-late');
  await Promise.resolve();
  assert.deepEqual(cleared, ['native-late']);
  gate.dispose();
  assert.deepEqual(cleared, ['native-late']);
});

test('resolver el ID de una sesión anterior no interrumpe una sesión reiniciada', async () => {
  const resolvers = [];
  const callbacks = [];
  const cleared = [];
  const {gate} = harness({
    watchPosition(success) {
      callbacks.push(success);
      return new Promise(resolve => resolvers.push(resolve));
    },
    clearWatch(id) { cleared.push(id); },
  });
  gate.start();
  gate.stop();
  gate.start();
  callbacks[1](fix());
  resolvers[0]('old');
  await Promise.resolve();
  assert.deepEqual(cleared, ['old']);
  assert.equal(gate.getState().ready, true);
  resolvers[1]('new');
  await Promise.resolve();
  gate.dispose();
  assert.deepEqual(cleared, ['old', 'new']);
});

test('el rechazo de inicio invalida un fix temprano y permite un nuevo intento', async () => {
  let attempts = 0;
  const {gate, clock} = harness({
    watchPosition(success) {
      attempts += 1;
      success(fix());
      if (attempts === 1) return Promise.reject({code: 1});
      return 'retry';
    },
  });
  gate.start();
  assert.equal(gate.getState().ready, true);
  await Promise.resolve();
  assert.equal(gate.getState().status, 'denied');
  assert.equal(gate.getState().ready, false);
  assert.equal(gate.getState().tracking, false);
  assert.equal(clock.pending(), 0);
  gate.start();
  assert.equal(gate.getState().ready, true);
  gate.dispose();
});

test('un error síncrono al iniciar no deja timers activos ni bloquea un reintento', () => {
  const {gate, clock} = harness({watchPosition() { throw {code: 2}; }});
  gate.start();
  assert.equal(gate.getState().status, 'unavailable');
  assert.equal(gate.getState().tracking, false);
  assert.equal(clock.pending(), 0);
  gate.dispose();
});

test('dispose libera timers, suscripciones e IDs tardíos, incluso si clearWatch falla', async () => {
  let resolveId;
  let success;
  let clears = 0;
  const {gate, clock} = harness({
    watchPosition(callback) {
      success = callback;
      return new Promise(resolve => { resolveId = resolve; });
    },
    clearWatch() {
      clears += 1;
      return Promise.reject(Error('proveedor cerrado'));
    },
  });
  let changes = 0;
  const unsubscribe = gate.subscribe(() => { changes += 1; });
  gate.start();
  success(fix());
  unsubscribe();
  const before = changes;
  gate.dispose();
  gate.dispose();
  gate.start();
  success(fix());
  resolveId('late-disposed');
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(clears, 1);
  assert.equal(changes, before);
  assert.equal(gate.getState().ready, false);
  assert.equal(clock.pending(), 0);
  assert.equal(typeof gate.subscribe(() => {}), 'function');
});

test('un fallo síncrono al cancelar también conserva la revocación del seguimiento', () => {
  const {gate, watchers} = harness({clearWatch() { throw Error('sin proveedor'); }});
  gate.start();
  watchers[0].success(fix());
  assert.doesNotThrow(() => gate.stop());
  assert.equal(gate.getState().ready, false);
  watchers[0].success(fix());
  assert.equal(gate.getState().ready, false);
  gate.dispose();
});

test('cancelar desde una suscripción durante start no inicia un proveedor huérfano', () => {
  const {gate, clock, watchers} = harness();
  gate.subscribe(state => { if (state.status === 'watching') gate.stop(); });
  gate.start();
  assert.equal(gate.getState().tracking, false);
  assert.equal(watchers.length, 0);
  assert.equal(clock.pending(), 0);
  gate.dispose();
});

test('dispose impide un reinicio desde una notificación de limpieza', () => {
  const {gate, clock, watchers, cleared} = harness();
  gate.start();
  gate.subscribe(state => { if (state.status === 'idle') gate.start(); });
  gate.dispose();
  assert.equal(gate.getState().tracking, false);
  assert.equal(watchers.length, 1);
  assert.deepEqual(cleared, [0]);
  assert.equal(clock.pending(), 0);
});
