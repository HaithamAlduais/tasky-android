import { loadState, persist } from './state.mjs';
import { syncWidgetProfile } from './widget-sync.mjs';

function refresh() {
  const bridge = globalThis.BaytnaAndroid;
  if (!bridge) return;
  try {
    syncWidgetProfile(bridge, loadState(), persist);
  } catch {
    // Leave the native request pending so a failed write can be retried safely.
  }
}

window.addEventListener('baytna-widget-sync', refresh);
refresh();
