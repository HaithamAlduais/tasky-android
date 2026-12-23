import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Braces, CalendarClock, ChartColumn, Check, CircleCheck, ClipboardList, Code, Compass, Dumbbell, Flag, GraduationCap,
  Hammer, Handshake, Hourglass, Layers, Link2, ListChecks, Lock, Maximize, Megaphone, Palette, PenLine, Pencil, Play, Presentation, Repeat,
  Rocket, RotateCcw, Send, Smartphone, Sparkles, SpellCheck, Target, User, Users, WandSparkles, X, Zap, ZoomIn, ZoomOut } from 'lucide-react';
import { Sheet } from './components.jsx';
import { goalDetails, goalTypes } from './goal-structure.mjs';
import { dateLabel, mins, num } from './state.mjs';
import { orderedTaskGoals } from './task-backlog.mjs';
import { linksForTask } from './task-links.mjs';
import { edgePath, goalTree, stageKey, treeLayout, withSavedPositions } from './skill-tree.mjs';
import './skill-tree.css';

const typeLook = {
  practical: { icon: Hammer, note: 'هدف عملي: تسليمات متتابعة حتى يكتمل العمل.' },
  learning: { icon: GraduationCap, note: 'هدف علمي: أساسيات، ثم تطبيق، ثم مشروع يثبت ما تعلّمته.' },
  distribution: { icon: Megaphone, note: 'هدف انتشاري: إيقاع ثابت من مهام متكررة ومحطات وصول.' },
};
const goalIcon = goal => typeLook[goalDetails(goal).goalType]?.icon ?? Target;
const typeName = goal => goalTypes[goalDetails(goal).goalType] ?? 'هدف';

const taskIcons = [[/فصل|كتابة|مسودة|اكتب/, PenLine], [/تدقيق|لغوي|مراجعة لغوية/, SpellCheck], [/دورة|درس|محاضرة|كورس/, GraduationCap],
  [/غلاف|تصميم|رسم/, Palette], [/مراسلة|إرسال|تسليم|راسل/, Send], [/javascript|برمج|كود|code/i, Code], [/دوال|دالة/, Braces],
  [/تمارين|تمرين|رياضة/, Dumbbell], [/تطبيق|app/i, Smartphone], [/جمهور|ناس/, Users], [/منشور|نشر|إعلان/, Megaphone],
  [/تعاون|شراكة/, Handshake], [/أرقام|إحصاء|تحليل/, ChartColumn], [/مشروع/, Rocket], [/عرض|تقديم/, Presentation],
  [/نطاق|هدف/, Target], [/خطة|تخطيط/, ClipboardList], [/قراءة|كتاب|مصادر/, BookOpen], [/تحدي|تحدٍّ/, Zap], [/مراجعة/, CircleCheck]];
const iconForTask = (task, goal) => taskIcons.find(([pattern]) => pattern.test(task.title ?? ''))?.[1] ?? (goal ? goalIcon(goal) : Compass);
const dayMonth = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const shortDate = day => dayMonth.format(new Date(`${day}T12:00:00Z`));
const short = (text = '', limit = 14) => text.length > limit ? `${text.slice(0, limit - 1)}…` : text;

const LAYOUT_KEY = 'tasky-tree-layout-2';
const GOAL_KEY = 'tasky-tree-goal';
const readStore = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const writeStore = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage may be off */ } };

