// Browser-side anonymous visitor id for the Accounting Services visit log.
// A random UUID kept in localStorage together with its creation time. After
// 365 days a new id is generated, so the browser identifier lives no longer
// than the server-side records (365-day TTL on the AcVisit collection).
// Pure and storage-injected so the behaviour can be unit-tested.
export const VISITOR_KEY = "ac_visitor_id";
export const VISITOR_CREATED_KEY = "ac_visitor_created";
export const VISITOR_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

export const readOrCreateVisitorId = (storage, now = Date.now(), makeId = () => crypto.randomUUID()) => {
  try {
    const id = storage.getItem(VISITOR_KEY);
    const created = Number(storage.getItem(VISITOR_CREATED_KEY));
    const fresh =
      !!id &&
      Number.isFinite(created) &&
      created > 0 &&
      created <= now && // a creation time in the future is treated as invalid
      now - created < VISITOR_MAX_AGE_MS;
    if (fresh) return id;

    const next = makeId();
    storage.setItem(VISITOR_KEY, next);
    storage.setItem(VISITOR_CREATED_KEY, String(now));
    return next;
  } catch {
    return null; // storage blocked: skip counting rather than invent ids
  }
};

// Merely reading `window.localStorage` can throw a SecurityError in some browser
// settings / restricted contexts, before any getItem/setItem is reached. This
// returns the storage object, or null when it cannot be accessed.
export const getBrowserStorage = (win = globalThis) => {
  try {
    return win.localStorage ?? null;
  } catch {
    return null;
  }
};

// Visitor id for this browser, or null (= skip tracking) when storage is unavailable.
export const getBrowserVisitorId = (win = globalThis, now = Date.now(), makeId) => {
  const storage = getBrowserStorage(win);
  return storage ? readOrCreateVisitorId(storage, now, makeId) : null;
};
