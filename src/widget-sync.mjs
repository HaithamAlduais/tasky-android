import { buildPlan } from './schedule.mjs';
import { planningProfile, prepareProfile } from './profile.mjs';
import { planReminders } from './reminders.mjs';
import { localDay } from './state.mjs';
import { applyWidgetAction, buildWidgetSnapshot } from './widget-model.mjs';

const receiptLimit = 240;

export function reconcileWidgetCommands(state, commands, now) {
  const receipts = new Map((state.widgetReceipts ?? []).map(receipt => [receipt.id, receipt]));
  const outcomes = new Map();
  let newReceipt = false;
  let next = state;
  let message;
  for (const command of commands) {
    if (typeof command?.id !== 'string' || !command.id || typeof command.token !== 'string') continue;
    let receipt = receipts.get(command.id);
    if (!receipt) {
      const outcome = next.onboarded ? applyWidgetAction(next, command.token, now) :
        { state: next, ok: false, message: 'أكمل الإعداد في Tasky أولًا.' };
      next = outcome.state;
      message = outcome.message;
      receipt = { id: command.id, ok: outcome.ok, message };
      receipts.set(command.id, receipt);
      newReceipt = true;
    }
    outcomes.set(command.id, receipt);
  }
  return {
    state: newReceipt ? { ...next, widgetReceipts: [...receipts.values()].slice(-receiptLimit) } : next,
    acknowledged: [...outcomes.keys()],
    outcomes: [...outcomes.values()],
    message,
    changed: next !== state,
  };
}

export function syncWidgetProfile(bridge, state, save, now = new Date()) {
  if (!bridge?.widgetCommands || !bridge.widgetResult || bridge.widgetHasInstances?.() === false) return;
  const request = JSON.parse(bridge.widgetCommands() || '{}');
  const commands = Array.isArray(request.commands) ? request.commands : [];
  const current = prepareProfile(state, now);
  const result = reconcileWidgetCommands(current, commands, now);
  if (state !== result.state) save(result.state);
  const reminders = result.changed && result.state.reminders ? (() => {
    const from = localDay(result.state.settings, now);
    const plan = buildPlan(planningProfile(result.state, from), { now, from, days: 30 });
    return planReminders({ state: result.state, plan, now, settings: result.state.reminderSettings });
  })() : undefined;
  bridge.widgetResult(JSON.stringify({ requestId: request.requestId ?? null, snapshot: buildWidgetSnapshot(result.state, now),
    acknowledged: result.acknowledged, outcomes: result.outcomes, message: result.message, reminders }));
}