// Pan with one finger, pinch or wheel to zoom, drag a [data-drag] node, tap a [data-node], long-press to start picking.
function useMapGestures(svgRef, contentRef, viewKey, handlers) {
  const cam = useRef(null);
  const live = useRef(handlers);
  live.current = handlers;
  const apply = () => {
    const svg = svgRef.current;
    if (!svg || !cam.current) return;
    const box = svg.getBoundingClientRect();
    const height = cam.current.w * (box.height / box.width || 1.2);
    svg.setAttribute('viewBox', `${(cam.current.x - cam.current.w / 2).toFixed(1)} ${(cam.current.y - height / 2).toFixed(1)} ${cam.current.w.toFixed(1)} ${height.toFixed(1)}`);
  };
  const fit = () => {
    const svg = svgRef.current;
    const content = contentRef.current;
    if (!svg || !content) return;
    const bounds = content.getBBox();
    const box = svg.getBoundingClientRect();
    const aspect = box.height / box.width || 1.2;
    cam.current = { key: viewKey, x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2,
      w: Math.max(620, Math.max(bounds.width, bounds.height / aspect) * 1.08) };
    apply();
  };
  const zoom = factor => {
    if (!cam.current) return;
    cam.current.w = Math.min(4000, Math.max(220, cam.current.w * factor));
    apply();
  };
  useLayoutEffect(() => { if (!cam.current || cam.current.key !== viewKey) fit(); else apply(); });
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return undefined;
    const points = new Map();
    let gesture = null;
    let pinch = 0;
    const scale = () => cam.current.w / svg.getBoundingClientRect().width;
    const spread = () => { const [a, b] = [...points.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    const down = event => {
      if (event.button > 0) return;
      points.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (points.size === 2) { pinch = spread(); clearTimeout(gesture?.timer); gesture = null; return; }
      const target = event.target.closest?.('[data-node]');
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: 0, node: target?.dataset.node,
        drag: target?.hasAttribute('data-drag') ? target : null, dx: 0, dy: 0 };
      if (target) gesture.timer = setTimeout(() => {
        if (gesture && gesture.moved < 8) { gesture.pressed = true; live.current.onLongPress?.(gesture.node); }
      }, 520);
      try { svg.setPointerCapture?.(event.pointerId); } catch { /* a pointer that already ended */ }
    };
    const move = event => {
      const point = points.get(event.pointerId);
      if (!point || !cam.current) return;
      const last = { ...point };
      points.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (points.size === 2) {
        const distance = spread();
        if (distance && pinch) zoom(pinch / distance);
        pinch = distance;
        return;
      }
      if (!gesture || gesture.id !== event.pointerId) return;
      gesture.moved += Math.abs(event.clientX - last.x) + Math.abs(event.clientY - last.y);
      if (gesture.moved < 8) return;
      clearTimeout(gesture.timer);
      const k = scale();
      if (gesture.drag && live.current.canDrag) {
        gesture.dx = (event.clientX - gesture.x) * k;
        gesture.dy = (event.clientY - gesture.y) * k;
        gesture.dragging = true;
        live.current.onDragMove?.(gesture.node, gesture.dx, gesture.dy, gesture.drag);
      } else {
        cam.current.x -= (event.clientX - last.x) * k;
        cam.current.y -= (event.clientY - last.y) * k;
        apply();
      }
    };
    const up = event => {
      points.delete(event.pointerId);
      if (!gesture || gesture.id !== event.pointerId) return;
      clearTimeout(gesture.timer);
      if (gesture.dragging) live.current.onDragEnd?.(gesture.node, gesture.dx, gesture.dy);
      else if (gesture.moved < 8 && gesture.node && !gesture.pressed && event.type === 'pointerup') live.current.onTap?.(gesture.node);
      gesture = null;
    };
    const wheel = event => { event.preventDefault(); zoom(event.deltaY > 0 ? 1.12 : 0.89); };
    svg.addEventListener('pointerdown', down);
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);
    svg.addEventListener('wheel', wheel, { passive: false });
    return () => {
      clearTimeout(gesture?.timer);
      svg.removeEventListener('pointerdown', down);
      svg.removeEventListener('pointermove', move);
      svg.removeEventListener('pointerup', up);
      svg.removeEventListener('pointercancel', up);
      svg.removeEventListener('wheel', wheel);
    };
  }, []);
  return { zoom, fit };
}

function MapFrame({ svgRef, contentRef, controls, actions, children, hint, label, backdrop }) {
  return <div className="st-map-block">
    <div className="st-map-bar"><div className="st-map-actions">{actions}</div><div className="st-map-tools">{controls}</div></div>
    <div className="st-map">
      <svg ref={svgRef} className="st-svg" role="img" aria-label={label}>{backdrop}<g ref={contentRef}>{children}</g></svg>
    </div>
    {hint && <p className="st-map-hint">{hint}</p>}
  </div>;
}

function ToolButton({ label, icon: Icon, onClick, active }) {
  return <button type="button" className="st-tool" aria-label={label} title={label} aria-pressed={active ?? undefined} onClick={onClick}><Icon size={18} aria-hidden="true" /></button>;
}

const trims = { hub: 52, stage: { w: 70, h: 29 }, task: 36 };
const kindOf = key => key === 'hub' ? 'hub' : key.startsWith('stage:') ? 'stage' : 'task';

