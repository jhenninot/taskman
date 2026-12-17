import { reactive } from 'vue';

/**
 * Dragging a task onto a project or onto a day of the calendar column, from any screen.
 * Day targets carry `data-drop-day="YYYY-MM-DD"` (they win over projects when both are under the pointer).
 * Drop targets are elements carrying `data-drop-project="<id>"` (menu items, dashboard cards and chips,
 * the bottom bar shown on mobile while dragging). List rows start a drag with the `v-task-drag` directive;
 * the Kanban board (SortableJS) reports its own drags through `beginExternal` / `track` / `finish`.
 */
export const drag = reactive({
  task: null, // task being dragged
  external: false, // true when SortableJS draws the dragged card itself
  x: 0,
  y: 0,
  over: null, // id of the project under the pointer, or null
  overDay: null, // 'YYYY-MM-DD' of the calendar day under the pointer, or null
});

const TOUCH_HOLD_MS = 300;
const MOUSE_THRESHOLD = 6;
const TOUCH_SLOP = 8;

let dropHandler = () => {};
let dayDropHandler = () => {};

/** App registers what to do when a task is dropped on a project: handler(task, projectId). */
export function onTaskDrop(handler) {
  dropHandler = handler;
}

/** App registers what to do when a task is dropped on a calendar day: handler(task, 'YYYY-MM-DD'). */
export function onTaskDropDay(handler) {
  dayDropHandler = handler;
}

/** Calendar day under the point, or null. */
export function dayAt(x, y) {
  return document.elementFromPoint(x, y)?.closest('[data-drop-day]')?.dataset.dropDay ?? null;
}

/** Project id under the point, ignoring the task's own project. */
export function projectAt(x, y) {
  const el = document.elementFromPoint(x, y)?.closest('[data-drop-project]');
  const id = el ? Number(el.dataset.dropProject) : null;
  return id && id !== drag.task?.project_id ? id : null;
}

export function track(x, y) {
  drag.x = x;
  drag.y = y;
  drag.overDay = drag.task ? dayAt(x, y) : null;
  drag.over = drag.task && !drag.overDay ? projectAt(x, y) : null;
  if (drag.task && !drag.external) autoScroll();
}

// Near the top or bottom edge of the screen, the page (or the list under the pointer) scrolls during a drag,
// so that a day or a project out of view can be reached (the calendar as a list of days on a phone).
const EDGE = 70;
let scrolling = 0;
function scrollerAt(x, y) {
  for (let el = document.elementFromPoint(x, y); el && el !== document.body; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight) return el;
  }
  return document.scrollingElement;
}
function autoScroll() {
  if (scrolling) return;
  const step = () => {
    scrolling = 0;
    if (!drag.task || drag.external) return;
    // The bottom edge is above the project dock shown on a phone (dropping there moves to a project).
    const dock = document.querySelector('.drop-dock');
    const dockTop = dock && dock.offsetParent ? dock.getBoundingClientRect().top : window.innerHeight;
    const h = Math.min(window.innerHeight, dockTop);
    const dir = drag.y < EDGE ? -1 : drag.y > h - EDGE && drag.y < h ? 1 : 0;
    if (!dir) return;
    const depth = dir < 0 ? EDGE - drag.y : drag.y - (h - EDGE);
    const el = scrollerAt(drag.x, drag.y);
    const before = el.scrollTop;
    el.scrollTop += dir * Math.ceil(Math.min(depth, EDGE) / 4);
    if (el.scrollTop === before) return;
    drag.overDay = dayAt(drag.x, drag.y);
    drag.over = drag.overDay ? null : projectAt(drag.x, drag.y);
    scrolling = requestAnimationFrame(step);
  };
  scrolling = requestAnimationFrame(step);
}

export function beginExternal(task) {
  Object.assign(drag, { task, external: true, over: null, overDay: null });
}

/** Ends the drag; returns the project the task was dropped on (and moves it there), or null. */
export function finish({ drop = true } = {}) {
  const { task, over, overDay } = drag;
  Object.assign(drag, { task: null, external: false, over: null, overDay: null });
  if (drop && task && overDay) {
    dayDropHandler(task, overDay);
    return null;
  }
  if (drop && task && over) {
    dropHandler(task, over);
    return over;
  }
  return null;
}

