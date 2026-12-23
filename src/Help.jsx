import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleAlert } from 'lucide-react';
import { ActionIcon, IconButton } from './components.jsx';
import { appTourSteps } from './help-content.mjs';
import { num } from './state.mjs';
import { TourIllustration } from './TourIllustration.jsx';
import './help.css';
import './app-tour.css';

export function TourButton({ onClick }) {
  return <IconButton className="icon-button help-tour-trigger" title="جولة Tasky" aria-haspopup="dialog" onClick={onClick}>
    <CircleAlert size={22} aria-hidden="true" />
  </IconButton>;
}

function targetFor(selector) {
  if (!selector) return null;
  return [...document.querySelectorAll(selector)].find(el => !el.closest('[hidden], dialog') && el.getClientRects().length) ?? null;
}

const groups = [...new Set(appTourSteps.map(step => step.group))];

function locateTourTarget(selectors) {
  for (const selector of selectors) {
    const target = targetFor(selector);
    if (target) return target;
  }
  return null;
}

function revealTourTarget(target, panel) {
  const scroller = target.closest('.main-content');
  if (!scroller) return;
  const view = scroller.getBoundingClientRect();
  const availableBottom = Math.min(view.bottom, panel.top - 12);
  if (availableBottom <= view.top) return;
  const targetRect = target.getBoundingClientRect();
  const targetMiddle = targetRect.top + Math.min(targetRect.height, 88) / 2;
  const center = (view.top + availableBottom) / 2;
  scroller.scrollBy({ top: targetMiddle - center, behavior: 'instant' });
}

function tourSpotlightBounds(target, card) {
  if (!target) return null;
  const bounds = target.getBoundingClientRect();
  const main = target.closest('.main-content')?.getBoundingClientRect();
  const top = Math.max(4, bounds.top - 5, main?.top ?? 4);
  const left = Math.max(4, bounds.left - 5);
  const aboveCard = bounds.top < card.bottom;
  const bottom = Math.min(window.innerHeight - 4, bounds.bottom + 5, main?.bottom ?? Infinity, aboveCard ? card.top - 6 : Infinity);
  const right = Math.min(window.innerWidth - 4, bounds.right + 5);
  return bottom - top >= Math.min(32, bounds.height) && right > left ? {
    top: Math.round(top), left: Math.round(left), width: Math.round(right - left), height: Math.round(bottom - top),
  } : null;
}

