/**
 * The home page, one take. Scroll position picks the moment; this file times the words, pins the
 * page's own posters, prints and labels into the picture, and runs the small controls.
 * Without the `take` class (reduced motion, data saver, no WebGL) the page is a normal document and
 * only the controls at the bottom apply.
 */
import '../admits';
import { showStatus } from '../../lib/up-next';
import { tripStatus } from '../../lib/tours';
import { drawLogos } from './logos';
import type { Pin, Quality, Script, World } from './world';

const root = document.documentElement;
const all = <T extends HTMLElement>(selector: string, from: ParentNode = document) => [...from.querySelectorAll<T>(selector)];
const one = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const pad = (n: number) => String(n).padStart(2, '0');

const sections = all<HTMLElement>('.ch');
const links = all<HTMLAnchorElement>('[data-chapter]');
const RUNTIME = 2 * 3600 + 7 * 60;

/* ---------- where are we? ---------- */

let tops: { top: number; height: number }[] = [];
const measure = () => {
  tops = sections.map((s) => ({ top: s.offsetTop, height: s.offsetHeight }));
};
/** Chapter index plus progress through it. */
const place = () => {
  const y = window.scrollY;
  let i = 0;
  while (i < tops.length - 1 && y >= tops[i + 1].top - 0.5) i++;
  const { top, height } = tops[i];
  return i + clamp((y - top) / height, 0, i === tops.length - 1 ? 1 : 0.99999);
};

const runtime = one('[data-runtime]');
const railFill = one('[data-rail-fill]');
let current = -1;
function chrome(u: number) {
  const max = root.scrollHeight - window.innerHeight;
  const share = max > 0 ? clamp(window.scrollY / max) : 0;
  const t = Math.round(share * RUNTIME);
  if (runtime) runtime.textContent = `${pad(Math.floor(t / 3600))}:${pad(Math.floor((t % 3600) / 60))}:${pad(t % 60)}`;
  // the rail's stops are evenly spaced, so its fill follows chapters rather than pixels
  if (railFill) railFill.style.transform = `scaleY(${clamp(u / Math.max(1, sections.length - 1))})`;
  const i = Math.min(Math.floor(u), sections.length - 1);
  if (i === current) return;
  current = i;
  document.body.dataset.scene = sections[i].dataset.scene ?? 'top';
  links.forEach((link) => {
    if (link.dataset.chapter === sections[i].id) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  });
}

/* ---------- the take ---------- */

interface Beat {
  el: HTMLElement;
  scene: number;
  from: number;
  to: number;
}

const beats: Beat[] = all('[data-beat]').map((el) => {
  const [from, to] = (el.dataset.beat ?? '0 1').split(' ').map(Number);
  return { el, scene: sections.indexOf(el.closest<HTMLElement>('.ch')!), from, to };
});
const stages = sections.map((s) => s.querySelector<HTMLElement>('.ch__stage'));
const run = beats.find((b) => b.el.hasAttribute('data-run'));
const tests = all('[data-test]');
const end = one('[data-end]');
const blackout = one('[data-blackout]');

/** The words on screen right now, so labels in the scene can keep clear of them. */
let spoken: DOMRect | null = null;
let speaking: HTMLElement | null = null;

function words(u: number) {
  const scene = Math.min(Math.floor(u), sections.length - 1);
  const p = u - scene;
  stages.forEach((stage, i) => stage?.classList.toggle('is-live', i === scene));
  let now: HTMLElement | null = null;
  for (const beat of beats) {
    if (beat.el.classList.toggle('on', beat.scene === scene && p >= beat.from && p <= beat.to)) now = beat.el;
  }
  if (now !== speaking) {
    speaking = now;
    spoken = now?.getBoundingClientRect() ?? null;
  }
  if (run) {
    const ran = scene === run.scene ? (p - run.from) / (run.to - run.from) : scene > run.scene ? 1 : 0;
    tests.forEach((test, i) => test.classList.toggle('passed', ran > 0.12 + (i / tests.length) * 0.72));
  }
  const foot = end?.getBoundingClientRect().top ?? Infinity;
  document.body.classList.toggle('at-end', foot < window.innerHeight * 0.72);
  // on a phone the footer is taller than the screen: get the bar out of its way
  document.body.classList.toggle('deep-end', foot < 0);
}

