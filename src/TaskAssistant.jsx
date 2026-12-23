import { useEffect, useRef, useState } from 'react';
import { HistoryIcon, SquarePenIcon, ArrowRightIcon, ArrowUpIcon, BotIcon, CheckIcon, PencilIcon, SearchIcon, SettingsIcon, SparklesIcon, SquareIcon, XIcon } from 'lucide-react';
import { Avatar, AvatarBadge, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupText, InputGroupTextarea } from '@/components/ui/input-group';
import { Item, ItemContent, ItemTitle } from '@/components/ui/item';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer';
import { cn } from '@/lib/utils';
import { ConnectedAssistantsSheet } from './ConnectedAssistants.jsx';
import { AssistantSettings } from './AssistantSettings.jsx';
import { createAppAgent, localAgentOn, phoneModelStatus, readLocalAgentSettings } from './local-agent/app-agent.mjs';
import { adjustEstimate, describeAdjustment } from './duration-learning.mjs';
import { inlineTaskCategory } from './inline-task.mjs';
import { interpretTaskMessage } from './task-conversation.mjs';
import { checkAvailability, describeAvailability, describeOpenings, findOpenings } from './task-availability.mjs';
import { lifeAreas } from './life-areas.mjs';
import { clockLabel } from './schedule.mjs';
import './task-assistant.css';

const examples = ['أضف مهمة كتابة الفصل الثالث ساعتين أولوية ٤ قبل الخميس', 'هل أقدر أطلع مع الأصحاب الليلة الساعة ٩؟',
  'أنجزت ٢٠ دقيقة', 'زر أمي بكرة', 'أضف هدف إنهاء الرواية بحلول الأسبوع الجاي'];
const areaLabels = new Map(lifeAreas);
const sameTask = (first, second) => String(first.id ?? first.taskId) === String(second.id ?? second.taskId) &&
  (first.occurrenceDay ?? '') === (second.occurrenceDay ?? '');
const arabicMessage = text => /\p{Script=Arabic}/u.test(text);

function taskStatus(task, arabic) {
  const first = task.bookings?.[0];
  const done = task.done ?? 0;
  const remaining = task.remaining ?? 0;
  const time = first && `${first.day} ${clockLabel(first.start)}`;
  const figures = arabic ? `${done} د منجزة · ${remaining} د متبقية` : `${done} min done · ${remaining} min remaining`;
  const label = areaLabels.get(task.lifeArea);
  const area = label ? ` · ${arabic ? label : task.lifeArea}` : '';
  return `${task.title}${area}\n${figures}${time ? `\n${arabic ? 'أول حجز' : 'First booking'} ${time}` :
    remaining > 0 ? `\n${arabic ? 'لا يوجد حجز حاليًا' : 'No current booking'}` : ''}`;
}

function createNotes(intent, arabic) {
  const notes = [];
  if (intent.link) notes.push(arabic ? `رُبطت بهدف «${intent.link.goalTitle}»${intent.link.milestoneTitle ? ` ومرحلة «${intent.link.milestoneTitle}»` : ''}.` :
    `Linked to goal “${intent.link.goalTitle}”${intent.link.milestoneTitle ? ` and milestone “${intent.link.milestoneTitle}”` : ''}.`);
  if (intent.args.priority === 0) notes.push(arabic ? 'عاجلة: تُحجز اليوم.' : 'Urgent: booked today.');
  if (intent.args.importance) notes.push(arabic ? `الأولوية ${intent.args.importance} من ٥.` : `Priority ${intent.args.importance} of 5.`);
  if (intent.args.due) notes.push(arabic ? `آخر موعد ${intent.args.due}.` : `Due ${intent.args.due}.`);
  if (intent.args.fixedDay) notes.push(arabic ? `في يوم ${intent.args.fixedDay}.` : `On ${intent.args.fixedDay}.`);
  if (intent.relationship) {
    if (!intent.relationship.personId) notes.push(arabic ? 'لم أجد هذا الشخص في قائمة العلاقات؛ أضفه هناك ليتابع التطبيق التواصل معه.' :
      'This person is not in your relationships list yet.');
    if (intent.relationship.assumedMinutes) notes.push(arabic ? `افترضت ${intent.args.minutes} دقيقة؛ عدّلها إن احتجت.` : `Assumed ${intent.args.minutes} minutes.`);
  }
  if (intent.adjustment) notes.push(describeAdjustment(intent.adjustment, arabic));
  return notes.join('\n');
}

