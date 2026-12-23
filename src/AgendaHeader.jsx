import { useRef, useState } from 'react';
import { CalendarDays, CircleHelp, Feather, ListTodo, MapPin, MessageCircle, Play, Plus, Settings, Wallet } from 'lucide-react';
import { Field, Sheet } from './components.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerDescription } from '@/components/ui/drawer';
import { Item, ItemContent, ItemGroup, ItemMedia, ItemSeparator, ItemTitle } from '@/components/ui/item';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { TaskyDate } from './TaskyNavigation.jsx';
import './agenda-header.css';

const calendarViews = [['day', 'اليوم'], ['week', 'الأسبوع'], ['month', 'الشهر']];
const taskViews = [['goals', 'الهدف'], ['priority', 'الأولوية'], ['category', 'التصنيف'], ['tree', 'الشجرة']];

// One header control: the focus triangle by default. Swipe it down (or ArrowDown) to turn it into the
// single + of the current view; swipe down again to cycle the view's other additions; swipe up to return to the triangle.
export function AgendaPrimaryAction({ adding, setAdding, running, openFocus, options = [] }) {
  const pointer = useRef(null);
  const suppressClick = useRef(false);
  const [optionIndex, setOptionIndex] = useState(0);
  const option = options.length ? options[optionIndex % options.length] : null;
  const add = Boolean(adding && option);
  const label = add ? option.label : running ? 'جلسة التركيز الجارية' : 'جلسة التركيز';
  const hint = !options.length ? label : add ? `${label} · اسحب للأعلى للتركيز${options.length > 1 ? '، وللأسفل لإضافة أخرى' : ''}` :
    `${label} · اسحب للأسفل للإضافة`;
  const slide = direction => {
    if (!options.length) return;
    if (direction < 0) { setAdding(false); setOptionIndex(0); return; }
    if (!add) setAdding(true);
    else if (options.length > 1) setOptionIndex(index => (index + 1) % options.length);
  };
  return <button type="button" className="agenda-primary-action" aria-label={label} title={hint}
    aria-haspopup="dialog" aria-keyshortcuts={options.length ? 'ArrowDown ArrowUp' : undefined}
    data-help="header-create" data-add={add || undefined} data-running={running || undefined} onPointerDown={event => {
      pointer.current = null;
      suppressClick.current = false;
      if (!options.length || event.button !== 0 || !event.isPrimary) return;
      pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }} onPointerCancel={() => { pointer.current = null; }} onPointerUp={event => {
      const start = pointer.current;
      pointer.current = null;
      if (!start || start.id !== event.pointerId) return;
      const vertical = event.clientY - start.y;
      if (Math.abs(vertical) < 22 || Math.abs(vertical) <= Math.abs(event.clientX - start.x)) return;
      suppressClick.current = true;
      slide(vertical > 0 ? 1 : -1);
    }} onKeyDown={event => {
      if (!options.length || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      slide(event.key === 'ArrowDown' ? 1 : -1);
    }} onClick={event => {
      if (event.detail && suppressClick.current) { suppressClick.current = false; return; }
      (add ? option.action : openFocus)();
    }}>
    {add ? <Plus size={24} aria-hidden="true" /> : <Play size={21} aria-hidden="true" />}
    {add && <small>{option.text}</small>}
  </button>;
}

const sections = [
  ['calendar', 'التقويم', CalendarDays], ['tasks', 'المهام', ListTodo], ['money', 'المال', Wallet],
];

function Control({ label, icon: Icon, action, active, disabled, text, badge }) {
  const iconOnly = Icon && !text;
  return <Button variant={active ? 'secondary' : 'ghost'} size={iconOnly ? 'icon-lg' : 'sm'} type="button"
    className={cn('agenda-header-control relative', !active && 'text-muted-foreground')}
    aria-label={badge ? `${label} — ${badge} جديدة` : label} title={label} aria-pressed={active} disabled={disabled} onClick={action}>
    {Icon && <Icon aria-hidden="true" />}{(!Icon || text) && <span>{text ?? label}</span>}
    {badge > 0 && <Badge className="absolute -top-1 -end-1 h-4 min-w-4 px-1 text-[10px]">{badge}</Badge>}
  </Button>;
}

export function AgendaHeaderNavigation({ section, navigate }) {
  const active = section;
  return <nav className="agenda-spaces" aria-label="مساحات Tasky">
    {sections.map(([id, label, icon]) => <Control key={id} label={label} text={label} icon={icon}
      active={active === id} action={() => navigate(id)} />)}
  </nav>;
}

const sectionTitles = { calendar: 'التقويم', tasks: 'المهام', money: 'المال', settings: 'الإعدادات' };

// Header line one: where you are, in a large title, with the date line under it on the calendar.
export function AgendaHeaderTitle({ section, children }) {
  return <div className="agenda-header-title">
    <p className="agenda-header-name text-2xl font-bold">{sectionTitles[section] ?? ''}</p>
    {children}
  </div>;
}

// Bottom bar: the three spaces, a round + in the middle and the focus session. The + runs the view's one addition,
// or opens a short list when the view has several (مهمة، هدف، مرحلة… / مصروف، دخل…).
export function AgendaBottomBar({ section, navigate, options = [], running, openFocus }) {
  const [choosing, setChoosing] = useState(false);
  const [calendar, tasks, money] = sections;
  const tab = ([id, label, Icon]) => <Button key={id} variant="ghost" type="button" aria-current={section === id ? 'page' : undefined}
    className={cn('agenda-bottom-tab h-auto flex-1 flex-col gap-1 py-1.5 text-[11px]', section === id ? 'text-primary' : 'text-muted-foreground')}
    onClick={() => navigate(id)}><Icon className="size-5" aria-hidden="true" /><span>{label}</span></Button>;
  const add = () => options.length === 1 ? options[0].action() : setChoosing(true);
  return <>
    <nav className="agenda-bottom-bar fixed inset-x-0 bottom-0 z-30 flex items-center gap-1 border-t bg-background/85 px-2 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md"
      aria-label="مساحات Tasky">
      {tab(calendar)}{tab(tasks)}
      <Button type="button" size="icon-lg" className="agenda-bottom-add mx-1 size-13 rounded-2xl shadow-lg shadow-primary/25" data-help="header-create"
        aria-label={options.length === 1 ? options[0].label : 'إضافة'} disabled={!options.length} aria-haspopup="dialog" onClick={add}><Plus className="size-6" aria-hidden="true" /></Button>
      {tab(money)}
      <Button variant="ghost" type="button" data-running={running || undefined} onClick={openFocus}
        className={cn('agenda-bottom-tab h-auto flex-1 flex-col gap-1 py-1.5 text-[11px]', running ? 'text-primary' : 'text-muted-foreground')}
        aria-label={running ? 'جلسة التركيز الجارية' : 'جلسة التركيز'}><Play className="size-5" aria-hidden="true" /><span>{running ? 'جارية' : 'ابدأ'}</span></Button>
    </nav>
    <Drawer open={choosing} onOpenChange={setChoosing}>
      <DrawerContent className="mx-auto max-w-lg">
        <DrawerHeader><DrawerTitle>إضافة</DrawerTitle><DrawerDescription>ماذا تريد أن تضيف؟</DrawerDescription></DrawerHeader>
        <div className="px-4 pb-6"><ItemGroup className="overflow-hidden rounded-xl border bg-card">
          {options.map((option, index) => <div key={option.label}>
            {index > 0 && <ItemSeparator />}
            <Item size="sm" className="text-start" render={<button type="button" onClick={() => { setChoosing(false); option.action(); }} />}>
              <ItemMedia variant="icon"><Plus /></ItemMedia>
              <ItemContent><ItemTitle>{option.text}</ItemTitle></ItemContent>
            </Item>
          </div>)}
        </ItemGroup></div>
      </DrawerContent>
    </Drawer>
  </>;
}

export function AgendaHeaderTools({ section, assistant, settings, tour, unread = 0 }) {
  return <div className="agenda-header-tools flex items-center gap-0.5">
    {tour && <Control label="جولة Tasky" icon={CircleHelp} action={tour} />}
    <Control label="مساعد المهام" icon={MessageCircle} action={assistant} badge={unread > 0 ? Math.min(unread, 99) : 0} />
    <Control label="الإعدادات" icon={Settings} action={settings} active={section === 'settings'} />
  </div>;
}

export function AgendaContextBar({ section, mode, changeMode, view, changeView, date, weekStart, stepDate, context = [],
  location, provisionalLocation, locate, locating, dayControl, reducedDay = false, toggleReducedDay, part = 'all' }) {
  const calendar = section === 'calendar';
  const tasks = section === 'tasks';
  const choices = part === 'meta' ? [] : calendar ? calendarViews : tasks ? taskViews : [];
  const shownContext = part === 'meta' ? [] : context;
  const meta = part !== 'tabs';
  const active = calendar ? view : mode;
  if (!choices.length && !shownContext.length && !(meta && (calendar || dayControl))) return null;
  const controls = items => items.map(item => <Control key={item.label} {...item} />);
  return <div className={part === 'meta' ? 'agenda-title-meta' : 'agenda-context-bar'}>
    {choices.length > 0 && <Tabs value={active} onValueChange={id => (calendar ? changeView : changeMode)(id)} className="flex-1">
      <TabsList variant="line" className="agenda-context-tabs w-full" aria-label="العرض">
        {choices.map(([id, label]) => <TabsTrigger key={id} value={id}>{label}</TabsTrigger>)}
      </TabsList>
    </Tabs>}
    {shownContext.length > 0 && <Tabs value={shownContext.find(item => item.active)?.label ?? ''} className="flex-1"
      onValueChange={label => shownContext.find(item => item.label === label)?.action()}>
      <TabsList variant="line" className="w-full" aria-label="عرض المساحة">
        {shownContext.map(item => <TabsTrigger key={item.label} value={item.label}>{item.label}</TabsTrigger>)}
      </TabsList>
    </Tabs>}
    {meta && calendar && <div className="agenda-calendar-meta">
      <TaskyDate date={date} view={view} weekStart={weekStart} step={stepDate} />
      {view === 'day' && toggleReducedDay && <button type="button" className="agenda-reduced-day" aria-label="يوم مخفّف" aria-pressed={reducedDay}
        title={reducedDay ? 'يوم مخفّف: كل مهمة تأخذ حدّها الأدنى · اضغط للإلغاء' : 'يوم مخفّف: احجز لكل مهمة حدّها الأدنى بدل كامل وقتها'}
        onClick={toggleReducedDay}><Feather size={17} aria-hidden="true" /></button>}
      <button type="button" className="agenda-location-button" aria-label={`تتبّع الموقع · ${location?.title ?? 'الموقع'}${provisionalLocation ? ' (مبدئي)' : ''}`}
        title={provisionalLocation ? 'موقع مبدئي · اضغط لتحديد موقعك' : 'المدينة · تتبّع الموقع'} data-provisional={provisionalLocation || undefined}
        onClick={locate} disabled={locating} aria-busy={locating || undefined}>
        <MapPin size={16} aria-hidden="true" />
        <span dir="auto">{locating ? 'جارٍ التحديد' : location?.title ?? 'الموقع'}</span>
      </button>
    </div>}
    {meta && !calendar && dayControl && <div className="agenda-calendar-meta">
      <TaskyDate date={dayControl.date} view="day" weekStart={weekStart} step={dayControl.step} />
    </div>}
  </div>;
}

export function AgendaQuickTask({ context, minutes, close, save, details }) {
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  return <Sheet title="إضافة مهمة" close={close} onSubmit={event => {
    event.preventDefault();
    if (!title.trim()) return;
    const issue = save(title.trim());
    if (issue) setError(issue);
  }} footer={<div className="inline-actions">
    <button type="submit" className="button button-primary" disabled={!title.trim()}>حفظ</button>
    <button type="button" className="button button-quiet" onClick={() => details(title.trim())}>خيارات المهمة</button>
  </div>}>
    <div className="stack">
      <Field label="اسم المهمة"><input autoFocus required maxLength={120} dir="auto" value={title}
        onChange={event => { setTitle(event.target.value); setError(''); }} /></Field>
      {context && <small dir="auto">{context}</small>}
      <small>التقدير المبدئي {minutes.toLocaleString('ar-SA')} د</small>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </Sheet>;
}