const scrollToMoment = (scene: number, p: number) => window.scrollTo({ top: tops[scene].top + tops[scene].height * p + 1, behavior: 'instant' });

function film() {
  const canvas = one<HTMLCanvasElement>('[data-lens]');
  if (!canvas) return;

  const posters = all('.poster');
  const prints = all('.print');
  const tools = all('[data-tool]');
  const towns = all('[data-town]').map((el) => ({ el, at: el.dataset.town!.split(',').map(Number) as [number, number] }));
  const films = sections.findIndex((s) => s.id === 'films');
  const road = sections.findIndex((s) => s.id === 'road');
  const roadEl = sections[road];
  const roadData = one('#road-data')?.textContent;

  const script: Script = {
    scenes: sections.map((s) => s.dataset.scene ?? 'top'),
    films: all('[data-film]').map((el) => Number(el.dataset.film)),
    photos: all('[data-photo]').map((el, i) => ({ at: Number(el.dataset.photo), ratio: Number(prints[i].dataset.w) / Number(prints[i].dataset.h) })),
    tools: tools.length,
    song: one('#music')?.dataset.record ?? '',
    road: roadData && roadEl ? { ...JSON.parse(roadData), from: Number(roadEl.dataset.from), to: Number(roadEl.dataset.to) } : null,
    run: run ? [run.from, run.to] : [0.45, 0.76],
  };

  let world: World | null = null;
  let whole = false; // every set is in place, not just the opening's
  let u = place();
  let speed = 0;
  let before = performance.now();
  const started = before;
  let width = 0;
  let height = 0;
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  const forced = new URLSearchParams(location.search).get('quality'); // ?quality=0|1|2 pins the level, for testing

  /** The canvas ignores the few pixels a phone's address bar takes and gives back. */
  const fit = () => {
    measure();
    const w = window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    if (w === width && Math.abs(h - height) < 2) return;
    width = w;
    height = h;
    world?.resize(w, h, window.devicePixelRatio);
  };

  const pin = (el: HTMLElement, at: Pin, live: boolean, near: [number, number], far: [number, number]) => {
    const laid = live && world ? world.lay(at, el.offsetHeight || 1) : null;
    const d = laid?.distance ?? 0;
    const opacity = laid?.transform ? clamp((d - near[0]) / (near[1] - near[0])) * clamp((far[1] - d) / (far[1] - far[0])) : 0;
    el.style.opacity = opacity.toFixed(3);
    el.classList.toggle('is-near', opacity > 0.5);
    if (laid?.transform && opacity > 0) {
      el.style.transform = laid.transform;
      el.style.zIndex = String(Math.round(1000 - d * 10));
    }
  };

  const pins = (scene: number) => {
    if (!world) return;
    const w = world;
    // on a tall screen the posters come straight at the camera, so one has to be gone before the next is up
    const [near, far]: [number, number][] = w.tall ? [[3.6, 4.8], [7.5, 12]] : [[3, 4.4], [9.5, 15]];
    posters.forEach((el, i) => pin(el, w.posters[i], scene === films, near, far));
    const dark = sections.findIndex((s) => s.id === 'darkroom');
    prints.forEach((el, i) => {
      pin(el, w.prints[i], scene === dark, [1, 2], [14, 24]);
      const middle = beats.find((b) => b.el.parentElement === el.parentElement);
      if (middle?.el.classList.contains('on')) el.classList.add('developed');
    });
    const label = (el: HTMLElement, at: { x: number; y: number; distance: number }, live: boolean, near: number, far: number) => {
      const covered = spoken && at.x < spoken.right + 12 && at.y > spoken.top - 12;
      const inside = live && !covered && at.distance > near && at.x > 8 && at.x < width - 16 - el.offsetWidth && at.y > 72 && at.y < height - 90;
      const opacity = inside ? clamp((at.distance - near) / 1.2) * clamp((far - at.distance) / (far * 0.25)) : 0;
      el.style.opacity = opacity.toFixed(3);
      if (opacity > 0) el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    };
    tools.forEach((el, i) => label(el, w.spot(w.tools[i]), scene === run?.scene && u - scene > 0.74, 1.6, 17));
    if (w.town) for (const { el, at } of towns) label(el, w.spot(w.town(at)), scene === road && u - scene > 0.1, 2, 90);
  };

  /* Step the quality down if this device can't hold a steady picture. Some are held to 30 frames a second
     whatever they draw (an iPhone saving power): there a lesser picture is no faster, so the best one comes back. */
  const WINDOW = 45;
  let slow = 0;
  let counted = -WINDOW; // the first frames are busy uploading
  let first = 0; // the average at the best quality, once that was too slow
  let held: boolean | null = null; // null until one step down has shown which it is
  const watch = (ms: number) => {
    if (!whole || forced !== null || document.hidden || ms > 400) return; // still building: slow frames say nothing yet
    if (++counted <= 0) return;
    slow += ms;
    if (counted < WINDOW) return;
    const average = slow / counted;
    counted = slow = 0;
    if (first && held === null) {
      held = first < 37 && Math.abs(average - first) < 3;
      if (held) return world?.restore(window.devicePixelRatio);
    }
    if (average <= (held ? 40 : 25)) return;
    first ||= average;
    world?.soften(window.devicePixelRatio);
  };

  const loop = (now: number) => {
    requestAnimationFrame(loop);
    const ms = now - before;
    before = now;
    const dt = Math.min(0.1, ms / 1000);
    const target = place();
    const was = u;
    // a long jump (a chapter link, the End key) is a cut; anything else is a glide
    if (Math.abs(target - u) > 0.9) u = target;
    else u += (target - u) * (1 - Math.exp(-dt * 7));
    const rate = dt > 0 && Math.abs(target - was) <= 0.9 ? (u - was) / dt : 0;
    speed += (clamp(rate * 1.6, -1, 1) - speed) * (1 - Math.exp(-dt * 6));
    pointer.sx += (pointer.x - pointer.sx) * (1 - Math.exp(-dt * 3));
    pointer.sy += (pointer.y - pointer.sy) * (1 - Math.exp(-dt * 3));
    chrome(target);
    words(target);
    if (!world) return;
    watch(ms); // before drawing: a change of resolution clears the canvas
    world.point(pointer.sx, pointer.sy);
    world.frame(u, speed, (now - started) / 1000);
    pins(Math.floor(u));
  };

  fit();
  window.addEventListener('resize', fit);
  window.addEventListener('load', fit);
  document.fonts?.ready.then(fit);
  if (window.matchMedia('(hover: hover)').matches) {
    window.addEventListener('pointermove', (e) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
    });
  }
  requestAnimationFrame(loop);

  /* Tabbing to something that isn't on screen yet rolls the film to it. Coming back to the window also
     focuses whatever had focus before (often a title from a chapter link), and that must not move the film. */
  let left: Element | null = null;
  window.addEventListener('blur', () => (left = document.activeElement));
  document.addEventListener('focusin', (event) => {
    const el = event.target as HTMLElement;
    const returning = el === left;
    left = null;
    if (returning) return;
    const item = el.closest<HTMLElement>('[data-film], [data-photo]');
    const beat = beats.find((b) => b.el === (item ? item.querySelector('[data-beat]') : el.closest('[data-beat]')));
    if (beat && !beat.el.classList.contains('on')) scrollToMoment(beat.scene, (beat.from + beat.to) / 2);
  });

  /* The words come first, over a still of the opening (.plate). three.js is fetched meanwhile, the opening is built and
     takes the still's place, and the rest of the film is built behind it. */
  const arriving = import('./world');
  /** The next frame, or soon after in a background tab, which has none. */
  const drawn = () =>
    new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
      window.setTimeout(resolve, 200);
    });
  const roll = async () => {
    let lost = false;
    try {
      // two frames, so the words are on screen before the heavy work starts. The scene writes in Archivo
      const painted = drawn().then(drawn);
      const [{ World }] = await Promise.all([arriving, painted, document.fonts?.load('600 25px "Archivo Variable"').catch(() => null)]);
      const handheld = window.matchMedia('(pointer: coarse)').matches;
      const modest = handheld || (navigator.hardwareConcurrency ?? 8) <= 4;
      const quality = (forced !== null ? clamp(Number(forced) || 0, 0, 2) : modest ? 1 : 2) as Quality;
      const made = new World(canvas, script, quality, handheld, width / height);
      canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        lost = true;
        world = null;
        still();
      });
      await drawn();
      const [w, h] = [width, height];
      made.resize(w, h, window.devicePixelRatio);
      await made.warm();

      const fill = async () => {
        // the corridor's signs are a bonus: without them the film still runs
        const logos = await drawLogos([...document.querySelectorAll<SVGElement>('[data-sign]')], quality === 2 || handheld ? 384 : 256).catch(() => null);
        await made.fill(logos, () => lost);
        whole = !lost;
      };
      const opening = place() < 0.15;
      if (!opening) await fill(); // already further in: that part isn't there yet
      if (lost) return;
      if (w !== width || h !== height) made.resize(width, height, window.devicePixelRatio);
      u = place();
      // the first frame is a slow one, so it is drawn before the fade starts
      made.frame(u, 0, (performance.now() - started) / 1000);
      world = made;
      await drawn();
      if (lost) return;
      root.classList.add('rolling');
      if (opening) await fill();
    } catch (error) {
      if (lost) return;
      console.warn('The film could not start; showing the still version.', error);
      world = null;
      still();
    }
  };
  roll();
}

