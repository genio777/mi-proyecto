export const GPS_MAX_ACCURACY_METRES = 50;
export const GPS_MAX_AGE_MS = 30000;
export const GPS_FUTURE_TOLERANCE_MS = 5000;
const FIRST_FIX_TIMEOUT_MS = 15000;

const finite = value => typeof value === 'number' && Number.isFinite(value);

// Location providers can combine satellite, Wi-Fi and mobile-network signals.
// This validates their reported precision and freshness, not the radio source.
export function assessLocation(position, now = Date.now()) {
  const latitude = position?.coords?.latitude;
  const longitude = position?.coords?.longitude;
  const accuracy = position?.coords?.accuracy;
  const timestamp = position?.timestamp;
  const coordinates = finite(latitude) && finite(longitude)
    && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
    ? [latitude, longitude] : null;
  const assessment = {
    ready: false,
    reason: 'invalid-coordinates',
    coordinates,
    accuracyMetres: finite(accuracy) ? accuracy : null,
    timestamp: finite(timestamp) ? timestamp : null,
  };
  if (!coordinates) return assessment;
  if (!finite(accuracy) || accuracy <= 0) return {...assessment, reason: 'invalid-accuracy'};
  if (accuracy > GPS_MAX_ACCURACY_METRES) return {...assessment, reason: 'inaccurate'};
  if (!finite(timestamp) || timestamp <= 0 || !finite(now)) return {...assessment, reason: 'invalid-timestamp'};
  if (timestamp - now > GPS_FUTURE_TOLERANCE_MS) return {...assessment, reason: 'future'};
  if (now - timestamp > GPS_MAX_AGE_MS) return {...assessment, reason: 'stale'};
  return {...assessment, ready: true, reason: 'ready'};
}

const emptyAssessment = reason => ({
  ready: false, reason, coordinates: null, accuracyMetres: null, timestamp: null,
});

function assessmentStatus(assessment) {
  return ['ready', 'inaccurate', 'stale'].includes(assessment.reason) ? assessment.reason : 'invalid';
}

function errorStatus(error) {
  const code = error?.code;
  if (['denied', 'unavailable', 'timeout', 'invalid'].includes(code)) return code;
  if (code === 1 || code === 'PERMISSION_DENIED' || ['OS-PLUG-GLOC-0003', 'OS-PLUG-GLOC-0008', 'OS-PLUG-GLOC-0009'].includes(code)) return 'denied';
  if (['OS-PLUG-GLOC-0004', 'OS-PLUG-GLOC-0005', 'OS-PLUG-GLOC-0006', 'OS-PLUG-GLOC-0011', 'OS-PLUG-GLOC-0012', 'OS-PLUG-GLOC-0013'].includes(code)) return 'invalid';
  if (code === 3 || code === 'TIMEOUT' || code === 'OS-PLUG-GLOC-0010') return 'timeout';
  return 'unavailable';
}