/** Drop-target classes for an element that represents project `id`. */
export function dropClass(id) {
  if (!drag.task || drag.task.project_id === id) return null;
  return drag.over === id ? 'drop-target hot' : 'drop-target';
}

// ---- List rows: v-task-drag="task" ----

const IGNORE = 'input, select, textarea, a, .tlink, [data-no-drag]';

function swallowNextClick() {
  const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
  window.addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 50);
}

function bind(el, getTask) {
  let pending = null; // { x, y, pointerId, touch, timer }

  const cleanup = () => {
    if (pending?.timer) clearTimeout(pending.timer);
    pending = null;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('touchend', onTouchEnd);
    window.removeEventListener('touchcancel', onTouchCancel);
  };

  const start = (x, y) => {
    Object.assign(drag, { task: getTask(), external: false, over: null, overDay: null });
    el.classList.add('drag-source');
    window.getSelection?.()?.removeAllRanges(); // the press may have started selecting the title
    navigator.vibrate?.(15);
    track(x, y);
  };

  // Once a touch drag has started, the page must not scroll under the finger. Touch events also carry
  // the drag, because the browser may cancel the pointer stream when it thinks a scroll begins.
  function onTouchMove(e) {
    if (!drag.task) return;
    e.preventDefault();
    const t = e.touches[0];
    if (t) track(t.clientX, t.clientY);
  }

  function onTouchEnd(e) {
    if (!pending) return;
    const t = e.changedTouches[0];
    end(t ? { clientX: t.clientX, clientY: t.clientY } : null);
  }

  function onTouchCancel() {
    if (pending) end(null);
  }

  function end(point) {
    const dragging = Boolean(drag.task);
    cleanup();
    if (!dragging) return;
    el.classList.remove('drag-source');
    if (point) {
      track(point.clientX, point.clientY);
      swallowNextClick();
    }
    finish({ drop: Boolean(point) });
  }

  function onMove(e) {
    if (!pending || e.pointerId !== pending.pointerId) return;
    const dist = Math.hypot(e.clientX - pending.x, e.clientY - pending.y);
    if (!drag.task) {
      if (pending.touch) {
        if (dist > TOUCH_SLOP) cleanup(); // finger moved before the hold: it is a scroll
        return;
      }
      if (dist < MOUSE_THRESHOLD) return;
      start(e.clientX, e.clientY);
    }
    track(e.clientX, e.clientY);
  }

  function onUp(e) {
    if (!pending || e.pointerId !== pending.pointerId) return;
    end(e);
  }

  function onCancel(e) {
    if (!pending || e.pointerId !== pending.pointerId) return;
    if (pending.touch && drag.task) return; // the touch events finish the drag
    end(null);
  }

  function onDown(e) {
    if (e.button !== 0 || pending || drag.task || e.target.closest(IGNORE)) return;
    const touch = e.pointerType !== 'mouse';
    pending = { x: e.clientX, y: e.clientY, pointerId: e.pointerId, touch, timer: null };
    if (touch) {
      pending.timer = setTimeout(() => {
        if (!pending) return;
        pending.timer = null;
        start(pending.x, pending.y);
      }, TOUCH_HOLD_MS);
      window.addEventListener('touchmove', onTouchMove, { passive: false });
      window.addEventListener('touchend', onTouchEnd);
      window.addEventListener('touchcancel', onTouchCancel);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  // Long press on Android would open the context menu or select text.
  const onContext = (e) => { if (pending || drag.task) e.preventDefault(); };
  const onNativeDrag = (e) => e.preventDefault();

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('contextmenu', onContext);
  el.addEventListener('dragstart', onNativeDrag);
  el._taskDrag = () => {
    cleanup();
    el.removeEventListener('pointerdown', onDown);
    el.removeEventListener('contextmenu', onContext);
    el.removeEventListener('dragstart', onNativeDrag);
  };
}

export const vTaskDrag = {
  mounted(el, binding) {
    el._taskDragValue = binding.value;
    el.classList.add('draggable-task');
    bind(el, () => el._taskDragValue);
  },
  updated(el, binding) {
    el._taskDragValue = binding.value;
  },
  unmounted(el) {
    el._taskDrag?.();
  },
};
