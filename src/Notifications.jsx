import { useEffect, useRef, useState } from 'react';
import { reminderForecastLimit } from './reminders.mjs';
import { currentReminderItems, isDeadlinePolicyWarning, reminderGrace } from './notification-delivery.mjs';

export const android = () => globalThis.BaytnaAndroid;
const recentReceiptsKey = 'baytna-life-notification-receipts';
const deadlineReceiptsKey = 'baytna-life-deadline-warning-receipts';
const recentReceiptLifetime = 24 * 60 * 60_000;
const deadlineReceiptLifetime = 32 * 24 * 60 * 60_000;
const maxTimer = 2_147_483_647;

function status() {
  if (android()) return android().notificationPermissionStatus?.() ?? 'unsupported';
  return 'Notification' in window ? Notification.permission : 'unsupported';
}

function alarmAccess() {
  return android()?.alarmPermissionStatus?.() ?? 'unsupported';
}

export function useStartupPermissions() {
  const [permission, setPermission] = useState(status);
  const [alarmPermission, setAlarmPermission] = useState(alarmAccess);
  const [reminderChannel, setReminderChannel] = useState(() => android()?.reminderChannelStatus?.() ?? 'unsupported');
  useEffect(() => {
    const refresh = () => {
      setPermission(status());
      setAlarmPermission(alarmAccess());
      setReminderChannel(android()?.reminderChannelStatus?.() ?? 'unsupported');
    };
    const events = ['baytna-resume', 'baytna-notification-permission', 'focus'];
    for (const event of events) window.addEventListener(event, refresh);
    document.addEventListener('visibilitychange', refresh);
    refresh();
    return () => {
      for (const event of events) window.removeEventListener(event, refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  const requestNotification = async () => {
    if (android()?.requestNotificationPermission) { android().requestNotificationPermission(); return; }
    if (typeof Notification === 'undefined') return;
    try { setPermission(await Notification.requestPermission()); }
    catch { setPermission(status()); }
  };
  return { permission, alarmPermission, reminderChannel, requestNotification,
    requestAlarmPermission: () => android()?.requestAlarmPermission?.(),
    openReminderChannel: () => android()?.openReminderChannel?.() };
}

async function showBrowser(item, navigate) {
  const options = { body: item.body, tag: item.id, lang: 'ar', dir: 'rtl', icon: './icon.png',
    silent: item.quiet === true,
    data: { route: item.route, target: item.target } };
  const registration = 'serviceWorker' in navigator && await navigator.serviceWorker.getRegistration();
  if (registration?.active) return registration.showNotification(item.title, options);
  const notice = new Notification(item.title, options);
  notice.onclick = () => { window.focus(); navigate(item.route, item.target); notice.close(); };
}

export async function previewNotification(navigate) {
  if (status() !== 'granted') return false;
  try {
    if (android()?.previewReminder) return android().previewReminder();
    await showBrowser({ id: 'tasky-test-notice', title: 'إشعار تجريبي من Tasky', body: 'هكذا يظهر إشعار بداية المهمة.',
      quiet: true, route: 'notifications' }, navigate);
    return true;
  } catch { return false; }
}

function browserReceipts(previous, now, key, lifetime) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    for (const [id, at] of Object.entries(saved)) {
      if (Number.isFinite(at) && at > now - lifetime) previous.set(id, at);
    }
  } catch { /* The current tab can still remember a delivery. */ }
  for (const [id, at] of previous) if (at <= now - lifetime) previous.delete(id);
  return previous;
}

export function useReminders(active, planned, state, navigate) {
  const ref = useRef({ previous: [], state: null, sent: '', shown: new Map(), deadlineShown: new Map(),
    timers: new Map(), signatures: new Map() });
  useEffect(() => {
    const runtime = ref.current;
    const now = Date.now();
    const bridge = android();
    const nativeScheduling = typeof bridge?.replaceReminders === 'function';
    const track = state.reminders !== false && (nativeScheduling || active === 'granted');
    const items = track ? currentReminderItems(planned, runtime.previous, { now, unchanged: runtime.state === state }) : [];
    runtime.state = state;
    runtime.previous = items;
    if (nativeScheduling) {
      const encoded = JSON.stringify(items);
      if (runtime.sent !== encoded) {
        try {
          if (bridge.replaceReminders(encoded) !== false) runtime.sent = encoded;
        } catch { /* Reattempt on the next refresh if native did not accept it. */ }
      }
      return;
    }
    runtime.signatures = new Map(items.map(item => [item.id, JSON.stringify(item)]));
    browserReceipts(runtime.shown, now, recentReceiptsKey, recentReceiptLifetime);
    browserReceipts(runtime.deadlineShown, now, deadlineReceiptsKey, deadlineReceiptLifetime);
    for (const [key, timer] of runtime.timers) if (timer.signature !== runtime.signatures.get(key)) {
      clearTimeout(timer.handle);
      runtime.timers.delete(key);
    }
    for (const item of items) {
      if (item.at + reminderGrace <= now) continue;
      const deadline = isDeadlinePolicyWarning(item.id);
      const receipt = deadline ? item.id : JSON.stringify([item.id, item.at]);
      const previous = deadline ? runtime.deadlineShown : runtime.shown;
      const storageKey = deadline ? deadlineReceiptsKey : recentReceiptsKey;
      const lifetime = deadline ? deadlineReceiptLifetime : recentReceiptLifetime;
      const signature = runtime.signatures.get(item.id);
      if (previous.has(receipt) || runtime.timers.has(item.id)) continue;
      const eligible = () => runtime.signatures.get(item.id) === signature && Date.now() <= item.at + reminderGrace && status() === 'granted';
      const deliver = async () => {
        if (!eligible() || browserReceipts(previous, Date.now(), storageKey, lifetime).has(receipt)) return;
        await showBrowser(item, navigate);
        previous.set(receipt, Date.now());
        const latest = [...previous].sort((a, b) => a[1] - b[1]).slice(-2 * reminderForecastLimit);
        try { localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(latest))); }
        catch { /* The current tab retains its delivery receipts. */ }
      };
      const schedule = delay => {
        const handle = setTimeout(() => {
          if (runtime.timers.get(item.id)?.handle !== handle) return;
          if (!eligible()) { runtime.timers.delete(item.id); return; }
          const remaining = item.at - Date.now();
          if (remaining > 0) { schedule(remaining); return; }
          const pending = navigator.locks?.request ? navigator.locks.request('tasky-reminder-delivery', deliver) : deliver();
          void pending.then(() => {
            if (runtime.timers.get(item.id)?.handle === handle) runtime.timers.delete(item.id);
          }).catch(() => {
            if (runtime.timers.get(item.id)?.handle !== handle) return;
            runtime.timers.delete(item.id);
            if (eligible()) schedule(4500);
          });
        }, Math.min(maxTimer, Math.max(0, delay)));
        runtime.timers.set(item.id, { signature, handle });
      };
      schedule(item.at - now);
    }
  }, [active, planned, state, navigate]);
  useEffect(() => () => {
    for (const timer of ref.current.timers.values()) clearTimeout(timer.handle);
    ref.current.timers.clear();
    ref.current.signatures.clear();
  }, []);
}
