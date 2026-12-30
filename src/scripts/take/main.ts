/**
 * The home page, one take. Scroll position picks the moment; this file times the words, pins the
 * page's own posters, prints and labels into the picture, and runs the small controls.
 * Without the `take` class (reduced motion, data saver, no WebGL) the page is a normal document and
 * only the controls at the bottom apply.
 */
import '../admits';
import { showStatus } from '../../lib/up-next';
import { drawLogos } from './logos';
import { PLAY, SPEAK } from './slide';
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
  /** Which poster these words are the label of, or -1. */
  poster: number;
}

const reel = all('[data-film]');
const beats: Beat[] = all('[data-beat]').map((el) => {
  const [from, to] = (el.dataset.beat ?? '0 1').split(' ').map(Number);
  const poster = reel.indexOf(el.closest<HTMLElement>('[data-film]')!);
  return { el, scene: sections.indexOf(el.closest<HTMLElement>('.ch')!), from, to, poster };
});
/* The stretch of the diary the posters' labels share: from the first one to whatever is said after them. */
const first = beats.find((b) => b.poster === 0);
const labelled = {
  from: first?.from ?? 0,
  to: Math.min(1, ...beats.filter((b) => first && b.scene === first.scene && b.poster < 0 && b.from > first.from).map((b) => b.from)),
};
/** The nearest poster still in the picture (-1 for none), or null while there is no picture to go by. */
let front: number | null = null;
const stages = sections.map((s) => s.querySelector<HTMLElement>('.ch__stage'));
const run = beats.find((b) => b.el.hasAttribute('data-run'));
const tests = all('[data-test]');
const end = one('[data-end]');
const blackout = one('[data-blackout]');

/** Seconds of the opening that have played. It starts by itself, and the words wait for it (see slide.ts). */
let played = 0;
/** Starts it again, for "Roll it again". */
const replay = () => {
  if (root.classList.contains('rolling')) played = 0;
};

/** The words on screen right now, so labels in the scene can keep clear of them. */
let spoken: DOMRect | null = null;
let speaking: HTMLElement | null = null;

