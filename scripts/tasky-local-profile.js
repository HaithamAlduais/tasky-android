(() => {
  const prefix = '/_tasky/';
  const routes = new Set(['pending', 'decide', 'revoke', 'status']);
  const unavailable = () => ({ ok: false, code: 'unavailable', error: 'تعذّر الاتصال بخادم الاختبار المحلي.' });
  const listeners = new Set();
  let snapshot = null;
  let interval;
  let pending = false;

  function request(method, body) {
    const xhr = new XMLHttpRequest();
    xhr.open(method, prefix + 'profile', false);
    if (body) xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.send(body ? JSON.stringify(body) : null);
    return xhr.status === 200 ? JSON.parse(xhr.responseText) : null;
  }

  async function poll() {
    if (pending || !listeners.size) return;
    pending = true;
    const previous = snapshot;
    try {
      const response = await fetch(prefix + 'profile', { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) return;
      const next = await response.json();
      if (snapshot !== previous || next.revision === previous?.revision) return;
      snapshot = next;
      for (const listener of listeners) listener(JSON.stringify(next.profile), next.revision);
    } catch {
      // A failed poll leaves the last known profile and revision intact.
    } finally {
      pending = false;
    }
  }

  globalThis.TaskyTestProfile = Object.freeze({
    read() {
      snapshot ??= request('GET');
      if (!snapshot) throw Error('The isolated Tasky profile is unavailable.');
      return JSON.stringify(snapshot.profile);
    },
    write(raw) {
      if (!snapshot) return false;
      try {
        const next = request('PUT', { profile: JSON.parse(raw), revision: snapshot.revision });
        if (!next) {
          void poll();
          return false;
        }
        snapshot = next;
        return true;
      } catch {
        return false;
      }
    },
    revision: () => snapshot?.revision ?? null,
    now: () => snapshot ? new Date(snapshot.now) : new Date(),
    refresh(listener) {
      listeners.add(listener);
      if (!interval) {
        interval = setInterval(poll, 750);
        window.addEventListener('focus', poll);
      }
      void poll();
      return () => {
        listeners.delete(listener);
        if (listeners.size) return;
        clearInterval(interval);
        interval = undefined;
        window.removeEventListener('focus', poll);
      };
    },
    async api(route, options = {}) {
      const name = route.startsWith(prefix) ? route.slice(prefix.length) : route;
      if (!routes.has(name)) return { ok: false, code: 'not-found', error: 'طلب غير متاح.' };
      const method = options.method ?? (name === 'decide' || name === 'revoke' ? 'POST' : 'GET');
      const body = method === 'POST' ? options.body ?? {} : null;
      try {
        const response = await fetch(prefix + name, {
          method,
          credentials: 'same-origin',
          cache: 'no-store',
          signal: options.signal,
          ...(body !== null ? { headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
        });
        return await response.json();
      } catch {
        return unavailable();
      }
    },
  });
})();