// No watch starts until start() is explicitly called. Consumers must call
// validateNow() immediately before an action, because background timers can lag.
export function createLocationGate({
  watchPosition,
  clearWatch,
  now = Date.now,
  setTimeout: schedule = globalThis.setTimeout,
  clearTimeout: cancel = globalThis.clearTimeout,
}) {
  if (typeof watchPosition !== 'function' || typeof clearWatch !== 'function') {
    throw new TypeError('Se requiere un proveedor de ubicación con seguimiento y cancelación');
  }
  let state = Object.freeze({...emptyAssessment('idle'), status: 'idle', tracking: false});
  let active = null;
  let disposed = false;
  let generation = 0;
  let expiryTimer = null;
  let acquisitionTimer = null;
  const listeners = new Set();

  function publish(assessment, status, tracking) {
    const coordinates = assessment.coordinates && Object.freeze([...assessment.coordinates]);
    state = Object.freeze({...assessment, coordinates, status, tracking});
    for (const listener of [...listeners]) listener(state);
  }

  function clearTimer(kind) {
    const timer = kind === 'expiry' ? expiryTimer : acquisitionTimer;
    if (timer !== null) cancel(timer);
    if (kind === 'expiry') expiryTimer = null;
    else acquisitionTimer = null;
  }

  function clearTimers() {
    clearTimer('expiry');
    clearTimer('acquisition');
  }

  const current = session => !disposed && active === session && session.generation === generation;

  function releaseWatch(session) {
    if (!session.idResolved || session.cleared) return;
    session.cleared = true;
    try {
      // Native cancellation is asynchronous; cleanup failure must not create
      // an unhandled rejection or make an obsolete callback current again.
      Promise.resolve(clearWatch(session.id)).catch(() => {});
    } catch { /* The generation guard still rejects callbacks from this watch. */ }
  }

  function scheduleExpiry(session) {
    clearTimer('expiry');
    if (!current(session) || !state.ready) return;
    const delay = Math.max(1, state.timestamp + GPS_MAX_AGE_MS - now() + 1);
    expiryTimer = schedule(() => {
      expiryTimer = null;
      if (!current(session) || !state.ready) return;
      validateNow();
      if (state.ready) scheduleExpiry(session);
    }, delay);
  }

  function acceptPosition(session, position) {
    if (!current(session)) return;
    // Keep a snapshot: a provider mutating/reusing an object later is not a
    // newly received location and must not extend the validity of this fix.
    session.position = {
      timestamp: position?.timestamp,
      coords: {
        latitude: position?.coords?.latitude,
        longitude: position?.coords?.longitude,
        accuracy: position?.coords?.accuracy,
      },
    };
    const assessment = assessLocation(position, now());
    if (assessment.ready) clearTimer('acquisition');
    publish(assessment, assessmentStatus(assessment), true);
    scheduleExpiry(session);
  }

  function rejectPosition(session, error) {
    if (!current(session)) return;
    session.position = null;
    clearTimer('expiry');
    clearTimer('acquisition');
    const status = errorStatus(error);
    // A provider error revokes a previously good fix immediately. The same
    // active watch may recover, but validateNow() cannot resurrect the old fix.
    publish(emptyAssessment(status), status, true);
  }

  function rejectStart(session, error) {
    if (!current(session)) return;
    active = null;
    generation += 1;
    clearTimers();
    releaseWatch(session);
    const status = errorStatus(error);
    publish(emptyAssessment(status), status, false);
  }

  function acceptWatchId(session, id) {
    if (id === null || id === undefined) {
      rejectStart(session, {code: 2});
      return;
    }
    session.id = id;
    session.idResolved = true;
    if (!current(session)) releaseWatch(session);
  }

  function start() {
    if (disposed || active) return;
    const session = {generation: ++generation, position: null, idResolved: false, cleared: false};
    active = session;
    publish(emptyAssessment('watching'), 'watching', true);
    if (!current(session)) return;
    acquisitionTimer = schedule(() => {
      acquisitionTimer = null;
      if (!current(session) || state.ready) return;
      session.position = null;
      publish(emptyAssessment('timeout'), 'timeout', true);
    }, FIRST_FIX_TIMEOUT_MS);
    try {
      const id = watchPosition(
        position => acceptPosition(session, position),
        error => rejectPosition(session, error),
      );
      if (id && typeof id.then === 'function') {
        Promise.resolve(id).then(
          value => acceptWatchId(session, value),
          error => rejectStart(session, error),
        );
      } else acceptWatchId(session, id);
    } catch (error) { rejectStart(session, error); }
  }

  function stop() {
    const previous = active;
    active = null;
    generation += 1;
    clearTimers();
    if (state.tracking || state.status !== 'idle') publish(emptyAssessment('idle'), 'idle', false);
    if (previous) releaseWatch(previous);
  }

  function validateNow() {
    if (!active || !state.ready) return state;
    const assessment = assessLocation(active.position, now());
    if (!assessment.ready) {
      clearTimer('expiry');
      publish(assessment, assessmentStatus(assessment), true);
    }
    return state;
  }

  return {
    getState: () => state,
    subscribe(listener) {
      if (typeof listener !== 'function') throw new TypeError('El observador debe ser una función');
      if (disposed) return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start,
    stop,
    validateNow,
    dispose() {
      if (disposed) return;
      disposed = true;
      stop();
      listeners.clear();
    },
  };
}