function GoalMap({ tree, layout, picked, picking, onTap, onLongPress, savePosition, resetLayout, actions }) {
  const svgRef = useRef(null);
  const contentRef = useRef(null);
  const positions = useRef(layout.positions);
  positions.current = layout.positions;
  const { zoom, fit } = useMapGestures(svgRef, contentRef, tree.goal.id, {
    canDrag: true, onTap, onLongPress,
    onDragMove(key, dx, dy, element) {
      const base = layout.positions[key];
      const at = { x: base.x + dx, y: base.y + dy };
      positions.current = { ...positions.current, [key]: at };
      element.setAttribute('transform', `translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`);
      element.classList.add('st-dragging');
      svgRef.current.querySelectorAll(`[data-a="${CSS.escape(key)}"],[data-b="${CSS.escape(key)}"]`).forEach(path => {
        const { a, b } = path.dataset;
        path.setAttribute('d', edgePath(positions.current[a], positions.current[b], { curve: { 1: true, 2: 'arc' }[path.dataset.curve] ?? false, trimStart: trims[kindOf(a)], trimEnd: trims[kindOf(b)] }));
      });
    },
    onDragEnd(key, dx, dy) {
      const base = layout.positions[key];
      svgRef.current.querySelector(`[data-node="${CSS.escape(key)}"]`)?.classList.remove('st-dragging');
      savePosition(key, { x: Math.round(base.x + dx), y: Math.round(base.y + dy) });
    },
  });
  const { positions: at, labels } = layout;
  const pathSet = new Set(tree.path);
  const edge = (a, b, className, curve = false) => <path key={`${a}>${b}`} className={className} data-a={a} data-b={b} data-curve={curve === 'arc' ? '2' : curve ? '1' : '0'}
    d={edgePath(at[a], at[b], { curve, trimStart: trims[kindOf(a)], trimEnd: trims[kindOf(b)] })} />;
  const edges = [];
  const rootOf = new Set(tree.edges.filter(item => !item.cross).map(item => item.to));
  for (const stage of tree.stages) {
    const key = stageKey(stage);
    edges.push(edge('hub', key, `st-edge${stage.complete ? ' st-edge-done' : ''}`));
    for (const task of stage.tasks) if (!rootOf.has(task)) edges.push(edge(key, task, `st-edge${tree.nodes.get(task).done ? ' st-edge-done' : ''}`));
  }
  for (const item of tree.edges) {
    const hot = pathSet.has(item.from) && pathSet.has(item.to);
    const done = tree.nodes.get(item.from).done;
    edges.push(edge(item.from, item.to, `st-edge${done ? ' st-edge-done' : ''}${hot ? ' st-edge-hot' : ''}${item.cross ? ' st-edge-cross' : ''}`, item.cross ? true : 'arc'));
  }
  const GoalIcon = goalIcon(tree.goal);
  const ring = 2 * Math.PI * 48;
  return <MapFrame svgRef={svgRef} contentRef={contentRef} label={`شجرة ${tree.goal.title}`} actions={actions}
    hint={picking ? 'اضغط المهام المتاحة لتختارها معًا' : 'اسحب أي مهمة أو مرحلة لترتيبها · اضغط مطولًا لاختيار أكثر من مهمة'}
    controls={<>
      <ToolButton label="تقريب" icon={ZoomIn} onClick={() => zoom(0.75)} />
      <ToolButton label="تبعيد" icon={ZoomOut} onClick={() => zoom(1.33)} />
      <ToolButton label="عرض الشجرة كاملة" icon={Maximize} onClick={fit} />
      <ToolButton label="رتّب تلقائيًا" icon={WandSparkles} onClick={resetLayout} />
    </>} backdrop={<g className="st-rings">{(layout.rings ?? []).map(r => <circle key={r} r={r} />)}</g>}>
    <g>{edges}</g>
    <g className="st-hub">
      <circle className="st-hub-halo" r="70" />
      <circle className="st-hub-disc" r="48" />
      <circle className="st-hub-ring" r="48" strokeDasharray={`${(ring * tree.progress.percent / 100).toFixed(1)} ${ring.toFixed(1)}`} transform="rotate(-90)" />
      <GoalIcon x={-14} y={-28} width={28} height={28} className={`st-type st-type-${goalDetails(tree.goal).goalType || 'none'}`} aria-hidden="true" />
      <text y="22" className="st-hub-percent">{num(tree.progress.percent)}٪</text>
    </g>
    {tree.stages.map(stage => {
      const key = stageKey(stage);
      const { x, y } = at[key];
      const share = stage.total ? stage.done / stage.total : 0;
      return <g key={key} className={`st-stage${stage.complete ? ' st-stage-done' : ''}`} data-node={key} data-drag="" transform={`translate(${x} ${y})`}>
        <rect x="-70" y="-29" width="140" height="58" rx="16" />
        {stage.complete ? <CircleCheck x={44} y={-21} width={17} height={17} className="st-stage-icon" /> : <Flag x={44} y={-21} width={17} height={17} className="st-stage-icon" />}
        <text x="-6" y="-4" className="st-stage-title">{short(stage.title, 12)}</text>
        <text y="13" className="st-stage-meta">{num(stage.done)}/{num(stage.total)}{stage.due ? ` · ${shortDate(stage.due)}` : ''}</text>
        <rect className="st-stage-track" x="-54" y="20" width="108" height="3" rx="1.5" />
        <rect className="st-stage-fill" x="-54" y="20" width={(108 * share).toFixed(1)} height="3" rx="1.5" />
      </g>;
    })}
    {[...tree.nodes.values()].map(node => {
      const { x, y } = at[node.id];
      const Icon = iconForTask(node.task, tree.goal);
      const side = labels[node.id]?.side ?? 'below';
      const label = side === 'below' ? { x: 0, y: 58, anchor: 'middle' } : side === 'above' ? { x: 0, y: -64, anchor: 'middle' } : side === 'right' ? { x: 44, y: -2, anchor: 'end' } : { x: -44, y: -2, anchor: 'start' };
      const next = tree.next === node.id;
      const isPicked = picked.has(node.id);
      return <g key={node.id} className={`st-node st-${node.state}${pathSet.has(node.id) ? ' st-on-path' : ''}${node.otherGoals.length ? ' st-shared' : ''}${isPicked ? ' st-picked' : ''}${picking && node.state === 'open' ? ' st-pickable' : ''}`}
        data-node={node.id} data-drag="" transform={`translate(${x} ${y})`}>
        {next && !picking && <circle className="st-pulse" r="40" />}
        {isPicked && <circle className="st-pick-ring" r="41" />}
        <circle className="st-disc" r="32" />
        <Icon x={-13} y={-13} width={26} height={26} className="st-icon" aria-hidden="true" />
        {node.state === 'done' && <g className="st-badge st-badge-done" transform="translate(23 23)"><circle r="10" /><Check x={-6.5} y={-6.5} width={13} height={13} strokeWidth={3} /></g>}
        {node.state === 'locked' && <g className="st-badge st-badge-lock" transform="translate(23 23)"><circle r="10" /><Lock x={-6} y={-6} width={12} height={12} strokeWidth={2.4} /></g>}
        {isPicked && <g className="st-badge st-badge-pick" transform="translate(23 23)"><circle r="10" /><Check x={-6.5} y={-6.5} width={13} height={13} strokeWidth={3} /></g>}
        {next && !isPicked && <g className="st-badge st-badge-next" transform="translate(23 23)"><circle r="10" /><Play x={-5} y={-5.5} width={11} height={11} strokeWidth={3} /></g>}
        {node.otherGoals.length > 0 && <g className="st-badge st-badge-shared" transform="translate(-23 -23)"><circle r="10" /><Link2 x={-6.5} y={-6.5} width={13} height={13} strokeWidth={2.6} /></g>}
        {node.recurring && <g className="st-badge st-badge-repeat" transform="translate(23 -23)"><circle r="10" /><Repeat x={-6} y={-6} width={12} height={12} strokeWidth={2.4} /></g>}
        <text x={label.x} y={label.y} textAnchor={label.anchor} className="st-title">{short(node.task.title, 13)}</text>
        <text x={label.x} y={label.y + 18} textAnchor={label.anchor} className="st-meta">{mins(node.task.minutes || 0)}{node.recurring ? ' · متكررة' : ''}</text>
      </g>;
    })}
  </MapFrame>;
}