/** Fall back to the plain document, keeping the reader's chapter. */
function still() {
  const id = sections[Math.max(0, current)]?.id;
  root.classList.remove('take', 'rolling');
  all('.poster, .print, .tag').forEach((el) => el.removeAttribute('style'));
  measure();
  if (id && id !== 'top') document.getElementById(id)?.scrollIntoView();
}

measure();
if (root.classList.contains('take')) film();
else {
  const update = () => chrome(place());
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', () => (measure(), update()));
  window.addEventListener('load', () => (measure(), update()));
  update();
}

/* ---------- chapter links ---------- */

const index = one<HTMLButtonElement>('[data-index]');
const openIndex = (open: boolean) => {
  index?.setAttribute('aria-expanded', String(open));
  document.body.classList.toggle('index-open', open);
};
index?.addEventListener('click', () => openIndex(index.getAttribute('aria-expanded') !== 'true'));
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || index?.getAttribute('aria-expanded') !== 'true') return;
  openIndex(false);
  index.focus();
});

/* In the take, a chapter link is a cut to black and back, not a two-minute scroll. */
document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href^="#"]');
  if (!link || link.dataset.mailReady) return;
  const id = link.getAttribute('href')!.slice(1);
  const scene = sections.findIndex((s) => s.id === id);
  openIndex(false);
  if (scene < 0 || !root.classList.contains('take') || !blackout) return;
  event.preventDefault();
  history.pushState(null, '', id === 'top' ? location.pathname + location.search : `#${id}`);
  blackout.style.opacity = '1';
  window.setTimeout(() => {
    measure();
    window.scrollTo({ top: tops[scene].top + (scene ? 2 : 0), behavior: 'instant' });
    const heading = sections[scene].querySelector<HTMLElement>('h1, h2');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus({ preventScroll: true });
    // focusing a title rolls the film to the middle of its words (see focusin); the opening starts at the very top
    if (scene === 0) window.scrollTo({ top: 0, behavior: 'instant' });
    window.setTimeout(() => (blackout.style.opacity = '0'), 90);
  }, 280);
});