// The chat shows plain text: drop markdown bold and turn «* » list marks into bullets.
const plainReply = text => text.replace(/\*\*(.+?)\*\*/gs, '$1').replace(/^(\s*)[*-]\s+/gm, '$1• ').replace(/^#+\s*/gm, '');

const toolWords = { tasky_get_agenda: 'يقرأ أجندتك', tasky_list_tasks: 'يبحث في مهامك', tasky_check_availability: 'يفحص وقتك',
  tasky_find_time: 'يبحث عن وقت', tasky_list_goals: 'يقرأ أهدافك', tasky_plan_goal: 'يجهّز خطة', tasky_apply_change: 'يحفظ',
  tasky_read_guide: 'يراجع مهارته', tasky_remember: 'يتذكّر', tasky_money_summary: 'يقرأ المال',
  tasky_add_task: 'يجهّز المهمة', tasky_edit_task: 'يجهّز التعديل', tasky_defer_task: 'يجهّز التأجيل', tasky_delete_task: 'يجهّز الحذف',
  tasky_create_goal: 'يجهّز الهدف', tasky_create_milestone: 'يجهّز المرحلة', tasky_delete_goal: 'يجهّز الحذف', tasky_link_task_to_goal: 'يربط بالهدف',
  tasky_list_inbox: 'يقرأ الرسائل', tasky_list_relationships: 'يقرأ علاقاتك',
  tasky_notify: 'يكتب رسالة', tasky_preview_change: 'يجهّز المعاينة', tasky_record_progress: 'يسجّل التقدّم', tasky_set_reduced_day: 'يخفّف اليوم',
  tasky_set_task_order: 'يرتّب المهام', tasky_suggestions: 'يجهّز اقتراحات', tasky_get_context: 'يقرأ وضعك' };

// Chats stay on this device: the last 30, newest first. The model's own memory of a chat lasts while the app is open.
const chatsKey = 'tasky-chats';
const readChats = () => { try { const list = JSON.parse(localStorage.getItem(chatsKey) ?? '[]'); return Array.isArray(list) ? list : []; } catch { return []; } };
function storeChat(id, messages) {
  if (!messages.some(item => item.user)) return;
  const kept = messages.filter(item => item.text).map(({ steps, ...item }) => item);
  const chats = [{ id, updated: new Date().toISOString(), messages: kept }, ...readChats().filter(chat => chat.id !== id)].slice(0, 30);
  try { localStorage.setItem(chatsKey, JSON.stringify(chats)); } catch { /* storage full: the chat stays on screen only */ }
}
const newChatId = () => `chat-${Date.now()}`;
let openAgent = null;
let openChatId = null;
const chatDate = new Intl.DateTimeFormat('ar-SA-u-nu-arab', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

export function TaskAssistant({ close, read, readProfile, saveProfile, execute, reference, remember, connection, revokeConnection, inbox, initialTab = 'chat', unread = 0, initialText = '' }) {
  const [tab, setTab] = useState(inbox ? initialTab : 'chat');
  const [text, setText] = useState(initialText);
  const [chatId, setChatId] = useState(() => {
    if (initialText) return newChatId();
    const last = readChats()[0];
    return last && Date.now() - Date.parse(last.updated) < 6 * 3600e3 ? last.id : newChatId();
  });
  const [messages, setMessages] = useState(() => readChats().find(chat => chat.id === chatId)?.messages ?? []);
  const [showChats, setShowChats] = useState(false);
  const [showConnections, setShowConnections] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [thinking, setThinking] = useState(null);
  const [agentSettings, setAgentSettings] = useState(() => readLocalAgentSettings());
  // On the phone the model must be downloaded first; until then the simple assistant answers.
  const phone = phoneModelStatus();
  const needsDownload = Boolean(phone) && phone.state !== 'ready';
  const agentOn = localAgentOn(agentSettings) && typeof saveProfile === 'function' && !needsDownload;
  const agent = useRef(openChatId === chatId ? openAgent : null);
  useEffect(() => { storeChat(chatId, messages); }, [chatId, messages]);
  useEffect(() => { openChatId = chatId; openAgent = agent.current; });
  function openChat(id, saved = []) {
    stop.current?.abort();
    agent.current = null;
    setChatId(id);
    setMessages(saved);
    setShowChats(false);
  }
  const stop = useRef(null);
  const input = useRef(null);
  const history = useRef(null);

  function append(...entries) {
    setMessages(current => [...current, ...entries]);
    requestAnimationFrame(() => history.current?.scrollTo(0, history.current.scrollHeight));
  }

  const snapshot = () => readProfile?.() ?? null;

  function answerTime(intent, today, arabic) {
    const state = snapshot();
    if (!state?.profile) return { text: arabic ? 'قراءة الخطة غير متاحة في هذه النسخة من المساعد.' : 'The plan is not available to the assistant here.' };
    const args = intent.args;
    if (intent.type === 'availability') {
      const result = checkAvailability(state.profile, { day: args.day, start: args.start, minutes: args.minutes, now: state.now });
      return { text: describeAvailability(result, { today, assumedMinutes: args.assumedMinutes, assumedMeridiem: args.assumedMeridiem }) };
    }
    const result = findOpenings(state.profile, { day: args.dayGiven ? args.day : undefined, minutes: args.minutes, now: state.now });
    return { text: describeOpenings(result, { today, assumedMinutes: args.assumedMinutes }) };
  }

  function performRecord(intent, arabic, requestId, originalCommand) {
    const command = originalCommand ?? { type: intent.type, requestId, input: intent.args };
    const result = execute(command);
    if (!result.ok) return { text: result.error, ...(result.code === 'storage' && { retry: { intent, arabic, requestId, command } }) };
    if (intent.type === 'create-goal') return { text: arabic ? `أُضيف الهدف «${result.goal?.title ?? intent.args.title}»${intent.args.due ? ` حتى ${intent.args.due}` : ''}. أضف له مهمة أو مرحلة.` :
      `Goal “${result.goal?.title ?? intent.args.title}” added.` };
    return { text: arabic ? `أُضيفت المرحلة «${intent.args.title}» إلى هدف «${intent.link?.goalTitle ?? ''}».` : `Milestone “${intent.args.title}” added.` };
  }

  function perform(intent, tasks, arabic, requestId, confirmed = false, originalCommand) {
    const args = intent.args ?? {};
    const task = tasks.find(row => sameTask(row, args));
    if (intent.type === 'list') {
      const matching = args.day ? [...tasks.filter(row => !row.occurrenceDay), ...read(args.day).tasks].flatMap(row => {
        const bookings = row.bookings.filter(booking => booking.day === args.day);
        return bookings.length ? [{ ...row, bookings }] : [];
      }) : tasks.filter(row => row.remaining > 0 && (!args.lifeArea || row.lifeArea === args.lifeArea));
      const rows = matching.sort((first, second) =>
        (first.bookings[0]?.day ?? '￿').localeCompare(second.bookings[0]?.day ?? '￿') ||
        (first.bookings[0]?.start ?? 1440) - (second.bookings[0]?.start ?? 1440)).slice(0, 8);
      const more = matching.length > rows.length ? `\n\n${arabic ? 'مهام أخرى' : 'More tasks'} ${matching.length - rows.length}` : '';
      return { text: rows.length ? rows.map(row => taskStatus(row, arabic)).join('\n\n') + more :
        args.day ? (arabic ? 'لا توجد مهام مجدولة في هذا اليوم.' : 'There are no tasks scheduled that day.') :
          arabic ? 'لا توجد مهام متبقية.' : 'There are no remaining tasks.' };
    }
    if (intent.type === 'create-goal' || intent.type === 'create-milestone') return performRecord(intent, arabic, requestId, originalCommand);
    if (intent.type === 'query' && task) {
      remember(task);
      return { text: taskStatus(task, arabic) };
    }
    if (intent.type === 'create' && !confirmed) {
      const duplicate = tasks.find(row => !row.occurrenceDay && row.remaining > 0 &&
        row.title.localeCompare(args.title, undefined, { sensitivity: 'base' }) === 0 && row.minutes === args.minutes);
      if (duplicate) return { text: `${arabic ? 'وجدت مهمة مفتوحة بالاسم والمدة نفسيهما.' : 'I found an open task with the same title and duration.'}\n${taskStatus(duplicate, arabic)}`,
        duplicate: intent, arabic, requestId };
    }
    if (!originalCommand && intent.type !== 'create' && !task) return { text: arabic ? 'تغيّرت المهمة أو لم تعد متاحة.' : 'The task changed or is no longer available.' };
    const context = intent.link && { goalId: intent.link.goalId, ...(intent.link.milestoneId && { milestoneId: intent.link.milestoneId }) };
    const { complete, ...progress } = args;
    const command = originalCommand ?? (intent.type === 'create' ? { type: 'create', requestId, input: args, ...(context && { context }) } :
      intent.type === 'progress' ? { ...progress, minutes: progress.minutes ?? task.remaining, ...(complete && { complete: true }),
        ...(complete && progress.minutes == null && { measured: false }), type: 'progress', expectedVersion: task.version, requestId } : {
        ...args, type: intent.type === 'disrupt' ? 'defer' : intent.type, expectedVersion: task.version, requestId,
      });
    const result = execute(command);
    if (!result.ok) return { text: result.error, ...(result.code === 'storage' && { retry: { intent, arabic, requestId, command } }) };
    if (!result.task) return { text: arabic ? 'سُجّل الطلب سابقًا. المهمة حُذفت منذ ذلك الوقت.' : 'This request was already recorded. The task has since been deleted.' };
    const updated = read(result.occurrenceDay).tasks.find(row => sameTask(row, {
      id: result.task.id, occurrenceDay: result.occurrenceDay ?? args.occurrenceDay,
    }));
    if (updated) remember(updated);
    const label = intent.type === 'create' ? (arabic ? 'أُضيفت المهمة.' : 'Task added.') : intent.type === 'progress' ?
      (complete ? (arabic ? 'سُجّل إكمال المهمة.' : 'Task completed.') : (arabic ? 'سُجّل التقدّم.' : 'Progress recorded.')) :
      (arabic ? 'حُدّث موعد العمل المتبقي.' : 'Remaining work rescheduled.');
    const learned = result.learned && (arabic ?
      `تعلّمت من هذا: أخذت ${result.learned.actual} دقيقة مقابل تقدير ${result.learned.estimate}. سأستخدم ذلك في تقدير المهام المشابهة.` :
      `Noted: it took ${result.learned.actual} min against an estimate of ${result.learned.estimate}. Similar tasks will use this.`);
    const notes = intent.type === 'create' ? createNotes(intent, arabic) : '';
    return { text: [updated ? `${label}\n${taskStatus(updated, arabic)}` : label, notes, learned].filter(Boolean).join('\n') };
  }

  function withLearning(intent) {
    if (intent.type !== 'create') return intent;
    const profile = snapshot()?.profile;
    if (!profile?.durationLearning) return intent;
    const categoryId = inlineTaskCategory(profile, intent.link ?? {});
    const adjustment = adjustEstimate(profile.durationLearning, { title: intent.args.title, categoryId, minutes: intent.args.minutes });
    return adjustment ? { ...intent, args: { ...intent.args, minutes: adjustment.minutes }, adjustment } : intent;
  }

  // Rule-based reply on this device: used when the built-in model is off or cannot answer.
  function localReply(message) {
    const { tasks, today } = read();
    const profile = snapshot()?.profile;
    const arabic = arabicMessage(message);
    const parsed = interpretTaskMessage(message, { today, tasks, draft: messages.at(-1)?.pending,
      goals: profile?.goals, relationships: profile?.relationships, weekStart: profile?.settings?.weekStart ?? 6,
      selectedTaskId: reference?.id, selectedOccurrenceDay: reference?.occurrenceDay });
    const intent = withLearning(parsed);
    const requestId = crypto.randomUUID();
    const reply = intent.type === 'clarify' ? { text: intent.message, pending: intent.pending,
      choices: tasks.filter(task => intent.candidates?.some(entry => sameTask(task, entry))), requestId, arabic } :
      intent.type === 'availability' || intent.type === 'when' ? answerTime(intent, today, arabic) : perform(intent, tasks, arabic, requestId);
    return reply;
  }

  function replaceLast(entry) {
    setMessages(current => [...current.slice(0, -1), { ...current.at(-1), ...entry }]);
    requestAnimationFrame(() => history.current?.scrollTo(0, history.current.scrollHeight));
  }

  // The built-in model: one conversation per open sheet, over the live profile.
  async function askAgent(message) {
    agent.current ??= createAppAgent({ read: () => readProfile().profile, save: next => saveProfile(next, true),
      now: () => readProfile().now, settings: agentSettings });
    append({ text: message, user: true }, { text: '', hermes: true, steps: [] });
    setThinking('يفكّر…');
    stop.current = new AbortController();
    try {
      const turn = await agent.current.send(message, { signal: stop.current.signal,
        onEvent: item => {
          if (item.type !== 'tool') return;
          const word = toolWords[item.name] ?? 'يعمل';
          setThinking(`${word}…`);
          setMessages(current => {
            const last = current.at(-1);
            if (!last?.hermes || last.steps?.at(-1) === word) return current;
            return [...current.slice(0, -1), { ...last, steps: [...(last.steps ?? []), word] }];
          });
        } });
      replaceLast({ text: plainReply(turn.reply) || 'لم يرسل النموذج نصًا.' });
    } catch (error) {
      if (error.name === 'AbortError') { replaceLast({ text: 'أُوقف.', problem: true }); return; }
      const garbled = /parse tool|tool call|INVALID_ARGUMENT|nativeSendMessage/i.test(error.message ?? '');
      replaceLast({ text: garbled ? 'تعثّر النموذج في خطوته ولم يكمل. أعد المحاولة، أو اكتب الطلب بصيغة أبسط.' :
        `لم يرد النموذج: ${error.message.slice(0, 120)}`, problem: true, resend: message });
    } finally {
      stop.current = null;
      setThinking(null);
    }
  }

  function send(event, typed = text) {
    event?.preventDefault();
    const message = typed.trim();
    if (!message || thinking) return;
    setText('');
    if (agentOn) { void askAgent(message); return; }
    append({ text: message, user: true }, localReply(message));
  }

  function choose(reply, choice) {
    const { tasks } = read();
    const task = tasks.find(row => sameTask(row, choice));
    if (!task || task.version !== choice.version) {
      append({ text: reply.arabic ? 'تغيّرت المهمة. أعد إرسال الطلب لرؤية حالتها الآن.' : 'The task changed. Send the request again to use its latest state.' });
      return;
    }
    const intent = { ...reply.pending, args: { ...reply.pending.args, taskId: task.id, occurrenceDay: task.occurrenceDay } };
    append(perform(intent, tasks, reply.arabic, reply.requestId));
  }

  // Escape closes the chat, unless a sheet opened from it is on top.
  useEffect(() => {
    const key = event => { if (event.key === 'Escape' && !showSettings && !showConnections) close(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [close, showSettings, showConnections]);
  useEffect(() => { history.current?.scrollTo(0, history.current.scrollHeight); }, [messages]);

  const last = messages.at(-1);
  // A preview from the model ends with «أوافق؟»: answer it with one tap.
  const awaitingApproval = !thinking && last && !last.user && /أوافق[؟?]\s*$/.test(last.text ?? '');
  return <>
    <div className="fixed inset-0 z-40 mx-auto flex max-w-2xl flex-col bg-background" role="dialog" aria-modal="true" aria-label="المساعد">
      <header className="flex items-center gap-3 border-b px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
        <Button variant="ghost" size="icon-lg" onClick={close} aria-label="رجوع"><ArrowRightIcon /></Button>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-lg font-semibold">المساعد</span>
          <span className="truncate text-xs text-muted-foreground">{agentOn ? 'يعمل على جهازك بلا إنترنت' : 'المساعد البسيط'}</span>
        </div>
        <Button variant="ghost" size="icon-lg" aria-label="المحادثات السابقة" aria-haspopup="dialog" onClick={() => setShowChats(true)}><HistoryIcon /></Button>
        <Button variant="ghost" size="icon-lg" aria-label="محادثة جديدة" disabled={!messages.length} onClick={() => openChat(newChatId())}><SquarePenIcon /></Button>
        <Button variant="ghost" size="icon-lg" aria-label="إعدادات المساعد" aria-haspopup="dialog" onClick={() => setShowSettings(true)}><BotIcon /></Button>
        <Button variant="ghost" size="icon-lg" aria-label="المساعدون المتصلون" aria-haspopup="dialog" onClick={() => setShowConnections(true)}><SettingsIcon /></Button>
      </header>
      {inbox && <div className="px-4 pt-3">
        <Tabs value={tab} onValueChange={value => setTab(String(value))}>
          <TabsList variant="line" className="w-full">
            <TabsTrigger value="chat">المحادثة</TabsTrigger>
            <TabsTrigger value="inbox">الرسائل{unread > 0 && <Badge className="ms-1 h-4 min-w-4 px-1 text-[10px]">{unread}</Badge>}</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>}
      {tab === 'inbox' ? <div className="flex-1 overflow-y-auto px-4 py-4">{inbox}</div> :
      <div ref={history} className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-4" role="log" aria-label="المحادثة" aria-live="polite">
        {messages.length === 0 && <div className="mt-auto flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <p className="text-2xl font-bold">اطلب بكلماتك</p>
            <p className="max-w-[40ch] text-sm text-muted-foreground">{agentOn ? 'يقرأ أجندتك ويقترح التعديل، ولا يحفظ شيئًا قبل أن توافق.' :
              'أضف مهمة أو هدفًا، اسأل «هل أقدر…؟» أو «متى أقدر…؟»، أو سجّل ما أنجزت.'}</p>
            {needsDownload && localAgentOn(agentSettings) && <Button className="mt-2 self-start" onClick={() => setShowSettings(true)}>نزّل المساعد الذكي (مرة واحدة)</Button>}
          </div>
          <div className="divide-y divide-border border-y border-border">
            {examples.map(example => <button key={example} type="button" className="block w-full py-3 text-start text-sm hover:text-primary"
              onClick={() => { setText(example); input.current?.focus(); }}>{example}</button>)}
          </div>
        </div>}
        {messages.map((reply, index) => <div key={index} className={cn('flex flex-col gap-2', reply.user ? 'items-start' : 'items-end')}>
          {reply.steps?.length > 0 && <div className="flex flex-wrap justify-end gap-1.5">
            {reply.steps.map(step => <Badge key={step} variant="outline" className="text-muted-foreground"><SearchIcon data-icon="inline-start" />{step}</Badge>)}
          </div>}
          {reply.text || !reply.hermes ? <p dir="auto" className={cn('max-w-[85%] whitespace-pre-line rounded-2xl px-4 py-2.5 text-sm leading-relaxed',
            reply.user ? 'rounded-es-md bg-primary text-primary-foreground' : 'rounded-ee-md bg-muted',
            reply.problem && 'bg-destructive/10 text-destructive')}>
            {reply.local && <Badge variant="secondary" className="mb-1 me-1">المساعد البسيط</Badge>}{reply.text}
          </p> : <div className="flex gap-1 rounded-2xl bg-muted px-4 py-3" aria-label={thinking ?? 'يفكّر'}>
            {[0, 1, 2].map(dot => <span key={dot} className="size-1.5 animate-bounce rounded-full bg-muted-foreground" style={{ animationDelay: `${dot * 120}ms` }} />)}
          </div>}
          {index === messages.length - 1 && reply.pending && reply.choices?.map(choice => <Button key={JSON.stringify([choice.id, choice.occurrenceDay])}
            variant="outline" size="sm" onClick={() => choose(reply, choice)}><bdi>{choice.title}{choice.occurrenceDay && ` · ${choice.occurrenceDay}`}</bdi></Button>)}
          {index === messages.length - 1 && reply.duplicate && <Button variant="outline" size="sm"
            onClick={() => append(perform(reply.duplicate, read().tasks, reply.arabic, reply.requestId, true))}>
            {reply.arabic ? 'أضف مهمة أخرى بالاسم نفسه' : 'Add another task with this title'}
          </Button>}
          {index === messages.length - 1 && reply.resend && <Button variant="outline" size="sm" onClick={() => send(null, reply.resend)}>أعد المحاولة</Button>}
          {index === messages.length - 1 && reply.retry && <Button variant="outline" size="sm" onClick={() => {
            const retry = reply.retry;
            append(perform(retry.intent, read().tasks, retry.arabic, retry.requestId, true, retry.command));
          }}>{reply.retry.arabic ? 'أعد المحاولة' : 'Retry'}</Button>}
        </div>)}
        {awaitingApproval && <div className="flex gap-2 self-stretch">
          <Button className="flex-1" onClick={() => send(null, 'أوافق')}><CheckIcon data-icon="inline-start" />أوافق</Button>
          <Button variant="outline" onClick={() => { setText('عدّل: '); input.current?.focus(); }}><PencilIcon data-icon="inline-start" />عدّل</Button>
          <Button variant="ghost" onClick={() => send(null, 'لا')}><XIcon data-icon="inline-start" />لا</Button>
        </div>}
      </div>}
      {tab === 'chat' && <form className="px-3 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))]" onSubmit={send}>
        <InputGroup>
          <label className="sr-only" htmlFor="task-assistant-message">رسالة إلى المساعد</label>
          <InputGroupTextarea ref={input} id="task-assistant-message" value={text} maxLength={500} rows={1} dir="auto" autoComplete="off"
            placeholder="اكتب طلبك…" onChange={event => setText(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) send(event); }} />
          <InputGroupAddon align="block-end">
            <InputGroupText className="text-xs">{thinking ?? (agentOn ? 'لا يحفظ شيئًا قبل موافقتك' : '')}</InputGroupText>
            {thinking && stop.current ?
              <InputGroupButton variant="outline" size="icon-xs" className="ms-auto rounded-full" aria-label="إيقاف" onClick={() => stop.current?.abort()}><SquareIcon /></InputGroupButton> :
              <InputGroupButton type="submit" variant="default" size="icon-xs" className="ms-auto rounded-full" aria-label="إرسال" disabled={!text.trim() || Boolean(thinking)}><ArrowUpIcon /></InputGroupButton>}
          </InputGroupAddon>
        </InputGroup>
      </form>}
    </div>
    <Drawer open={showChats} onOpenChange={setShowChats}>
      <DrawerContent className="mx-auto max-w-lg">
        <DrawerHeader><DrawerTitle>المحادثات السابقة</DrawerTitle><DrawerDescription>محفوظة على هذا الجهاز فقط.</DrawerDescription></DrawerHeader>
        <div className="max-h-[60dvh] overflow-y-auto px-4 pb-6">
          {readChats().length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">لا محادثات بعد.</p> :
          <div className="divide-y divide-border">{readChats().map(chat => <button key={chat.id} type="button" onClick={() => openChat(chat.id, chat.messages)}
            className="flex w-full flex-col gap-0.5 py-3 text-start" aria-current={chat.id === chatId || undefined}>
            <span className="truncate font-medium" dir="auto">{chat.messages.find(item => item.user)?.text ?? 'محادثة'}</span>
            <span className="text-xs text-muted-foreground">{chatDate.format(new Date(chat.updated))}{chat.id === chatId && '، المفتوحة الآن'}</span>
          </button>)}</div>}
        </div>
      </DrawerContent>
    </Drawer>
    {showConnections && <ConnectedAssistantsSheet close={() => setShowConnections(false)} connection={connection} revoke={revokeConnection} />}
    {showSettings && <AssistantSettings close={() => setShowSettings(false)} changed={() => { setAgentSettings(readLocalAgentSettings()); agent.current = null; }} />}
  </>;
}
