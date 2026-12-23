import { protectedBookingBlock } from './schedule.mjs';

const dayEnd = 1440;
const directPeriodKinds = new Set(['free', 'work', 'study', 'other']);

export function clearCalendarTime(start, end, occupied) {
  if (start >= end) return [];
  return occupied.reduce((windows, block) => windows.flatMap(window => {
    if (block.end <= window.start || block.start >= window.end) return [window];
    return [
      ...(window.start < block.start ? [{ start: window.start, end: block.start }] : []),
      ...(block.end < window.end ? [{ start: block.end, end: window.end }] : []),
    ];
  }), [{ start, end }]);
}

function occupiedTime(day) {
  return day.clockGap ? [...day.bookings, day.clockGap] : day.bookings;
}

export function urgentCalendarTime(day, earliest) {
  return clearCalendarTime(earliest, dayEnd, [...occupiedTime(day), ...day.blocks.filter(protectedBookingBlock)]);
}

export function directPeriodTime(day, block, earliest, categorySlots) {
  const manualRelationships = block.nightPhase === 'relationships';
  if (day.closed || protectedBookingBlock(block) || block.fallback || block.reserveWorkWindow || block.categoryIds?.length && !manualRelationships ||
      (!manualRelationships && (block.protected || !directPeriodKinds.has(block.kind)))) return [];
  return clearCalendarTime(Math.max(block.start, earliest), block.end, [
    ...occupiedTime(day), ...day.blocks.filter(protectedBookingBlock), ...categorySlots,
  ]);
}

export function unallocatedCalendarTime(day, earliest) {
  if (day.closed || !day.prayers) return [];
  return clearCalendarTime(earliest, dayEnd, [...occupiedTime(day), ...day.blocks]);
}
