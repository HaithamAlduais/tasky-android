import { useEffect, useRef } from 'react';

const scheduleFields = ['activeFocus', 'categories', 'goals', 'modules', 'routines', 'settings', 'tasks'];

function createPreviewSession() {
  let worker;
  let failed = false;
  let active;
  let queued;
  let sentProfile;
  let id = 0;

  function fallback(job) {
    if (!job) return;
    try { job.resolve(job.fallback(job.move)); }
    catch { job.resolve(); }
  }

  function terminate() {
    worker?.terminate();
    worker = undefined;
  }

  function fail() {
    failed = true;
    terminate();
    const latest = queued ?? active;
    if (queued && active) active.resolve();
    active = queued = undefined;
    fallback(latest);
  }

  function send(job) {
    try {
      if (!worker) {
        worker = new Worker(new URL('./agenda-preview.worker.mjs', import.meta.url), { type: 'module' });
        worker.onmessage = event => {
          if (active?.id !== event.data.id) return;
          if (event.data.failed) { fail(); return; }
          active.resolve(event.data.preview);
          active = undefined;
          if (queued) {
            const latest = queued;
            queued = undefined;
            send(latest);
          }
        };
        worker.onerror = fail;
      }
      const changed = !sentProfile || scheduleFields.some(key => sentProfile[key] !== job.profile[key]);
      if (changed) sentProfile = Object.fromEntries(scheduleFields.map(key => [key, job.profile[key]]));
      worker.postMessage({ id: job.id, move: job.move, now: job.now, ...(changed && { profile: sentProfile }) });
    } catch {
      fail();
    }
  }

  return {
    request(profile, move, review) {
      if (failed) return review(move);
      return new Promise(resolve => {
        const job = { profile, move, fallback: review, resolve, id: ++id, now: Date.now() };
        if (active) {
          queued?.resolve();
          queued = job;
        } else {
          active = job;
          send(job);
        }
      });
    },
    close() {
      terminate();
      active?.resolve();
      queued?.resolve();
      active = queued = undefined;
    },
  };
}

export function useAgendaPreview() {
  const session = useRef(null);
  useEffect(() => () => {
    session.current?.close();
    session.current = null;
  }, []);
  return (profile, move, fallback) => {
    session.current ??= createPreviewSession();
    return session.current.request(profile, move, fallback);
  };
}