/* ---------- the email, put together here so the full address is never in the HTML ---------- */

for (const link of all<HTMLAnchorElement>('[data-mail]')) {
  const { mailUser, mailDomain } = link.dataset;
  if (!mailUser || !mailDomain) continue;
  link.href = `mailto:${mailUser}@${mailDomain}`;
  link.dataset.mailReady = 'true';
  if ('mailPrint' in link.dataset) link.textContent = `${mailUser}@${mailDomain}`;
}

/* ---------- the booked show and the trip keep themselves current ---------- */

const show = one('[data-show]');
const trip = one('[data-trip-status]');
const refresh = () => {
  if (show) {
    const { day, start, wraps, gone, offset } = show.dataset;
    const status = showStatus({ day: Number(day), start: start ? Number(start) : null, wraps: wraps ? Number(wraps) : null, gone: Number(gone) }, Date.now(), Number(offset));
    show.hidden = status.state === 'gone';
    show.querySelector('[data-show-num]')!.textContent = status.num;
    show.querySelector('[data-show-unit]')!.textContent = status.unit;
  }
  if (trip) trip.textContent = tripStatus(trip.dataset.start!, Number(trip.dataset.days), Date.now(), Number(trip.dataset.offset)).label;
};
refresh();
window.setInterval(refresh, 60_000);