// «الكل»: you at the centre, goals on one orbit, milestones fanned outward, labels on the free side of each disc,
// and tasks shared by goals sitting on the orbit between them (never across a label).
export function allGoalsLayout(goals, trees) {
  const count = Math.max(1, goals.length);
  const R = Math.max(205, 320 * count / (2 * Math.PI));
  const angle = index => -Math.PI / 2 + index * 2 * Math.PI / count;
  const unit = theta => ({ ux: Math.cos(theta), uy: Math.sin(theta) });
  const spots = new Map(goals.map((goal, index) => {
    const theta = angle(index); const { ux, uy } = unit(theta);
    return [String(goal.id), { x: R * ux, y: R * uy, theta, ux, uy }];
  }));
  const stages = new Map(goals.map((goal, index) => {
    const spot = spots.get(String(goal.id));
    const list = trees[index].stages.filter(stage => !stage.loose);
    const spread = list.length > 1 ? Math.min(0.62, 2.2 / (list.length - 1)) : 0;
    const distance = list.length > 1 ? Math.max(128, 150 / spread) : 128;
    return [String(goal.id), list.map((stage, k) => {
      const theta = spot.theta + (k - (list.length - 1) / 2) * spread;
      return { stage, x: spot.x + Math.cos(theta) * distance, y: spot.y + Math.sin(theta) * distance };
    })];
  }));
  const shared = new Map();
  for (const tree of trees) for (const node of tree.nodes.values()) if (node.otherGoals.length && !shared.has(node.id)) shared.set(node.id, node);
  const pairs = new Map();
  const bridges = [...shared.values()].map(node => {
    const ends = [...new Set(linksForTask(node.task).map(link => String(link.goalId)))].map(goalId => spots.get(goalId)).filter(Boolean);
    const sx = ends.reduce((sum, end) => sum + end.ux, 0);
    const sy = ends.reduce((sum, end) => sum + end.uy, 0);
    const theta = Math.hypot(sx, sy) < 1e-6 ? 0 : Math.atan2(sy, sx);
    const key = ends.map(end => end.theta.toFixed(3)).sort().join('|');
    const k = pairs.get(key) ?? 0; pairs.set(key, k + 1);
    const radius = R * Math.max(0.45, Math.cos(Math.PI / count)) - k * 86;
    const { ux, uy } = unit(theta);
    return { node, ends, x: radius * ux, y: radius * uy, ux, uy };
  });
  return { R, spots, stages, bridges };
}

// Where a label goes beside a disc of the given radius, on the side the unit vector points to.
function sideLabel(ux, uy, gap) {
  if (Math.abs(ux) > 0.5) return { x: ux > 0 ? gap : -gap, y: 0, anchor: ux > 0 ? 'end' : 'start' };
  return { x: 0, y: uy > 0 ? gap + 14 : -gap - 22, anchor: 'middle' };
}