function words(u: number) {
  const scene = Math.min(Math.floor(u), sections.length - 1);
  const p = u - scene;
  stages.forEach((stage, i) => stage?.classList.toggle('is-live', i === scene));
  let now: HTMLElement | null = null;
  for (const beat of beats) {
    const early = scene === 0 && played < SPEAK && !root.classList.contains('waived');
    // a poster's label stays until its poster has gone, however far the camera trails the scroll
    const due = beat.poster < 0 || front === null ? p >= beat.from && p <= beat.to : beat.poster === front && p >= labelled.from && p < labelled.to;
    if (beat.el.classList.toggle('on', beat.scene === scene && due && !early)) now = beat.el;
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

/**
 * A phone that runs out of memory kills the page without a word and loads it again. While the film is on screen it counts
 * as a crash, and leaving takes that back: what is still counted on arrival really was one. After one the film starts at its
 * lightest, and after two the script in Base.astro leaves it out.
 */
function crashes(): number {
  const KEY = 'pj:crashes';
  try {
    const before = Number(sessionStorage.getItem(KEY)) || 0;
    const mark = () => sessionStorage.setItem(KEY, String(before + (document.hidden || !root.classList.contains('take') ? 0 : 1)));
    mark();
    document.addEventListener('visibilitychange', mark);
    window.addEventListener('pagehide', () => sessionStorage.setItem(KEY, String(before)));
    window.addEventListener('pageshow', mark);
    return before;
  } catch {
    return 0; // no storage: nothing to go by
  }
}

function film() {
  const canvas = one<HTMLCanvasElement>('[data-lens]');
  if (!canvas) return;

  const posters = all('.poster');
  const prints = all('.print');
  const tools = all('[data-tool]');
  const films = sections.findIndex((s) => s.id === 'films');
  const share = Number(sections[0].dataset.car);

  const script: Script = {
    scenes: sections.map((s) => s.dataset.scene ?? 'top'),
    films: all('[data-film]').map((el) => Number(el.dataset.film)),
    photos: all('[data-photo]').map((el, i) => ({ at: Number(el.dataset.photo), ratio: Number(prints[i].dataset.w) / Number(prints[i].dataset.h) })),
    tools: tools.length,
    song: one('#music')?.dataset.record ?? '',
    car: { ...JSON.parse(one('#car-data')?.textContent ?? '{}'), share },
    run: run ? [run.from, run.to] : [0.45, 0.76],
  };

  let world: World | null = null;
  let whole = false; // every set is in place, not just the opening's
  let u = place();
  let speed = 0;
  let before = performance.now();
  let time = 0; // seconds on the film's own clock: rain, dust, the record. It stands still while the film rests
  let width = 0;
  let height = 0;
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  const forced = new URLSearchParams(location.search).get('quality'); // ?quality=0|1|2 pins the level, for testing
  const crashed = crashes() > 0;
  const refreshed = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'reload';
  let stopped: number | null = null; // stopAt(2.5) in the console holds the opening at that second, while developing
  if (import.meta.env.DEV) Object.assign(window, { stopAt: (second: number | null) => (stopped = second) });

  /* Left alone for a while, the film slows to a stop and is no longer drawn, which spares the battery. A scroll, a touch,
     a key or the mouse sets it going again. */
  const LINGER = 10_000;
  const viewer = one<HTMLDialogElement>('[data-viewfinder]');
  let stirred = before; // when the visitor last did something
  let pace = 1; // how fast the clock runs, 0 to 1
  let scrolled = window.scrollY;
  const stir = () => (stirred = performance.now());
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'focusin']) window.addEventListener(type, stir, { passive: true });
  document.addEventListener('visibilitychange', stir);

  /** The canvas ignores the few pixels a phone's address bar takes and gives back. */
  const fit = () => {
    measure();
    const w = window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    if (w === width && Math.abs(h - height) < 2) return;
    width = w;
    height = h;
    stir(); // a new size clears the canvas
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
    return opacity;
  };

  const pins = (scene: number) => {
    if (!world) return;
    const w = world;
    // on a tall screen the posters come straight at the camera, so one has to be gone before the next is up
    const [near, far]: [number, number][] = w.tall ? [[3.6, 4.8], [7.5, 12]] : [[3, 4.4], [9.5, 15]];
    front = posters.map((el, i) => pin(el, w.posters[i], scene === films, near, far)).findIndex((opacity) => opacity > 0);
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
    // an open photo covers the whole page, so there is nothing to draw
    if (world && viewer?.open) return void stir();
    // it also keeps going until everything is built and the opening has played, and while a song does
    if (!whole || played < PLAY || playing || stopped !== null || window.scrollY !== scrolled) stir();
    scrolled = window.scrollY;
    const resting = now - stirred > LINGER;
    if (world && resting && pace === 0) return;
    pace = clamp(pace + (resting ? -ms / 2000 : ms / 500));
    time += dt * pace;
    let target = place();
    if (world) {
      // the opening plays by itself up to its resting frame. A visitor who scrolls sooner sees the rest of it quickly, then goes on from there
      if (target >= share) played = Math.max(played, PLAY);
      played += dt * (played >= PLAY ? pace : target > 0.004 ? 2.5 : 1);
      if (stopped !== null) played = stopped;
      if (played < PLAY) target = 0;
    }
    const was = u;
    // a long jump (a chapter link, the End key) is a cut; anything else is a glide
    if (Math.abs(target - u) > 0.9) u = target;
    else u += (target - u) * (1 - Math.exp(-dt * 7));
    const rate = dt > 0 && Math.abs(target - was) <= 0.9 ? (u - was) / dt : 0;
    speed += (clamp(rate * 1.6, -1, 1) - speed) * (1 - Math.exp(-dt * 6));
    pointer.sx += (pointer.x - pointer.sx) * (1 - Math.exp(-dt * 3));
    pointer.sy += (pointer.y - pointer.sy) * (1 - Math.exp(-dt * 3));
    const page = place();
    chrome(page);
    if (world) {
      watch(ms); // before drawing: a change of resolution clears the canvas
      world.point(pointer.sx, pointer.sy);
      world.frame(u, speed, time, played);
      pins(Math.floor(u));
    }
    words(page); // after the posters are placed: their labels go by what is in the picture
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
    // a press on a photo must open it: scrolling now would slide it out from under the pointer before the click lands
    if (el.matches('.print:not(:focus-visible)')) return;
    const item = el.closest<HTMLElement>('[data-film], [data-photo]');
    const beat = beats.find((b) => b.el === (item ? item.querySelector('[data-beat]') : el.closest('[data-beat]')));
    if (beat && !beat.el.classList.contains('on')) scrollToMoment(beat.scene, (beat.from + beat.to) / 2);
  });

  /* A rev counter covers the page (Loader.astro) while three.js is fetched and the opening is built. Then the opening
     plays, and the rest of the film is built once it has. */
  const loader = one('[data-loader]');
  /** What is being worked on once this much is loaded. The shares are those of `warm()` in world.ts, plus the code's quarter. */
  const STEPS: [number, string][] = [[0.25, 'Starting the engine'], [0.47, 'Building the Polo'], [0.85, 'Lighting the forest'], [1, 'Test drive']];
  const loaded = (part: number, doing = STEPS.find(([until]) => part < until)?.[1] ?? 'Ready') => {
    loader?.style.setProperty('--loaded', String(part));
    const percent = Math.round(part * 100);
    loader?.setAttribute('aria-valuenow', String(percent));
    const text = loader?.querySelector('[data-percent]');
    if (text) text.textContent = `${percent}%`;
    const step = loader?.querySelector('[data-step]');
    if (step) step.textContent = doing;
    loader?.classList.toggle('is-ready', part >= 1);
  };
  const arriving = import('./world');
  arriving.then(() => loaded(0.25)).catch(() => {});
  /** The next frame, or soon after in a background tab, which has none. */
  const drawn = () =>
    new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
      window.setTimeout(resolve, 200);
    });
  const roll = async () => {
    let lost = false;
    try {
      // two frames, so the words are on screen before the heavy work starts. The scene writes in Archivo, the number plates in Cormorant Garamond
      const painted = drawn().then(drawn);
      const [{ World }] = await Promise.all([arriving, painted, document.fonts?.load('600 25px "Archivo Variable"').catch(() => null), document.fonts?.load('italic 600 80px "Cormorant Garamond"').catch(() => null)]);
      const handheld = window.matchMedia('(pointer: coarse)').matches;
      const modest = handheld || (navigator.hardwareConcurrency ?? 8) <= 4;
      const quality = (forced !== null ? clamp(Number(forced) || 0, 0, 2) : crashed ? 0 : modest ? 1 : 2) as Quality;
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
      // a refresh in the opening starts it again. Nobody can scroll behind the loader, so it is the browser that put the page
      // back there, and going on from that would hurry the opening along. Further in, the visitor keeps their place
      if (refreshed && place() < 1 && !root.classList.contains('waived')) {
        if (document.readyState !== 'complete') {
          // until the page has loaded, the browser would put it back again
          history.scrollRestoration = 'manual';
          window.addEventListener('load', () => window.setTimeout(() => (history.scrollRestoration = 'auto')), { once: true });
        }
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      const opening = place() < share * 0.5;
      await made.warm(opening, forced === null, window.devicePixelRatio, (part) => loaded(0.25 + part * 0.75, opening ? undefined : 'Finding your place'));

      const fill = async () => {
        // the corridor's signs are a bonus: without them the film still runs
        const logos = await drawLogos([...document.querySelectorAll<SVGElement>('[data-sign]')], quality === 2 || handheld ? 384 : 256).catch(() => null);
        await made.fill(logos, () => lost);
        whole = !lost;
      };
      if (!opening) await fill(); // already further in: that part isn't there yet
      if (lost) return;
      if (w !== width || h !== height) made.resize(width, height, window.devicePixelRatio);
      u = place();
      // the first frame is a slow one, so it is drawn before the fade starts
      // already past the opening, or already reading: the loader gives up after a while (Loader.astro)
      if (!opening || root.classList.contains('waived')) played = PLAY;
      made.frame(u, 0, time, played);
      loaded(1);
      await new Promise((resolve) => window.setTimeout(resolve, 420)); // the revs reach the redline
      if (lost) return;
      before = performance.now();
      world = made;
      await drawn();
      if (lost) return;
      root.classList.add('rolling');
      // building the rest would make the opening stutter
      while (opening && played < PLAY && !lost) await new Promise((resolve) => window.setTimeout(resolve, 100));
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
  root.classList.remove('take', 'rolling', 'waived');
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
    if (scene === 0) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      replay();
    }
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

/* ---------- the booked show keeps itself current ---------- */

const show = one('[data-show]');
const refresh = () => {
  if (show) {
    const { day, start, wraps, gone, offset } = show.dataset;
    const status = showStatus({ day: Number(day), start: start ? Number(start) : null, wraps: wraps ? Number(wraps) : null, gone: Number(gone) }, Date.now(), Number(offset));
    show.hidden = status.state === 'gone';
    show.querySelector('[data-show-num]')!.textContent = status.num;
    show.querySelector('[data-show-unit]')!.textContent = status.unit;
  }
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
