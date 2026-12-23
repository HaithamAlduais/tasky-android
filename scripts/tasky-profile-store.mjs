// Serves a real agenda backup file (the app's «tasky-agenda» export) to the MCP operations, and writes changes back
// to the same file atomically: write a sibling temp file, then rename over the original. Every write checks that the
// file still has the revision the change was previewed against, so an edit made elsewhere is never overwritten.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { agendaBackupSnapshot, applyAgendaBackup, createAgendaBackup, readAgendaBackup } from '../src/agenda-backup.mjs';
import { prepareAppAgenda } from '../src/profile.mjs';
import { freshState } from '../src/state.mjs';

const extension = 'taskyMcp'; // top-level key the app's importer ignores; holds what the agenda format has no field for.
const keptReceipts = 100;
const revisionOf = text => `f-${createHash('sha256').update(text).digest('hex').slice(0, 16)}`;

function newest(receipts, limit) {
  const entries = Object.entries(receipts ?? {});
  if (entries.length <= limit) return receipts ?? {};
  return Object.fromEntries(entries.sort(([, first], [, second]) => (first.appliedAt ?? 0) - (second.appliedAt ?? 0)).slice(-limit));
}

export function profileFromBackup(text, now = new Date()) {
  const { agenda } = readAgendaBackup(text);
  const base = freshState();
  let profile = applyAgendaBackup(base, agenda, agendaBackupSnapshot(base), now);
  if (profile.settings.location == null) profile = prepareAppAgenda(profile, now);
  const record = JSON.parse(text.replace(/^﻿/, ''));
  const extra = record[extension] && typeof record[extension] === 'object' ? record[extension] : {};
  return {
    ...profile,
    ...(extra.receipts && typeof extra.receipts === 'object' && { taskyMcpReceipts: extra.receipts }),
    ...(extra.actionReceipts && typeof extra.actionReceipts === 'object' && { taskActionReceipts: extra.actionReceipts }),
    ...(extra.durationLearning && typeof extra.durationLearning === 'object' && { durationLearning: extra.durationLearning }),
    ...(Array.isArray(extra.inbox) && { inbox: extra.inbox }),
  };
}

export function backupFromProfile(profile, now = new Date()) {
  const record = JSON.parse(createAgendaBackup(profile, now));
  record[extension] = {
    receipts: newest(profile.taskyMcpReceipts, keptReceipts),
    actionReceipts: newest(profile.taskActionReceipts, keptReceipts),
    ...(profile.durationLearning && { durationLearning: profile.durationLearning }),
    ...(Array.isArray(profile.inbox) && { inbox: profile.inbox }),
  };
  const text = JSON.stringify(record, null, 1);
  readAgendaBackup(text); // same size and shape limits as the app's import
  return text;
}

export function createBackupFileStore(path, { now = () => new Date() } = {}) {
  const file = resolve(path);
  if (!existsSync(file)) throw Error(`No agenda backup at ${file}. Save one from Tasky («النسخ الاحتياطي» → «حفظ نسخة») first.`);
  const readText = () => readFileSync(file, 'utf8');
  // Fail at start, not on the first tool call, when the file is not a Tasky agenda backup.
  profileFromBackup(readText(), now());

  function read() {
    const text = readText();
    return { profile: profileFromBackup(text, now()), revision: revisionOf(text) };
  }

  function commit(expectedRevision, next) {
    if (revisionOf(readText()) !== expectedRevision) return null;
    const text = backupFromProfile(next, now());
    const staging = join(dirname(file), `.${basename(file)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
    try {
      writeFileSync(staging, text, { mode: 0o600, flush: true });
      // A last check just before the swap narrows the window for an edit made elsewhere in the meantime.
      if (revisionOf(readText()) !== expectedRevision) return null;
      renameSync(staging, file);
    } finally {
      if (existsSync(staging)) unlinkSync(staging);
    }
    return read();
  }

  return { path: file, read, commit, close() {} };
}