/* ---------- thirty-second previews ---------- */

let playing: HTMLButtonElement | null = null;
let audio: HTMLAudioElement | null = null;
const hush = () => {
  audio?.pause();
  playing?.setAttribute('aria-pressed', 'false');
  playing = null;
};
for (const button of all<HTMLButtonElement>('[data-preview]')) {
  button.addEventListener('click', () => {
    const again = playing === button;
    hush();
    if (again) return;
    audio ??= new Audio();
    audio.onended = hush;
    audio.src = button.dataset.preview!;
    playing = button;
    button.setAttribute('aria-pressed', 'true');
    audio.play().catch(() => {
      if (playing === button) hush();
    });
  });
}

/* ---------- the photo viewer ---------- */

const box = one<HTMLDialogElement>('[data-box]');
const frames = all<HTMLButtonElement>('[data-open]');
if (box && frames.length) {
  const image = box.querySelector<HTMLImageElement>('[data-box-img]')!;
  const title = box.querySelector<HTMLElement>('[data-box-title]')!;
  const meta = box.querySelector<HTMLElement>('[data-box-meta]')!;
  let shown = 0;
  const showFrame = (i: number) => {
    shown = (i + frames.length) % frames.length;
    const button = frames[shown];
    const item = button.closest('li')!;
    image.removeAttribute('srcset');
    image.width = Number(button.dataset.w);
    image.height = Number(button.dataset.h);
    image.style.background = button.style.getPropertyValue('--tone');
    image.sizes = '100vw';
    image.srcset = button.dataset.fullSet ?? '';
    image.src = button.dataset.full ?? '';
    image.alt = button.querySelector('img')?.alt ?? '';
    title.textContent = item.querySelector('[data-photo-title]')?.textContent ?? '';
    meta.textContent = ['[data-photo-place]', '[data-photo-exif]'].map((s) => item.querySelector(s)?.textContent).filter(Boolean).join('  ');
  };
  frames.forEach((button, i) => button.addEventListener('click', () => (showFrame(i), box.showModal())));
  box.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const step = target.closest<HTMLElement>('[data-box-step]')?.dataset.boxStep;
    if (step) showFrame(shown + Number(step));
    else if (target === box || target.closest('[data-box-close]')) box.close();
  });
  box.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowRight') showFrame(shown + 1);
    if (event.key === 'ArrowLeft') showFrame(shown - 1);
  });
}
