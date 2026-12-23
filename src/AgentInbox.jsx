// «رسائل المساعد»: messages Hermes agents send first. The inbox lives inside the 💬 sheet; new ones alert as an Android
// notification (native bridge) or, on the web, a banner under the header.
import { useEffect, useRef, useState } from 'react';
import { freshInboxAlerts, inboxActionFragment, inboxActionLabel, inboxByAgent } from './agent-inbox.mjs';
import './agent-inbox.css';

const alertedKey = 'tasky-agent-inbox-alerted-v1';
const keptAlerted = 400;
const when = new Intl.DateTimeFormat('ar-SA', { weekday: 'short', hour: 'numeric', minute: '2-digit' });

function readAlerted(storage) {
  try { const list = JSON.parse(storage?.getItem(alertedKey) ?? '[]'); return Array.isArray(list) ? list : []; } catch { return []; }
}

/** Watches the synced inbox; returns the web banner (null on Android, where the system notification shows instead). */
export function useAgentInboxAlerts(inbox, { storage = globalThis.localStorage, bridge = globalThis.BaytnaAndroid, now = () => Date.now() } = {}) {
  const [banner, setBanner] = useState(null);
  useEffect(() => {
    const alerted = readAlerted(storage);
    const fresh = freshInboxAlerts(inbox, new Set(alerted), { now: now() });
    if (!fresh.length) return;
    try { storage?.setItem(alertedKey, JSON.stringify([...alerted, ...fresh.map(item => item.id)].slice(-keptAlerted))); } catch { /* best effort */ }
    const native = typeof bridge?.showAgentMessage === 'function' && fresh.every(item => bridge.showAgentMessage(JSON.stringify({
      id: item.id, from: item.from, title: item.title, body: item.body ?? '', at: Date.parse(item.createdAt) || now() })) === true);
    if (!native) setBanner({ message: fresh.at(-1), count: fresh.length });
  }, [inbox]);
  // A message read elsewhere (the inbox, another device) no longer needs the banner.
  const shown = banner && inbox.find(item => item.id === banner.message.id);
  return { banner: shown && !shown.readAt ? banner : null, dismiss: () => setBanner(null) };
}

export function AgentInboxBanner({ banner, open, dismiss }) {
  if (!banner) return null;
  const { message, count } = banner;
  return <div className="agent-inbox-banner" role="status" dir="rtl">
    <button type="button" className="agent-inbox-banner-open" onClick={open}>
      <strong><bdi>{message.from}</bdi></strong>
      <span><bdi>{message.title}</bdi>{count === 2 ? ' · ورسالة أخرى' : count > 2 ? ` · و${new Intl.NumberFormat("ar-SA").format(count - 1)} رسائل أخرى` : ''}</span>
    </button>
    <button type="button" className="agent-inbox-banner-close" aria-label="إخفاء" onClick={dismiss}>×</button>
  </div>;
}

/** Messages grouped by agent, newest first. Opening the view marks what it shows as read; «جديد» stays visible until closed. */
export function AgentInbox({ inbox, markRead, openAction }) {
  const unreadAtOpen = useRef(null);
  if (!unreadAtOpen.current) unreadAtOpen.current = new Set(inbox.filter(item => !item.readAt).map(item => item.id));
  useEffect(() => {
    const unread = inbox.filter(item => !item.readAt).map(item => item.id);
    if (unread.length) {
      unread.forEach(id => unreadAtOpen.current.add(id));
      markRead(unread);
    }
  }, [inbox, markRead]);
  const groups = inboxByAgent(inbox);
  if (!groups.length) return <div className="agent-inbox-empty empty-state">
    <p>لا رسائل بعد. حين يرسل لك مساعدوك (مدير الحياة، المال، الأهداف…) تظهر هنا وتصلك إشعارًا.</p>
  </div>;
  return <div className="agent-inbox" dir="rtl">
    {groups.map(group => <section key={group.from} className="agent-inbox-group" aria-label={group.from}>
      <h3><bdi>{group.from}</bdi></h3>
      <ul>
        {group.messages.map(item => {
          const fragment = inboxActionFragment(item.action);
          const fresh = unreadAtOpen.current.has(item.id);
          return <li key={item.id} className="agent-inbox-message" data-unread={fresh || undefined}>
            <div className="agent-inbox-head">
              <strong dir="auto">{item.title}</strong>
              <small>{fresh ? 'جديد · ' : 'مقروء · '}{when.format(new Date(item.createdAt))}</small>
            </div>
            {item.body && <p dir="auto">{item.body}</p>}
            {fragment && <button type="button" className="button button-quiet" onClick={() => openAction(fragment)}>{inboxActionLabel(item.action)}</button>}
          </li>;
        })}
      </ul>
    </section>)}
  </div>;
}
