import { useCallback, useEffect, useRef, useState } from 'react';
import { prayerLocationFromDevice } from './device-location.mjs';

const failures = {
  denied: 'اسمح للموقع من إعدادات الجهاز ثم حدّث المواقيت.',
  disabled: 'شغّل موقع الجهاز لتحديث المواقيت.',
  unavailable: 'تعذّر تحديد موقعك الآن. جرّب التحديث مرة أخرى.',
  unsupported: 'تحديد الموقع غير متاح على هذا الجهاز.',
};
const automaticInterval = 60_000;

function nativeLocation() {
  const bridge = globalThis.BaytnaAndroid;
  return typeof bridge?.requestDeviceLocation === 'function' ? bridge : null;
}

function initialAvailability() {
  return nativeLocation()?.deviceLocationStatus?.() ?? (globalThis.navigator?.geolocation ? 'prompt' : 'unsupported');
}

export function useDevicePrayerLocation({ location, onLocation }) {
  const [availability, setAvailability] = useState(initialAvailability);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const runtime = useRef({ running: false, interactive: false, attempt: 0, active: false, browserPermission: null });
  const current = useRef({ location, onLocation });
  current.current = { location, onLocation };

  const finish = useCallback(({ status, ...reading }) => {
    const execution = runtime.current;
    if (!execution.active) return;
    execution.running = false;
    if (status === 'cancelled') execution.attempt = 0;
    setPending(false);
    const next = status === 'ready' ? prayerLocationFromDevice(reading, current.current.location) : null;
    if (next) {
      setAvailability('granted');
      setError('');
      if (next !== current.current.location) current.current.onLocation?.(next);
    } else {
      const availability = initialAvailability();
      setAvailability(nativeLocation() ? availability : status === 'denied' || status === 'unsupported' ? status :
        execution.browserPermission?.state ?? availability);
      if (execution.interactive && status !== 'cancelled') setError(failures[status] ?? failures.unavailable);
    }
    execution.interactive = false;
  }, []);

  const locate = useCallback((interactive, force = false) => {
    const execution = runtime.current;
    if (!execution.active || execution.running) return;
    const native = nativeLocation();
    const canRead = native ? native.deviceLocationStatus?.() : execution.browserPermission?.state ?? initialAvailability();
    setAvailability(canRead);
    if (!interactive && (canRead !== 'granted' || !force && Date.now() - execution.attempt < automaticInterval)) return;
    execution.running = true;
    execution.interactive = interactive;
    execution.attempt = Date.now();
    if (interactive) { setPending(true); setError(''); }
    if (native) {
      try { native.requestDeviceLocation(interactive); }
      catch { finish({ status: 'unavailable' }); }
    } else if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(({ coords }) => finish({ status: 'ready', latitude: coords.latitude,
        longitude: coords.longitude, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
      problem => finish({ status: problem.code === 1 ? 'denied' : 'unavailable' }),
      { enableHighAccuracy: false, timeout: 12_000, maximumAge: interactive ? 0 : 10 * automaticInterval });
    } else finish({ status: 'unsupported' });
  }, [finish]);

  useEffect(() => {
    const execution = runtime.current;
    execution.active = true;
    let subscribed = true;
    const native = nativeLocation();
    const update = event => finish(event.detail ?? { status: 'unavailable' });
    const resume = () => { if (!document.hidden) locate(false); };
    const changed = () => { if (!document.hidden) locate(false, true); };
    if (native) {
      window.addEventListener('baytna-device-location', update);
      window.addEventListener('baytna-location-state', changed);
      window.addEventListener('baytna-resume', resume);
      resume();
    } else if (navigator.permissions?.query) {
      navigator.permissions.query({ name: 'geolocation' }).then(permission => {
        if (!subscribed) return;
        execution.browserPermission = permission;
        permission.addEventListener('change', changed);
        resume();
      }).catch(() => { /* The manual action can request permission on this browser. */ });
    }
    document.addEventListener('visibilitychange', resume);
    return () => {
      subscribed = false;
      execution.active = false;
      execution.running = false;
      execution.interactive = false;
      execution.browserPermission?.removeEventListener('change', changed);
      window.removeEventListener('baytna-device-location', update);
      window.removeEventListener('baytna-location-state', changed);
      window.removeEventListener('baytna-resume', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [finish, locate]);

  const refresh = useCallback(() => locate(true), [locate]);
  return { availability, pending, error, refresh };
}