function AllGoalsMap({ goals, trees, onGoal, onTask }) {
  const svgRef = useRef(null);
  const contentRef = useRef(null);
  const { zoom, fit } = useMapGestures(svgRef, contentRef, 'all', {
    onTap: key => key.startsWith('goal:') ? onGoal(key.slice(5)) : onTask(key.slice(5)),
  });
  const { R, spots, stages, bridges } = allGoalsLayout(goals, trees);
  const total = trees.reduce((sum, tree) => sum + tree.progress.total, 0);
  const done = trees.reduce((sum, tree) => sum + tree.progress.done, 0);
  const percent = total ? Math.round(100 * done / total) : 0;
  const ring = r => 2 * Math.PI * r;
  return <MapFrame svgRef={svgRef} contentRef={contentRef} label="خريطة كل الأهداف" hint="اضغط هدفًا لفتح شجرته"
    controls={<>
      <ToolButton label="تقريب" icon={ZoomIn} onClick={() => zoom(0.75)} />
      <ToolButton label="تبعيد" icon={ZoomOut} onClick={() => zoom(1.33)} />
      <ToolButton label="عرض الخريطة كاملة" icon={Maximize} onClick={fit} />
    </>} backdrop={<g className="st-rings"><circle r={R} /></g>}>
    {goals.map(goal => {
      const spot = spots.get(String(goal.id));
      return <g key={goal.id}>
        {stages.get(String(goal.id)).map(({ stage, x, y }) => <g key={stage.id}>
          <path className="st-edge" d={edgePath(spot, { x, y }, { trimStart: 60, trimEnd: { w: 62, h: 30 } })} />
          <g className={`st-stage st-stage-small${stage.complete ? ' st-stage-done' : ''}`} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
            <rect x="-62" y="-30" width="124" height="60" rx="16" />
            <text y="-3" className="st-stage-title">{short(stage.title, 10)}</text>
            <text y="20" className="st-stage-meta">{num(stage.done)}/{num(stage.total)}</text>
          </g>
        </g>)}
      </g>;
    })}
    {bridges.map(({ node, ends, x, y, ux, uy }) => {
      const label = sideLabel(ux, uy, 42);
      return <g key={node.id}>
        {ends.map((end, index) => <path key={index} className="st-bridge" d={edgePath({ x, y }, end, { trimStart: 32, trimEnd: 60 })} />)}
        <g className={`st-node st-bridge-node${node.done ? ' st-done' : ''}`} data-node={`task:${node.id}`} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
          <circle className="st-disc" r="28" />
          <Link2 x={-12} y={-12} width={24} height={24} className="st-icon" />
          <text x={label.x} y={label.y + 6} className="st-title st-title-all" textAnchor={label.anchor}>{short(node.task.title, 18)}</text>
        </g>
      </g>;
    })}
    {goals.map((goal, index) => {
      const spot = spots.get(String(goal.id));
      const tree = trees[index];
      const Icon = goalIcon(goal);
      // Below the disc, unless the milestones fan out downward: then above it.
      const label = { x: 0, y: spot.uy > 0.3 && stages.get(String(goal.id)).length ? -96 : 82, anchor: 'middle' };
      return <g key={goal.id} className="st-goal" data-node={`goal:${goal.id}`} transform={`translate(${spot.x.toFixed(1)} ${spot.y.toFixed(1)})`}>
        <circle className="st-hub-halo" r="58" />
        <circle className="st-hub-disc" r="42" />
        <circle className={`st-hub-ring${tree.late ? ' st-ring-late' : ''}`} r="42" strokeDasharray={`${(ring(42) * tree.progress.percent / 100).toFixed(1)} ${ring(42).toFixed(1)}`} transform="rotate(-90)" />
        <Icon x={-16} y={-16} width={32} height={32} className={`st-type st-type-${goalDetails(goal).goalType || 'none'}`} />
        <text x={label.x} y={label.y} className="st-goal-title st-goal-title-all" textAnchor={label.anchor}>{short(goal.title, 18)}</text>
        <text x={label.x} y={label.y + 24} className="st-goal-meta st-goal-meta-all" textAnchor={label.anchor}>{tree.nodes.size ? `${num(tree.progress.percent)}٪ · ${tree.late ? 'متأخر' : 'في الموعد'}` : 'بلا طريق بعد'}</text>
      </g>;
    })}
    <g className="st-hub">
      <circle className="st-hub-halo" r="64" />
      <circle className="st-hub-disc" r="46" />
      <circle className="st-hub-ring" r="46" strokeDasharray={`${(ring(46) * percent / 100).toFixed(1)} ${ring(46).toFixed(1)}`} transform="rotate(-90)" />
      <User x={-12} y={-28} width={24} height={24} className="st-icon-plain" />
      <text y="12" className="st-you">أنت</text>
      <text y="31" className="st-you-percent">{num(percent)}٪</text>
    </g>
  </MapFrame>;
}

function occurrenceFor(task, plan, today) {
  if (!task.repeat?.days?.length) return {};
  return plan?.tasks?.[task.id]?.occurrences?.[today] ? { occurrenceDay: today } : null;
}

function plannedTime(plan, task) {
  const booking = plan?.tasks?.[task.id]?.bookings?.find(item => item.startsAt >= Date.now()) ?? plan?.tasks?.[task.id]?.bookings?.[0];
  if (!booking) return null;
  const time = new Intl.DateTimeFormat('ar-SA', { hour: 'numeric', minute: '2-digit' }).format(new Date(booking.startsAt));
  return `${dateLabel(booking.day, true)} · ${time}`;
}

