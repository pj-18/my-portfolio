/**
 * /tours/, every trip on one map. Scrolling goes from trip to trip and draws each one's line; this file
 * times the words, puts the names on the map and starts the film. Without the `take` class (reduced
 * motion, data saver, no WebGL) the page is a normal document and nothing here but the links applies.
 */
import '../tours';
import { makeReel } from '../take/reel';
import { steady } from '../take/steady';
import type { AtlasTour, Spot } from '../../lib/atlas';
import { DRAWN, type LandInfo } from '../../lib/land';
import type { Atlas, Quality } from './world';

const root = document.documentElement;
const all = <T extends HTMLElement>(selector: string, from: ParentNode = document) => [...from.querySelectorAll<T>(selector)];
const one = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

const sections = all('.ch');
const { measure, place, seek } = makeReel(sections);
const beats = all('[data-beat]').map((el) => {
  const [from, to] = el.dataset.beat!.split(' ').map(Number);
  return { el, scene: sections.indexOf(el.closest<HTMLElement>('.ch')!), from, to };
});
const stages = sections.map((s) => s.querySelector<HTMLElement>('.ch__stage'));
const days = sections.map((s) => all('[data-day]', s));
const railLinks = all<HTMLAnchorElement>('[data-chapter]');
const railFill = one('[data-rail-fill]');

interface Scene {
  land: LandInfo;
  src: string;
  tours: AtlasTour[];
}

