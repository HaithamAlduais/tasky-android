// Native date and time inputs follow the browser's locale (mm/dd/yyyy on an English device). This shows every date input's
// value in Arabic instead: `data-ar-date` holds the Arabic text and layout.css draws it over the hidden native text.
const formatter = new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-arab', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
});

const timeFormatter = new Intl.DateTimeFormat('ar-SA-u-nu-arab', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });

export function arabicTimeText(value) {
  const match = /^(\d{2}):(\d{2})/.exec(value ?? '');
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return 'اختر الوقت';
  return timeFormatter.format(new Date(Date.UTC(2000, 0, 1, Number(match[1]), Number(match[2]))));
}

export function arabicDateText(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return 'اختر التاريخ';
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? 'اختر التاريخ' : formatter.format(date);
}

const selector = 'input[type=date], input[type=time]';

function label(input) {
  const text = input.type === 'time' ? arabicTimeText(input.value) : arabicDateText(input.value);
  if (input.dataset.arDate !== text) input.dataset.arDate = text;
}

export function watchArabicDateInputs(root = document) {
  const scan = () => root.querySelectorAll(selector).forEach(label);
  const update = event => { if (event.target?.matches?.(selector)) label(event.target); };
  let frame = 0;
  const schedule = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; scan(); });
  };
  const observer = new MutationObserver(schedule);
  observer.observe(root.body ?? root, { childList: true, subtree: true, attributes: true, attributeFilter: ['value'] });
  root.addEventListener('input', update, true);
  root.addEventListener('change', update, true);
  scan();
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    root.removeEventListener('input', update, true);
    root.removeEventListener('change', update, true);
  };
}