function useTourSpotlight(step, panel, selectors = step.selectors) {
  const [highlight, setHighlight] = useState(null);
  useLayoutEffect(() => {
    const shell = document.querySelector('.app-shell');
    if (!shell) return undefined;
    let frame = 0;
    let lastTarget = null;
    let lastCardTop;
    const viewport = window.visualViewport;
    const observer = new MutationObserver(queue);
    const resize = new ResizeObserver(queue);
    function update() {
      const target = locateTourTarget(selectors);
      if (!target || !panel.current) { setHighlight(null); return; }
      const card = panel.current.getBoundingClientRect();
      const targetChanged = target !== lastTarget;
      if (targetChanged) {
        if (lastTarget) resize.unobserve(lastTarget);
        lastTarget = target;
        resize.observe(target);
      }
      if (targetChanged || Math.abs(card.top - lastCardTop) > 3) revealTourTarget(target, card);
      lastCardTop = card.top;
      const next = tourSpotlightBounds(target, card) ??
        tourSpotlightBounds(targetFor('.brand-bar'), card);
      setHighlight(current => next && current?.top === next.top && current.left === next.left &&
        current.width === next.width && current.height === next.height ? current : next);
    }
    function queue() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    }
    observer.observe(shell, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-current', 'hidden'] });
    resize.observe(shell);
    if (panel.current) resize.observe(panel.current);
    shell.addEventListener('scroll', queue, true);
    viewport?.addEventListener('resize', queue);
    window.addEventListener('resize', queue);
    queue();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      resize.disconnect();
      shell.removeEventListener('scroll', queue, true);
      viewport?.removeEventListener('resize', queue);
      window.removeEventListener('resize', queue);
    };
  }, [step, panel, selectors.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  return highlight;
}

export function AppTour({ close, navigate, openNotificationCheck, handsOn }) {
  const [index, setIndex] = useState(0);
  const step = appTourSteps[index];
  const dialog = useRef(null);
  const panel = useRef(null);
  const heading = useRef(null);
  const body = useRef(null);
  const navigateTour = useRef(navigate);
  navigateTour.current = navigate;
  // «جرّبها بنفسك»: the tour steps aside, lights the real control, and waits for the owner to press it.
  const [trying, setTrying] = useState(null);
  const highlight = useTourSpotlight(step, panel, trying ? [step.tryIt.spot ?? step.tryIt.selector] : step.selectors);
  useLayoutEffect(() => {
    handsOn?.(Boolean(trying));
    if (trying !== 'waiting') return undefined;
    const element = dialog.current;
    element.close();
    element.show();
    function pressed(event) {
      if (!event.target.closest?.(step.tryIt.selector) || panel.current?.contains(event.target)) return;
      setTrying('done');
    }
    document.addEventListener('click', pressed, true);
    return () => document.removeEventListener('click', pressed, true);
  }, [trying, step]);
  useLayoutEffect(() => {
    if (trying !== 'done') return undefined;
    const timer = setTimeout(() => {
      const element = dialog.current;
      if (element.open) element.close();
      element.showModal();
      setTrying(null);
      setIndex(current => Math.min(current + 1, appTourSteps.length - 1));
    }, 1100);
    return () => clearTimeout(timer);
  }, [trying]);
  function stopTrying() {
    const element = dialog.current;
    if (element.open) element.close();
    element.showModal();
    setTrying(null);
  }

  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);
  useLayoutEffect(() => {
    if (step.destination) navigateTour.current?.(step.destination);
    body.current?.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  const last = index === appTourSteps.length - 1;
  function dismiss() {
    if (dialog.current?.open) dialog.current.close();
    close();
    document.querySelector('.help-tour-trigger')?.focus({ preventScroll: true });
  }

  return createPortal(<dialog ref={dialog} className="app-tour" aria-label="جولة Tasky" data-trying={trying ?? undefined}
    data-place={trying && highlight && highlight.top + highlight.height / 2 > window.innerHeight / 2 ? 'top' : undefined}
    onCancel={event => { event.preventDefault(); if (trying) stopTrying(); else dismiss(); }}>
    <div aria-hidden="true" className={highlight ? 'tour-spotlight' : 'tour-veil'} style={highlight ?? undefined} />
    {trying ? <article ref={panel} className="tour-panel tour-coach" data-tour-step={step.id} role="status">
      {trying === 'done' ? <p className="tour-coach-done">✓ أحسنت! ننتقل للخطوة التالية…</p> : <>
        <p><strong>دورك:</strong> {step.tryIt.prompt}</p>
        <button className="button button-quiet" type="button" onClick={stopTrying}>رجوع للجولة</button>
      </>}
    </article> :
    <article ref={panel} className="tour-panel" data-tour-step={step.id}>
      <header className="tour-toolbar">
        <label className="tour-picker">
          <span className="visually-hidden">اختر خطوة من جولة Tasky</span>
          <select value="" onChange={event => setIndex(Number(event.target.value))}>
            <option value="" disabled>خطوات الجولة</option>
            {groups.map(group => <optgroup label={group} key={group}>
              {appTourSteps.map((entry, position) => entry.group === group && <option key={entry.id} value={position}>{entry.title}</option>)}
            </optgroup>)}
          </select>
        </label>
        <bdi className="tour-count" dir="ltr" aria-live="polite">{num(index + 1)} / {num(appTourSteps.length)}</bdi>
        <IconButton title="أغلق جولة Tasky" onClick={dismiss}><ActionIcon action="close" size={19} /></IconButton>
      </header>
      <div className="tour-body" ref={body}>
        <h2 ref={heading} tabIndex={-1}>{step.title}</h2>
        <p>{step.text}</p>
        {step.id === 'alarm' && openNotificationCheck && <button className="button button-quiet" type="button"
          onClick={openNotificationCheck}>فحص التنبيهات</button>}
        <TourIllustration key={step.id} step={step} />
        {step.tryIt && <button className="button tour-try" type="button" onClick={() => setTrying('waiting')}>
          <ActionIcon action="next" />جرّبها بنفسك</button>}
      </div>
      <footer className="tour-actions">
        {index > 0 && <button className="button button-quiet" type="button" onClick={() => setIndex(index - 1)}>
          <ActionIcon action="back" />السابق
        </button>}
        <button className="button button-primary" type="button" onClick={() => last ? dismiss() : setIndex(index + 1)}>
          {last ? 'تم' : 'التالي'}<ActionIcon action={last ? 'confirm' : 'next'} />
        </button>
      </footer>
    </article>}
  </dialog>, document.body);
}