let current = -1;
function words(u: number) {
  const scene = Math.min(Math.floor(u), sections.length - 1);
  const p = u - scene;
  if (railFill) railFill.style.transform = `scaleY(${clamp(u / Math.max(1, sections.length - 1))})`;
  if (scene !== current) {
    current = scene;
    stages.forEach((stage, i) => stage?.classList.toggle('is-live', i === scene));
    for (const link of railLinks) {
      if (link.dataset.chapter === sections[scene].id) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
    document.body.style.setProperty('--tint', getComputedStyle(sections[scene]).getPropertyValue('--tint'));
    document.body.classList.toggle('at-start', scene === 0);
    document.body.classList.toggle('at-end', scene === sections.length - 1);
  }
  for (const beat of beats) beat.el.classList.toggle('on', beat.scene === scene && p >= beat.from && p <= beat.to);
}

function film({ land, src, tours }: Scene) {
  const canvas = one<HTMLCanvasElement>('[data-lens]');
  if (!canvas) return;

  interface Name {
    el: HTMLElement;
    at: Spot;
    /** The chapter it belongs to, or null for the trips' own names, which show from high up. */
    scene: number | null;
    left: boolean;
    width: number;
    height: number;
  }
  const names: Name[] = all('[data-spot]').map((el) => ({
    el,
    at: el.dataset.spot!.split(',').map(Number) as Spot,
    scene: 'tour' in el.dataset ? null : sections.indexOf(el.closest<HTMLElement>('.ch')!),
    left: 'left' in el.dataset,
    width: 0,
    height: 0,
  }));

  let world: Atlas | null = null;
  let u = place();
  let before = performance.now();
  const started = before;
  let width = 0;
  let height = 0;
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  const forced = new URLSearchParams(location.search).get('quality'); // ?quality=0|1|2 pins the level, for testing

  /** The canvas ignores the few pixels a phone's address bar takes and gives back. */
  const fit = () => {
    measure();
    for (const name of names) {
      name.width = name.el.offsetWidth;
      name.height = name.el.offsetHeight;
    }
    const w = window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    if (w === width && Math.abs(h - height) < 2) return;
    width = w;
    height = h;
    world?.resize(w, h, window.devicePixelRatio);
  };

  /** Stands the names on the map, on stems, without letting two of them overlap. */
  const label = (w: Atlas, now: number) => {
    const scene = Math.floor(now);
    const p = now - scene;
    const talk = beats.find((b) => b.el.classList.contains('on'))?.el.getBoundingClientRect();
    const above = scene === 0 || scene === sections.length - 1;
    const taken: { x: number; y: number; r: number; b: number }[] = [];
    const wanted = names
      .filter((n) => (n.scene === null ? above : n.scene === scene && p > 0.03 && p < 0.97))
      .map((name) => ({ name, ...w.spot(name.at) }))
      // from the front of the map to the back, so a name that has to give way goes up, clear of the one in front
      .sort((a, b) => b.y - a.y);
    const shown = new Set<Name>();
    const edge = 14;
    for (const { name, x, y } of wanted) {
      if (x < edge || x > width - edge || y < 60 || y > height - 20) continue;
      const over = x + name.width > width - edge;
      const left = (name.left && x - name.width > edge) || (over && x - name.width > edge);
      const x0 = left ? x - name.width : x;
      // a trip's name that belongs out to sea but has no room there hangs below, clear of the trip's own line
      const below = name.scene === null && name.left && !left;
      let stem = name.scene === null ? 34 : 20;
      const top = () => (below ? y + stem : y - stem - name.height);
      const box = () => ({ x: x0 - 4, y: top(), r: x0 + name.width + 4, b: top() + name.height });
      const hit = () => taken.some((t) => box().x < t.r && box().r > t.x && box().y < t.b && box().b > t.y);
      while (hit() && stem < 130) stem += 6;
      if (hit() || box().y < 56) continue;
      if (talk && box().x < talk.right && box().b > talk.top && box().y < talk.bottom) continue;
      taken.push(box());
      shown.add(name);
      name.el.classList.toggle('is-left', left);
      name.el.classList.toggle('is-below', below);
      name.el.style.setProperty('--stem', `${stem}px`);
      name.el.style.transform = `translate(${x0.toFixed(1)}px, ${top().toFixed(1)}px)`;
    }
    for (const name of names) name.el.classList.toggle('on', shown.has(name));
  };

  const watch = steady(
    () => world?.soften(window.devicePixelRatio),
    () => world?.restore(window.devicePixelRatio),
  );

  const loop = (now: number) => {
    requestAnimationFrame(loop);
    const ms = now - before;
    before = now;
    const dt = Math.min(0.1, ms / 1000);
    const target = place();
    words(target);
    if (Math.abs(target - u) > 0.9) {
      world?.fly();
      u = target;
    } else u += (target - u) * (1 - Math.exp(-dt * 6));
    // the days light up with the line, not ahead of it
    const scene = Math.floor(target);
    const list = days[scene];
    if (list.length) {
      const reached = Math.floor(clamp((u - scene - DRAWN[0]) / (DRAWN[1] - DRAWN[0]), 0, 0.9999) * list.length);
      list.forEach((day, i) => {
        day.classList.toggle('passed', i <= reached);
        day.classList.toggle('now', i === reached);
      });
    }
    if (!world) return;
    if (forced === null) watch(ms);
    pointer.sx += (pointer.x - pointer.sx) * (1 - Math.exp(-dt * 3));
    pointer.sy += (pointer.y - pointer.sy) * (1 - Math.exp(-dt * 3));
    world.point(pointer.sx, pointer.sy);
    world.frame(u, dt, (now - started) / 1000);
    label(world, u);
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

  /* Tabbing to something that isn't on screen goes to where it is. */
  document.addEventListener('focusin', (event) => {
    const el = event.target as HTMLElement;
    if (!el.matches(':focus-visible')) return;
    if (el.closest('[data-tour]')) {
      if (current !== 0 && current !== sections.length - 1) seek(0);
      return;
    }
    const beat = beats.find((b) => b.el.contains(el));
    if (beat && !beat.el.classList.contains('on')) seek(beat.scene, 0.12);
  });

  /* A trip's link flies there: the scroll jumps, and the camera makes its own way over (`fly`). */
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!root.classList.contains('take')) return;
    const id = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href^="#"]')?.getAttribute('href')?.slice(1);
    const scene = sections.findIndex((s) => s.id === id);
    if (scene < 0) return;
    event.preventDefault();
    history.pushState(null, '', scene ? `#${id}` : location.pathname + location.search);
    measure();
    if (Math.abs(scene + 0.12 - u) <= 0.9) world?.fly();
    seek(scene, scene ? 0.1 : 0);
    if (scene) u = place();
    const heading = sections[scene].querySelector<HTMLElement>('h1, h2');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus({ preventScroll: true });
  });

  const roll = async () => {
    let lost = false;
    try {
      const [{ Atlas }, { readLand }] = await Promise.all([import('./world'), import('./land')]);
      const picture = await readLand(src);
      const handheld = window.matchMedia('(pointer: coarse)').matches;
      const modest = handheld || (navigator.hardwareConcurrency ?? 8) <= 4;
      const quality = (forced !== null ? clamp(Number(forced) || 0, 0, 2) : modest ? 1 : 2) as Quality;
      const made = new Atlas(canvas, land, picture, tours, quality, handheld);
      canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        lost = true;
        world = null;
        still();
      });
      const [w, h] = [width, height];
      made.resize(w, h, window.devicePixelRatio);
      await made.warm();
      if (lost) return;
      if (w !== width || h !== height) made.resize(width, height, window.devicePixelRatio);
      u = place();
      made.frame(u, 0, (performance.now() - started) / 1000); // the first frame is a slow one: before the fade
      world = made;
      root.classList.add('rolling');
    } catch (error) {
      if (lost) return;
      console.warn('The map could not start; showing the plain page.', error);
      world = null;
      still();
    }
  };
  roll();
}

/** Fall back to the plain document, keeping the reader's place. */
function still() {
  const id = sections[Math.max(0, current)]?.id;
  root.classList.remove('take', 'rolling');
  measure();
  if (id && id !== 'top') document.getElementById(id)?.scrollIntoView();
}

const data = one('[data-atlas]')?.textContent;
if (data && root.classList.contains('take')) film(JSON.parse(data));
else root.classList.remove('take');