function NodeSheet({ tree, node, state, plan, close, jump, start, toggle, edit }) {
  const task = node.task;
  const Icon = iconForTask(task, tree.goal);
  const stage = tree.stages.find(item => item.id === node.stageId);
  const before = node.task.dependsOn != null && node.task.dependsOn !== '' ? tree.nodes.get(String(task.dependsOn)) : null;
  const after = tree.edges.filter(item => item.from === node.id).map(item => tree.nodes.get(item.to));
  const status = node.state === 'done' ? 'منجزة' : node.state === 'open' ? 'متاحة الآن' :
    node.waitingFor?.task ? `تنتظر «${node.waitingFor.task}»` : `تنتظر إنهاء مرحلة «${node.waitingFor?.stage ?? ''}»`;
  const remaining = Math.max(0, (Number(task.minutes) || 0) - (Number(task.doneMinutes) || 0));
  const when = !node.done && plannedTime(plan, task);
  const goalsById = new Map(state.goals.map(goal => [String(goal.id), goal]));
  const links = linksForTask(task).map(link => {
    const goal = goalsById.get(link.goalId);
    const milestone = goal?.milestones?.find(item => String(item.id) === link.milestoneId);
    return goal && { goal, milestone };
  }).filter(Boolean);
  const Row = ({ item, label }) => {
    const ItemIcon = iconForTask(item.task, tree.goal);
    return <button type="button" className={`st-link-row st-${item.state}`} onClick={() => jump(item.id)}>
      <span className="st-link-icon"><ItemIcon size={16} aria-hidden="true" /></span>
      <span className="st-link-text"><small>{label}</small><strong>{item.task.title}</strong></span>
      {item.state === 'done' ? <Check size={16} aria-label="منجزة" /> : item.state === 'locked' ? <Lock size={15} aria-label="تنتظر" /> : <Play size={15} aria-label="متاحة" />}
    </button>;
  };
  return <Sheet title={task.title} close={close} className="st-sheet"
    footer={<div className="st-sheet-actions">
      {node.state === 'open' && remaining > 0 && <button type="button" className="button" onClick={() => start([task])}><Play size={17} aria-hidden="true" /> ابدأ التركيز</button>}
      {!node.recurring && <button type="button" className={`button ${node.state === 'open' && remaining > 0 ? 'button-quiet' : ''}`} onClick={() => { toggle(task); close(); }}>
        {node.done ? <><RotateCcw size={17} aria-hidden="true" /> أعد فتحها</> : <><Check size={17} aria-hidden="true" /> أنجزتها</>}</button>}
      <button type="button" className="button button-quiet" onClick={() => { close(); edit(task); }}><Pencil size={16} aria-hidden="true" /> تعديل</button>
    </div>}>
    <div className={`st-hero st-${node.state}`}>
      <span className="st-hero-icon"><Icon size={26} aria-hidden="true" /></span>
      <div><span className="st-status">{node.state === 'locked' ? <Lock size={13} aria-hidden="true" /> : node.state === 'done' ? <Check size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />} {status}</span>
        <p className="st-hero-path">{tree.goal.title}{stage && !stage.loose ? ` · ${stage.title}` : ''}</p></div>
    </div>
    <dl className="st-facts">
      <div><dt><Hourglass size={14} aria-hidden="true" /> المدة</dt><dd>{mins(task.minutes || 0)}{!node.done && !node.recurring && Number(task.doneMinutes) > 0 ? ` · بقي ${mins(remaining)}` : ''}</dd></div>
      <div><dt><CalendarClock size={14} aria-hidden="true" /> في الخطة</dt><dd>{node.done ? 'منجزة' : when ?? 'غير محجوزة بعد'}</dd></div>
      {node.recurring && <div><dt><Repeat size={14} aria-hidden="true" /> التكرار</dt><dd>متكررة</dd></div>}
      {task.due && <div><dt><Flag size={14} aria-hidden="true" /> آخر موعد</dt><dd>{shortDate(task.due)}</dd></div>}
    </dl>
    {links.length > 1 && <section className="st-goals"><h3><Link2 size={15} aria-hidden="true" /> تخدم {num(links.length)} أهداف: إنجازها يحرّكها معًا</h3>
      <div className="st-chips">{links.map(({ goal, milestone }) => { const GoalIcon = goalIcon(goal); return <span key={`${goal.id}:${milestone?.id ?? ''}`} className="st-chip"><GoalIcon size={13} aria-hidden="true" />{goal.title}{milestone ? ` · ${milestone.title}` : ''}</span>; })}</div>
    </section>}
    {(before || after.length > 0 || node.outsideAfter) && <section className="st-chain">
      {before && <Row item={before} label="قبلها" />}
      {node.outsideAfter && !before && <p className="st-outside">بعد «{node.outsideAfter.title}» من هدف آخر</p>}
      {after.map(item => <Row key={item.id} item={item} label="تنفتح بعدها" />)}
    </section>}
  </Sheet>;
}

