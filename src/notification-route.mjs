export function notificationFragment(route, target) {
  const value = typeof target === 'string' ? target : '';
  if (route === 'today' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return 'today?view=day&day=' + encodeURIComponent(value);
  if ((route === 'tasks' || route === 'habits') && /^[A-Za-z0-9_-]{1,100}(?:~\d{4}-\d{2}-\d{2})?$/.test(value)) {
    return route + '?task=' + encodeURIComponent(value);
  }
  if (route === 'worship' && /^(?:fajr|dhuhr|asr|maghrib|isha|qiyam)$/.test(value)) return 'worship?prayer=' + value;
  if (route === 'quran' && /^quran-[A-Za-z0-9_-]{1,100}~\d{4}-\d{2}-\d{2}$/.test(value)) return 'quran?session=' + encodeURIComponent(value);
  return ['today', 'week', 'tasks', 'quran', 'training', 'habits', 'notifications', 'muhasaba', 'worship'].includes(route) ? route : 'today';
}