export function SkillTree({ state, plan, today, openTask, toggle, startFocus, openGoal, addTask, askHermes }) {
  const goals = useMemo(() => orderedTaskGoals(state.goals.filter(goal => goalDetails(goal).goalPhase !== 'complete'), state.settings?.taskGoalOrder),
    [state.goals, state.settings?.taskGoalOrder]);
  const [choice, setChoice] = useState(() => readStore(GOAL_KEY, null));
  const current = choice === 'all' ? 'all' : goals.find(goal => String(goal.id) === String(choice))?.id ?? goals[0]?.id ?? null;
  const choose = value => { setChoice(value); writeStore(GOAL_KEY, value); setPicking(false); setPicked(new Set()); };
  const trees = useMemo(() => goals.map(goal => goalTree(state, goal.id, { plan, today })), [goals, state, plan, today]);
  const tree = current && current !== 'all' ? trees[goals.findIndex(goal => goal.id === current)] : null;
  const [saved, setSaved] = useState(() => readStore(LAYOUT_KEY, {}));
  const layout = useMemo(() => tree && withSavedPositions(treeLayout(tree), saved[tree.goal.id]), [tree, saved]);
  const [sheet, setSheet] = useState(null);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState(() => new Set());
  const [notice, setNotice] = useState('');
  const chipsRef = useRef(null);
  useEffect(() => { chipsRef.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }, [current]);
  useEffect(() => { if (!notice) return undefined; const timer = setTimeout(() => setNotice(''), 3200); return () => clearTimeout(timer); }, [notice]);

  const savePositions = (goalId, next) => { const all = { ...saved, [goalId]: next }; if (!next) delete all[goalId]; setSaved(all); writeStore(LAYOUT_KEY, all); };
  const start = tasks => {
    const entries = tasks.flatMap(task => {
      const occurrence = occurrenceFor(task, plan, today);
      return occurrence ? [{ taskId: task.id, ...occurrence }] : [];
    });
    if (!entries.length) { setNotice('لا شيء من هذه المهام مستحق اليوم.'); return; }
    const issue = startFocus(entries);
    if (issue) setNotice(issue);
    else { setSheet(null); setPicking(false); setPicked(new Set()); }
  };
  const togglePick = key => {
    const node = tree?.nodes.get(key);
    if (!node || node.state !== 'open') { if (node) setNotice(node.state === 'done' ? 'هذه المهمة منجزة.' : node.waitingFor?.task ? `تنتظر «${node.waitingFor.task}».` : `تنتظر إنهاء مرحلة «${node.waitingFor?.stage ?? ''}».`); return; }
    setPicked(currentSet => { const nextSet = new Set(currentSet); if (nextSet.has(key)) nextSet.delete(key); else nextSet.add(key); return nextSet; });
  };

  if (!goals.length) return <section className="st-empty">
    <span className="st-empty-icon"><Target size={40} aria-hidden="true" /></span>
    <h2>ابدأ بهدف</h2><p>الشجرة ترسم الطريق إلى كل هدف: مراحله، ومهامه بترتيبها، وما ينفتح بعد كل مهمة.</p>
    <button type="button" className="button" onClick={() => openGoal({})}><Target size={17} aria-hidden="true" /> هدف جديد</button>
  </section>;

  const nextNode = tree?.next ? tree.nodes.get(tree.next) : null;
  const NextIcon = nextNode ? iconForTask(nextNode.task, tree.goal) : null;
  const look = tree && typeLook[goalDetails(tree.goal).goalType];
  const planned = trees.filter(item => item.nodes.size);
  const onTime = planned.filter(item => !item.late).length;
  const sharedCount = new Set(trees.flatMap(item => [...item.nodes.values()].filter(node => node.otherGoals.length).map(node => node.id))).size;

  return <section className="st-screen" aria-label="شجرة الأهداف">
    <div className="st-goal-chips" ref={chipsRef} role="group" aria-label="الأهداف">
      <button type="button" className="st-goal-chip st-goal-all" aria-pressed={current === 'all'} aria-label="كل الأهداف" title="كل الأهداف" onClick={() => choose('all')}><Layers size={20} aria-hidden="true" /></button>
      {goals.map((goal, index) => {
        const Icon = goalIcon(goal);
        const item = trees[index];
        return <button key={goal.id} type="button" className="st-goal-chip" aria-pressed={current === goal.id} onClick={() => choose(goal.id)}>
          <strong>{goal.title}</strong>
          <small><span className={`st-type-text st-type-${goalDetails(goal).goalType || 'none'}`}><Icon size={12} aria-hidden="true" /> {typeName(goal)}</span>
            <span>{item.nodes.size ? `${num(item.progress.percent)}٪` : 'جديد'}</span></small>
          <span className="st-chip-bar"><i style={{ width: `${item.progress.percent}%` }} /></span>
        </button>;
      })}
    </div>

    {current === 'all' ? <>
      <div className="st-stats">
        <div><small>الإنجاز الكلي</small><b>{num(Math.round(100 * trees.reduce((s, t) => s + t.progress.done, 0) / Math.max(1, trees.reduce((s, t) => s + t.progress.total, 0))))}٪</b></div>
        <div className={onTime === planned.length ? 'st-ok' : 'st-late'}><small>في الموعد</small><b>{num(onTime)} من {num(planned.length)}</b></div>
        <div className="st-shared-stat"><small>مهام تخدم هدفين</small><b>{num(sharedCount)}</b></div>
      </div>
      <AllGoalsMap goals={goals} trees={trees} onGoal={id => choose(goals.find(goal => String(goal.id) === id)?.id ?? id)}
        onTask={id => { const owner = trees.find(item => item.nodes.has(id)); if (owner) { choose(owner.goal.id); setSheet(id); } }} />
    </> : !tree.nodes.size ? <section className="st-empty">
      <span className={`st-empty-icon st-type-${goalDetails(tree.goal).goalType || 'none'}`}>{(() => { const Icon = goalIcon(tree.goal); return <Icon size={40} aria-hidden="true" />; })()}</span>
      <h2>«{tree.goal.title}» بلا طريق بعد</h2>
      <p>{look?.note ?? 'أضف مهام الهدف ومراحله لتظهر الشجرة.'} يسألك المساعد سؤالين ثم يقترح المراحل والمهام، ولا يحفظ شيئًا قبل موافقتك.</p>
      <div className="st-empty-actions">
        <button type="button" className="button" onClick={() => askHermes(`خطّط هدف «${tree.goal.title}»`)}><WandSparkles size={17} aria-hidden="true" /> خطّط مع المساعد</button>
        <button type="button" className="button button-quiet" onClick={() => addTask({ goalId: tree.goal.id })}><ListChecks size={17} aria-hidden="true" /> أضف مهمة</button>
      </div>
    </section> : <>
      {nextNode ? <div className="st-next">
        <span className="st-next-icon"><NextIcon size={20} aria-hidden="true" /></span>
        <button type="button" className="st-next-text" onClick={() => setSheet(nextNode.id)}><small>خطوتك التالية</small><strong>{nextNode.task.title}</strong>
          <span>{mins(nextNode.remaining || nextNode.task.minutes || 0)}{tree.opens ? ` · تفتح ${num(tree.opens)} بعدها` : ''}</span></button>
        <button type="button" className="button st-next-start" onClick={() => start([nextNode.task])}><Play size={15} aria-hidden="true" /> ابدأ</button>
      </div> : tree.progress.total && tree.progress.done === tree.progress.total ? <div className="st-next st-next-done">
        <span className="st-next-icon"><CircleCheck size={20} aria-hidden="true" /></span>
        <div className="st-next-text"><small>اكتمل</small><strong>وصلت إلى «{tree.goal.title}»</strong></div>
      </div> : null}
      <div className="st-stats">
        <div><small>الإنجاز</small><b>{num(tree.progress.percent)}٪</b></div>
        <div><small>يكتمل في الخطة</small><b>{tree.finish ? shortDate(tree.finish) : tree.unscheduled ? 'غير مجدول' : '—'}</b></div>
        <div className={tree.due ? tree.late ? 'st-late' : 'st-ok' : ''}><small>{tree.due ? `الموعد ${shortDate(tree.due)}` : 'الموعد'}</small>
          <b>{tree.due ? tree.late ? 'متأخر' : tree.unscheduled ? 'يحتاج وقتًا' : 'في الموعد' : 'بلا موعد'}</b></div>
      </div>
      <div className="st-map-wrap">
        <GoalMap tree={tree} layout={layout} picked={picked} picking={picking}
          onTap={key => {
            if (key.startsWith('stage:')) return;
            if (picking) togglePick(key); else setSheet(key);
          }}
          onLongPress={key => { if (key.startsWith('stage:')) return; setPicking(true); togglePick(key); }}
          savePosition={(key, at) => savePositions(tree.goal.id, { ...(saved[tree.goal.id] ?? {}), [key]: at })}
          resetLayout={() => { savePositions(tree.goal.id, null); setNotice('رُتّبت الشجرة تلقائيًا.'); }}
          actions={<>
            <button type="button" className={`st-pill${picking ? ' st-pill-on' : ''}`} aria-pressed={picking} onClick={() => { setPicking(!picking); setPicked(new Set()); }}>
              <ListChecks size={15} aria-hidden="true" /> {picking ? 'إلغاء' : 'اختر عدة'}</button>
            <button type="button" className="st-pill" aria-label="اسأل المساعد" onClick={() => askHermes(`كيف أصل إلى «${tree.goal.title}» أسرع؟`)}><Sparkles size={15} aria-hidden="true" /> المساعد</button>
          </>} />
      </div>
      <ul className="st-legend" aria-label="دليل الألوان">
        <li><i className="st-dot st-dot-done" />منجزة</li><li><i className="st-dot st-dot-open" />متاحة</li>
        <li><Lock size={12} aria-hidden="true" />تنتظر</li><li className="st-legend-path"><i className="st-line" />خطوتك ثم ما بعدها</li>
        <li className="st-legend-shared"><Link2 size={12} aria-hidden="true" />تخدم هدفين</li><li><Repeat size={12} aria-hidden="true" />متكررة</li>
      </ul>
    </>}

    {picking && <div className="st-pickbar" role="status">
      <span>{picked.size ? `اخترت ${num(picked.size)}` : 'اضغط المهام المتاحة'}</span>
      <button type="button" className="button" disabled={!picked.size} onClick={() => start([...picked].map(key => tree.nodes.get(key).task))}>
        <Play size={16} aria-hidden="true" /> ابدأها معًا</button>
      <button type="button" className="st-tool" aria-label="إلغاء الاختيار" onClick={() => { setPicking(false); setPicked(new Set()); }}><X size={18} aria-hidden="true" /></button>
    </div>}
    {notice && <p className="st-notice" role="status">{notice}</p>}
    {sheet && tree?.nodes.get(sheet) && <NodeSheet key={sheet} tree={tree} node={tree.nodes.get(sheet)} state={state} plan={plan}
      close={() => setSheet(null)} jump={key => setSheet(key)} start={start} toggle={toggle} edit={task => openTask(task)} />}
  </section>;
}

