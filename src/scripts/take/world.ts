/**
 * The whole film: builds the sets, strings the thread through them, and moves the camera.
 * main.ts calls `frame()` with the scroll position; everything here is about pictures, not the page.
 */
import {
  ACESFilmicToneMapping,
  CanvasTexture,
  Color,
  FogExp2,
  HalfFloatType,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Quaternion,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  type Material,
  type Object3D,
  type Points,
  type ShaderMaterial,
  type Texture,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { shared } from './glsl';
import type { Sheet } from './logos';
import type { Driver } from './polo';
import { makeRally, type Rally } from './rally';
import {
  CINEMA,
  CORRIDOR,
  LINE,
  RECORD,
  floorAt,
  makeCinema,
  makeCorridor,
  makeDarkroom,
  makeDust,
  makeIris,
  makeLand,
  makeRecord,
  makeSigns,
  random,
  type RoadData,
} from './sets';
import { along, drop as dropAt, THROUGH } from './slide';
import { makeThread, type Knot } from './thread';
import { Track, type Key, type Pose } from './track';

export interface Script {
  /** The chapters on the page, in order ("top", "work", "films", …). */
  scenes: string[];
  /** When each poster and print is centre stage, as progress through its chapter. */
  films: number[];
  photos: { at: number; ratio: number }[];
  tools: number;
  song: string;
  /** `drift` is how much of the chapter the car takes, before the map; `driver` is who is in it. */
  road: (RoadData & { from: number; to: number; drift: number; driver: Driver }) | null;
  /** The test beat: the corridor passes over this stretch of the chapter. */
  run: [number, number];
}

/** Something from the page pinned into the scene. */
export interface Pin {
  matrix: Matrix4;
  /** Height in the scene; the element is scaled to match. */
  height: number;
}

/** A set, and the stretch of the film it is in the picture for. */
interface Part {
  from: number;
  to: number;
  object: Object3D;
}

const COLORS: Record<string, string> = {
  magenta: '#ff2f7a',
  red: '#ff2d16',
  green: '#2fe07a',
  amber: '#ff9a1f',
  cyan: '#25bfe6',
  mint: '#3df0c0',
  cobalt: '#3f86ff',
  violet: '#8f6bff',
  coral: '#ff6a42',
  orchid: '#d95cff',
};
const color = (name: string) => new Color(COLORS[name] ?? COLORS.magenta);

/**
 * Air colour, dust colour, fog density and where the subject sits (−1…1 of half the frame) per chapter.
 * On tall screens the words are underneath, so it only moves up: by `lift`.
 */
interface Mood {
  air: string;
  dust: string;
  fog: number;
  shift: [number, number];
  lift?: number;
}
const MOODS: Record<string, Mood> = {
  top: { air: '#070308', dust: '#ff9ac0', fog: 0.012, shift: [0.3, 0.04], lift: 0.3 },
  work: { air: '#030806', dust: '#9affc4', fog: 0.038, shift: [0.3, 0.1] },
  films: { air: '#0a0407', dust: '#ffd9a8', fog: 0.012, shift: [0.24, 0.02] },
  music: { air: '#02090d', dust: '#8fe6ff', fog: 0.014, shift: [0.22, 0.02] },
  darkroom: { air: '#1b0302', dust: '#ff6a4a', fog: 0.026, shift: [0.16, 0.06] },
  // the forest at the start of the road chapter, and the mist the car comes out of
  rally: { air: '#3e2a19', dust: '#ffd9a0', fog: 0.021, shift: [0.16, 0.05], lift: 0.16 },
  road: { air: '#04100f', dust: '#a8ffe6', fog: 0.012, shift: [0.2, 0.06] },
  credits: { air: '#070308', dust: '#ff9ac0', fog: 0.012, shift: [0.26, 0.1] },
};

/** The mist between two sets: gold on the way into the forest, and the inside of a drop on the way out. */
const MIST = { into: new Color('#7d5a33'), out: new Color('#184a3f'), fog: 0.32 };

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
/** Tall screens get a wider lens, so the subject still fits across. */
const fovFor = (aspect: number) => clamp((2 * Math.atan(Math.tan(0.31) / aspect) * 180) / Math.PI, 40, 74);

export type Quality = 0 | 1 | 2;

/** Where the subject sits on tall screens, unless its chapter says otherwise. */
const LIFT = 0.2;

export class World {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(40, 1, 0.1, 260);
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private lensPass: ShaderPass | null = null;
  private track!: Track;
  private pose: Pose = { pos: V(0, 0, 10), look: V(0, 0, 0), head: 0 };
  private parts: Part[] = [];
  /** Sets still to be made, in film order, and the moments to compile each one for. See `fill()`. */
  private later: { from: number; to: number; moments: number[]; make: () => Object3D }[] = [];
  private filled = false;
  private live: { open?: (u: number) => void; tick?: (u: number, time: number) => void }[] = [];
  /** The forest with the car in it, once it is made. */
  private rally: Rally | null = null;
  /** The knots where the line enters the forest, and leaves it. */
  private wayIn = -1;
  private wayOut = -1;
  private dust: Points;
  private air = new Color();
  private fog = new FogExp2(0x000000, 0.02);
  private size = new Vector2(1, 1);
  private pointer = new Vector2();
  private quality: Quality;
  /** Lowered before the glow goes, on a handheld that can't keep up. */
  private detail = 1;
  private view = new Matrix4();
  /** The stack's logos, for the corridor's walls. They arrive with `fill()`. */
  private logos: { sheet: Sheet; texture: CanvasTexture } | null = null;

  posters: Pin[] = [];
  prints: Pin[] = [];
  tools: Vector3[] = [];
  /** Turns a longitude and latitude into a place in the scene (only when there's a trip). */
  town: ((at: [number, number]) => Vector3) | null = null;
  /** Framed for a tall screen: the words are under the picture, not beside it. */
  tall = false;

  constructor(
    canvas: HTMLCanvasElement,
    private script: Script,
    private best: Quality,
    /** A phone or a tablet: a small screen with a lot of pixels. */
    private handheld: boolean,
    aspect: number,
  ) {
    const quality = best;
    this.quality = quality;
    this.renderer = new WebGLRenderer({ canvas, antialias: quality < 2, powerPreference: 'high-performance', stencil: false });
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV; // reading a shader's log waits for it to compile
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene.background = this.air;
    this.scene.fog = this.fog;
    this.scene.environmentIntensity = 0.16;
    this.dust = makeDust(quality === 0 ? 420 : 900);
    this.scene.add(this.dust);
    this.build(aspect);
  }

  private index(id: string) {
    return this.script.scenes.indexOf(id);
  }

  private show(object: Object3D, from: number, to: number) {
    this.scene.add(object);
    this.parts.push({ from, to, object });
  }

  /** For every set but the opening's: a promise to make it, so the first picture doesn't wait for the last. */
  private plan(from: number, to: number, moments: number[], make: () => Object3D) {
    this.later.push({ from, to, moments, make });
  }

  /**
   * Lays out the whole film (the thread, the camera, the pins) but only makes the opening's set.
   * The framing differs a little on tall screens.
   */
  private build(aspect: number) {
    const { script } = this;
    const tall = aspect < 0.9;
    const knots: Knot[] = [];
    const knot = (at: Vector3, c: Color, width = 1) => knots.push({ at, color: c, width }) - 1;
    const keys: Key[] = [];
    const key = (u: number, pos: Vector3, look: Vector3, head: number, cut = false) => keys.push({ u, pos, look, head, cut });
    const next = random(21);

    /* ---- opening: through the iris ---- */
    const magenta = color('magenta');
    const top = this.index('top');
    const iris = makeIris(V(0, 0, 0), magenta);
    this.show(iris.group, top - 1, top + 1.2);
    this.live.push({ open: (u) => iris.open(0.16 + 0.84 * smooth(top + 0.05, top + 0.62, u), this.camera.position.distanceTo(iris.group.position)) });
    knot(V(4.6, -3.4, 15), magenta, 1.5);
    knot(V(2.4, -1.75, 8), magenta, 1.4);
    knot(V(0, 0, 0), magenta, 1.3);
    knot(V(-0.4, -0.3, -5), magenta, 1.2);

    /* ---- the day job: the corridor ---- */
    const work = this.index('work');
    const flaky = { from: knots.length, to: 0 };
    const green = color('green');
    for (let z = CORRIDOR.from; z > CORRIDOR.to; z -= 4) {
      // it wanders, then steadies and climbs, to come out on top of the cinema's floor and not under it
      const stray = 1 - smooth(-54, -70, z);
      const climb = 4.35 * clamp((-54 - z) / 22);
      knot(V((next() - 0.5) * (0.7 + 1.3 * stray) + (tall ? 0 : 0.8) * stray, -0.9 + (next() - 0.5) * 1.5 * stray + climb, z), green);
    }
    flaky.to = knots.length;
    this.plan(top + 0.15, work + 1.12, [top + 0.5], () => {
      const corridor = makeCorridor();
      if (this.logos) corridor.add(makeSigns(this.logos.texture, this.logos.sheet, tall));
      return corridor;
    });
    const [runFrom, runTo] = script.run;
    this.live.push({
      tick: (u) => {
        const ran = clamp((u - work - runFrom) / (runTo - runFrom));
        shared.uFlaky.value = smooth(runFrom - 0.07, runFrom + 0.01, u - work);
        shared.uPass.value = CORRIDOR.from + 14 + (CORRIDOR.to - CORRIDOR.from - 34) * smooth(0, 1, ran) - (ran >= 1 ? 40 * smooth(runTo, runTo + 0.1, u - work) : 0);
      },
    });

    /* ---- the diary: down the aisle and through the screen ---- */
    const films = this.index('films');
    const amber = color('amber');
    const red = color('red');
    const aisle = knots.length;
    knot(V(0.2, 3.64, CINEMA.from + 7.5), amber);
    for (let z = CINEMA.from - 2; z > CINEMA.to; z -= 7) knot(V(Math.sin(z * 0.11) * 0.8, floorAt(z) + 0.22, z), amber, 0.9);
    knot(V(-0.1, 1.9, CINEMA.screen + 5.5), amber);
    const intoScreen = knot(V(CINEMA.touch.x, CINEMA.touch.y, CINEMA.screen), magenta, 1.4);
    // out the other side, and round to the right to become the drying line
    knot(V(-0.1, 4.9, CINEMA.screen - 7), magenta.clone().lerp(red, 0.6), 1.2);
    knot(V(1.2, 4.3, CINEMA.screen - 15), red);
    knot(V(4.4, 3.7, LINE.z + 5), red, 0.8);
    this.plan(work + 0.72, films + 1, [films + 0.1], () => {
      const cinema = makeCinema();
      this.live.push({
        tick: (u) => {
          const p = u - films;
          // the screen dims behind the last words of the chapter, then the line burns a hole in it for the camera to follow
          const dim = 1 - 0.88 * smooth(0.8, 0.85, p) * (1 - smooth(0.945, 0.975, p));
          cinema.count(p < 0.42 ? 3 : p < 0.8 ? 2 : 1, dim, 16 * clamp((p - 0.943) / 0.057) ** 2.2);
        },
      });
      return cinema.group;
    });

    /* ---- the darkroom: the drying line ---- */
    const dark = this.index('darkroom');
    const count = script.photos.length;
    // phones keep the full size: the print has the screen's width to itself there
    const [tallest, widest, between] = tall ? [3.5, 3.55, 2.3] : [2.8, 4.3, 1.7];
    const sizes = script.photos.map(({ ratio }) => {
      const height = Math.min(tallest, widest / ratio);
      return { height, width: height * ratio };
    });
    // spaced edge to edge, so the gap is the same whatever shape the neighbours are
    const xs = [LINE.first];
    for (let i = 1; i < count; i++) xs.push(xs[i - 1] + (sizes[i - 1].width + sizes[i].width) / 2 + between);
    const alongX = (i: number) => xs[i];
    const lastPrint = alongX(Math.max(1, count) - 1);
    const lineEnd = lastPrint + 10.6;
    const lineStart = knots.length;
    for (let i = 0; i < count; i++) {
      knot(V(i ? (alongX(i - 1) + alongX(i)) / 2 : alongX(0) - 3.3, LINE.y + 0.2, LINE.z), red, 0.7);
      knot(V(alongX(i), LINE.y, LINE.z), red, 0.7);
    }
    // not before the screen fills the frame, or the lamps would show on either side of it
    // and gone when the forest takes over, if that comes straight after
    const [lit, unlit] = [dark - 0.06, dark + (this.index('road') === dark + 1 ? 1 : 1.15)];
    // lit materials are compiled for a number of lights, and the cinema's are still on when it comes into view
    this.plan(lit, unlit, [dark - 0.03, dark + 0.03], () => {
      const darkroom = makeDarkroom(lineEnd);
      this.live.push({ tick: (u, time) => u > lit && u < unlit && darkroom.sway(time) });
      return darkroom.group;
    });

    /* ---- the soundtrack: the line runs out, drops, and becomes the groove ---- */
    const cyan = color('cyan');
    const music = this.index('music');
    const deck = V(lineEnd + 3.4, -12, LINE.z - 19);
    const onDeck = (x: number, y: number, z: number) => V(deck.x + x, deck.y + y, deck.z + z);
    let groove = 0;
    const drop = knots.length;
    knot(V(lastPrint + 3.6, 3.15, LINE.z), red, 0.7);
    if (music >= 0) {
      const { radius, label } = RECORD;
      // down in front of the camera, to land on the near side and sweep round the rim. The camera then
      // passes over it, so the fall is out of the picture before the words change
      knot(onDeck(-8.2, 12.9, 20.3), color('orchid'), 0.75);
      knot(onDeck(-3, 3.9, 14.9), color('violet'), 0.8);
      knot(onDeck(4, 0.25, 12.6), cyan, 0.8);
      const turns = 3;
      const step = (Math.PI * 2) / 14;
      for (let i = -2; i <= turns * 14; i++) {
        if (i === 0) groove = knots.length;
        const angle = -0.2 - i * step;
        const r = radius - 0.5 - Math.max(0, i / (turns * 14)) * (radius - label - 1);
        knot(onDeck(Math.cos(angle) * r, i === -2 ? 0.2 : 0.06, Math.sin(angle) * r), cyan, 0.75);
      }
      knot(onDeck(4.3, 0.2, -2.9), cyan, 0.75);
      knot(onDeck(4.6, 1.8, -8), cyan);
      this.plan(music - 0.3, music + (this.index('road') === music + 1 ? 1 : 1.1), [music + 0.5], () => {
        const record = makeRecord(script.song, deck);
        this.live.push({
          tick: (u, time) => {
            record.disc.rotation.y = -time * 0.55;
            record.haze(smooth(music - 0.01, music + 0.2, u) * (1 - smooth(music + 0.7, music + 0.95, u)));
          },
        });
        return record.group;
      });
    }

    /* ---- the road ---- */
    const road = this.index('road');
    const east = lineEnd + 10;
    const dayHeads: [number, number][] = [];
    // the forest: beyond the record, and well above the hills, which only appear when it has gone
    const stage = V(lineEnd + 6, -13, LINE.z - 62);
    const inForest = (x: number, y: number, z: number) => V(stage.x + x, stage.y + y, stage.z + z);
    if (road >= 0 && script.road) {
      const land = makeLand(script.road, east);
      this.town = land.place;
      const { drift, driver } = script.road;
      const over = road + drift * THROUGH; // the drop fills the picture: the hills take the forest's place
      this.plan(over, road + 1.6, [road + 0.5], land.ground);
      this.plan(road, over, [road + 0.01], () => {
        const rally = makeRally(stage, driver, this.best);
        this.rally = rally;
        this.live.push({ tick: (u) => u >= road && u <= over && rally.tick((u - road) / drift, 1 - this.haze(u).much) });
        return rally.group;
      });
      const amber = color('amber');
      if (music < 0) {
        // straight on from the darkroom: it drops, and the camera follows it into the mist
        knot(V(lastPrint + 5.8, -2.5, LINE.z - 1), red.clone().lerp(amber, 0.5), 0.9);
      }
      // along the inside of the track, round behind the car, and out through the drop
      this.wayIn = knots.length;
      for (const s of [-26, -16, -7, 1, 8, 14]) {
        const { x, z } = along(s, s < 0 ? 2.3 : 2.9);
        knot(inForest(x, 0.22, z), amber, 0.8);
      }
      knot(inForest(4.9, 0.5, -1.2), amber, 0.8);
      knot(inForest(5.4, 1.1, 2), amber, 0.7);
      const last = dropAt(THROUGH);
      knot(inForest(3.9, 1.8, 2.9), amber, 0.55);
      this.wayOut = knot(inForest(last.x, last.y, last.z), amber, 0.4);
      const start = land.place(script.road.days[0].path[0]);
      knot(inForest(last.x, last.y, last.z).lerp(start, 0.5).setY(-24), color('mint'));
      script.road.days.forEach((day, d) => {
        const c = color(day.accent);
        const start = knots.length;
        const back = d === script.road!.days.length - 1 && d > 0;
        day.path.forEach((p, i) => {
          // the last leg retraces the way out, so it flies a little above it
          const lift = back ? Math.sin((i / Math.max(1, day.path.length - 1)) * Math.PI) * 2.6 : 0;
          const at = land.place(p);
          at.y += lift;
          knot(at, c, 1.25);
        });
        dayHeads.push([start, knots.length - 1]);
      });
    }

    /* ---- fin: up to the iris again, and it closes ---- */
    const fin = this.index('credits');
    const last = V(east - 4, -6, LINE.z - (road >= 0 ? 156 : music >= 0 ? 86 : 26));
    const rise = knots.length;
    knot(V(last.x + 5, last.y - 12, last.z + 24), magenta, 1.2);
    knot(V(last.x + 1.8, last.y - 3, last.z + 9), magenta, 1.4);
    const through = knot(last.clone(), magenta, 1.4);
    knot(V(last.x - 1, last.y + 1, last.z - 16), magenta, 1.4);
    this.plan(fin - 0.4, fin + 2, [fin + 0.5], () => {
      const out = makeIris(last, magenta);
      this.live.push({ open: (u) => out.open(1 - 0.985 * smooth(fin + 0.12, fin + 0.5, u), 9) });
      return out.group;
    });

    this.show(makeThread(knots, flaky), -1, 99);

    /* ================= camera ================= */
    const deep = tall ? 1.25 : 1;

    key(top, V(2.7, 0.9, 13 * deep), V(0, 0, 0), 2.6);
    key(top + 0.45, V(1.5, 0.6, 7), V(0, 0, -3), 3.2);
    key(top + 0.8, V(0.8, 0.5, 0.5), V(0, -0.1, -9), 5.5);
    const depth = CORRIDOR.from - 2 - (CORRIDOR.to + 10);
    for (const p of [0, 0.25, 0.5, 0.78]) {
      const z = CORRIDOR.from + 2 - depth * p;
      key(work + p, V(Math.sin(p * 9) * 0.9, 0.35 + Math.cos(p * 7) * 0.35, z), V(Math.sin(p * 9 + 0.8) * 0.5, -0.25, z - 14), flaky.from + 5 + p * 13);
    }

    key(films - 0.02, V(0, 6.6, -80), V(0, 4.8, -120), aisle + 2);
    key(films + 0.14, V(0.2, 6.1, -86), V(0, 5, -130), aisle + 4);
    const walk = -87;
    key(films + 0.84, V(0, 3.1, -128), V(0, 5.2, CINEMA.screen), intoScreen - 1);
    // through the hole just above the line, and round the bend on the inside of it
    key(films + 0.95, V(0.3, 5.2, CINEMA.screen + 12), V(-0.1, 5.5, CINEMA.screen - 2), intoScreen);
    key(films + 1, V(0.9, 6.4, CINEMA.screen), V(1.6, 4.6, LINE.z + 10), intoScreen + 2.4);
    key(dark + 0.055, V(4.4, 4.1, CINEMA.screen - 11), V(LINE.first - 2.5, 2.9, LINE.z - 1), lineStart + 1);

    // the first print starts the tracking shot; the camera then keeps pace with the line
    const away = tall ? 6.6 : 7.2;
    const printRise = tall ? 0 : 0.3;
    script.photos.forEach((photo, i) => {
      key(dark + photo.at, V(alongX(i) + 0.5, 1.7 + printRise, LINE.z + away), V(alongX(i) - 0.1, 1.35 + printRise, LINE.z), lineStart + i * 2 + 3);
    });

    // past the last print the camera keeps going, and looks down along the line as it falls
    if (music >= 0) {
      key(dark + 0.985, V(lastPrint + 4.5, 3.2, LINE.z + 9.7), V(lastPrint + 7.5, -3.6, LINE.z - 4), drop + 3.2);
      key(music + 0.05, tall ? onDeck(-1.5, 17.5, 32) : onDeck(-3.9, 14.5, 21.2), onDeck(tall ? 1.8 : 2.8, -0.5, 0), groove + 6);
      key(music + 0.32, onDeck(10.5, 5.2, 14), onDeck(-1.5, 0, -1), groove + 23);
      key(music + 0.62, onDeck(9.5, 3.8, 11), onDeck(-3, 0.4, -2), groove + 35);
      key(music + 0.86, onDeck(6, 6.5, 6), onDeck(-2.5, 1, -8), groove + 42);
    }

    if (road >= 0 && script.road && this.town) {
      if (music < 0) key(dark + 0.98, V(lastPrint + 6, 3.2, LINE.z + 7.5), V(lastPrint + 8.5, -4.5, LINE.z - 6), drop + 2.2);
      const { days, from, to } = script.road;
      const middle = this.town([(script.road.box[0][0] + script.road.box[1][0]) / 2, (script.road.box[0][1] + script.road.box[1][1]) / 2]);
      const { drift } = script.road;
      const at = (p: number, pos: [number, number, number], look: [number, number, number], head: number) => key(road + drift * p, inForest(...pos), inForest(...look), this.wayOut + head);
      // low on the outside of the bend as it comes, then round to the driver's door as time slows
      const back = tall ? 1.5 : 1;
      at(0, [7.5, 4.6, 20], [-4.6, 1.8, -14], -8);
      at(0.16, [6.2, 2.5, 13.5 * back], [-4.9, 1.3, -10], -6.5);
      at(0.32, tall ? [2.6, 2.3, 11.5] : [3.9, 1.7, 6.6], [-3.8, 1.35, -4], -4);
      at(0.46, tall ? [-1, 2.1, 5.2] : [0.1, 1.9, 2.7], [-3.4, 1.65, -2.9], -3);
      at(0.6, tall ? [-1, 2.15, 2.6] : [-0.9, 2.15, 1.25], [-2.7, 1.8, -1.7], -2);
      // then the drop: straight at it, until there is nothing else
      const target = dropAt(THROUGH);
      const aim = V(target.x - 3.6, target.y + 0.3, target.z + 3.1); // where the line to the drop starts
      const beside = (d: number) => {
        const way = aim.clone().sub(V(target.x, target.y, target.z)).normalize().multiplyScalar(d);
        return [target.x + way.x, target.y + way.y, target.z + way.z] as [number, number, number];
      };
      at(0.76, beside(tall ? 2.9 : 2.3), beside(-1.2), -1);
      at(0.85, beside(0.95), beside(-2), -0.4);
      at(THROUGH, beside(0.48), beside(-3), 0);
      // a new shot from the same place, in the thick of the mist: what comes next mustn't bend the way in
      key(road + drift * THROUGH + 1e-4, inForest(...beside(0.48)), inForest(...beside(-3)), this.wayOut + 0.3, true);
      key(road + drift, inForest(...beside(-2.2)), V(middle.x + 12, middle.y, middle.z), this.wayOut + 1);
      key(road + drift * 1.35, inForest(target.x + 1, target.y - 1, target.z - 6), V(middle.x + 12, middle.y, middle.z), this.wayOut + 1.5);
      const step = (to - from) / days.length;
      days.forEach((day, d) => {
        const points = day.path.map((p) => this.town!(p));
        const [h0, h1] = dayHeads[d];
        const spanX = Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x));
        const spanZ = Math.max(...points.map((p) => p.z)) - Math.min(...points.map((p) => p.z));
        const reach = clamp(Math.hypot(spanX, spanZ), 7, 60) * (tall ? 1.15 : 1);
        const wide = d === days.length - 1;
        for (const f of [0.08, 0.36, 0.64, 0.92]) {
          // look at where the light has been and is going, not just its tip
          const head = clamp(f * 1.12);
          const at = V(0, 0, 0);
          const around = [head - 0.22, head - 0.1, head, head + 0.08].map((g) => points[Math.round(clamp(g) * (points.length - 1))]);
          around.forEach((p) => at.addScaledVector(p, 1 / around.length));
          if (wide) at.lerp(middle, 0.9).add(V(tall ? 0 : 5, 0, 0));
          const rise = (wide ? 44 : 5.5 + reach * 0.26) * (tall ? 1.2 : 1);
          const pos = at.clone().add(V((f - 0.5) * reach * 0.2 + 2, rise, rise * 1.05 + 2));
          key(road + from + (d + f) * step, pos, at, h0 + (h1 - h0) * head);
        }
      });
    }

    key(fin, V(last.x + 4, last.y - 3.5, last.z + 26), V(last.x, last.y, last.z), rise + 1, road < 0);
    key(fin + 0.3, V(last.x + 2.2, last.y + 0.7, last.z + 14 * deep), last, through + 1);
    key(fin + 0.6, V(last.x + 1.4, last.y + 0.4, last.z + 11.5 * deep), last, through + 1);
    key(fin + 1.6, V(last.x + 0.6, last.y + 0.2, last.z + 10 * deep), last, through + 1);

    this.track = new Track(keys);

    /* ================= pins: posters, prints, tools ================= */
    const pose: Pose = { pos: V(0, 0, 0), look: V(0, 0, 0), head: 0 };
    const up = V(0, 1, 0);
    // how much of the scene a tall screen shows, that far from the camera
    const across = (distance: number) => 2 * distance * Math.tan((fovFor(aspect) * Math.PI) / 360) * aspect;
    const near = tall ? 6 : 7;
    // as wide as leaves a margin, but never so high that it runs into the words
    const posterHeight = tall ? Math.min(0.6 * 1.5, 0.42 / aspect) * across(near) : 2.9;
    this.posters = script.films.map((p, i) => {
      this.track.at(films + p, pose);
      const side = i % 2 ? 1 : -1;
      const forward = pose.look.clone().sub(pose.pos).normalize();
      const right = forward.clone().cross(up).normalize();
      const at = pose.pos.clone().addScaledVector(forward, near).addScaledVector(right, side * (tall ? 0.4 : 1.15));
      at.y += tall ? (0.08 * across(near)) / aspect : 0.1;
      if (at.z > walk - 4) at.z = Math.min(at.z, walk - 4);
      const turn = new Quaternion().setFromAxisAngle(up, side * -0.2);
      return { matrix: new Matrix4().compose(at, turn, V(1, 1, 1)), height: posterHeight };
    });
    this.prints = script.photos.map((_, i) => {
      const { height } = sizes[i];
      const turn = new Quaternion().setFromAxisAngle(up, (next() - 0.5) * 0.12);
      return { matrix: new Matrix4().compose(V(alongX(i), LINE.y - 0.06 - height / 2, LINE.z + 0.02), turn, V(1, 1, 1)), height };
    });
    this.tools = Array.from({ length: script.tools }, (_, i) => {
      // a loose spiral of names the camera flies through at the end of the corridor
      this.track.at(work + 0.79 + (i / script.tools) * 0.13, pose);
      if (tall) {
        // no room for a spiral: the names come down the frame in rows, left and right by turns.
        // The camera climbs as it goes, so these numbers were picked to keep them from crossing on the way out
        const forward = pose.look.clone().sub(pose.pos).normalize();
        const right = forward.clone().cross(up).normalize();
        const wide = across(11);
        const row = 0.26 - (i % 7) * 0.07;
        return pose.pos.clone().addScaledVector(forward, 11).addScaledVector(right, (i % 2 ? 0.1 : -0.36) * wide).addScaledVector(up, (row * wide) / aspect);
      }
      const angle = i * 2.4;
      const r = 1.5 + (i % 3) * 0.55;
      const out = Math.cos(angle) * r;
      // a name runs to the right of its point, so the left ones start further out to clear the line of light
      const x = out < 0 ? out * 0.75 - 2.3 : out * 0.9 + 0.9;
      return V(pose.pos.x + x, 0.6 + Math.sin(angle) * r * 0.9, pose.pos.z - 9 - (i % 4) * 1.2);
    });
    this.tall = tall;
  }

  resize(width: number, height: number, ratio: number) {
    const aspect = width / height;
    this.size.set(width, height);
    this.camera.aspect = aspect;
    this.camera.fov = fovFor(aspect);
    if (aspect < 0.9 !== this.tall) this.rebuild(aspect);
    this.renderer.setPixelRatio(Math.min(ratio, this.cap(width * height)) * this.detail);
    this.renderer.setSize(width, height, false);
    this.compose(width, height);
  }

  /**
   * Device pixels per CSS pixel, at most. A phone's screen is small but has three of them, and at one it
   * looks out of focus, so a handheld gets as many as fit a budget for the whole frame.
   */
  private cap(area: number): number {
    if (this.quality === 2) return 1.75;
    if (!this.handheld) return this.quality === 1 ? 1.25 : 1;
    return this.quality === 1 ? clamp(Math.sqrt(2_000_000 / area), 1.25, 2) : clamp(Math.sqrt(1_000_000 / area), 1, 1.5);
  }

  private rebuild(aspect: number) {
    for (const { object } of this.parts) this.strike(object);
    this.parts = [];
    this.later = [];
    this.live = [];
    this.rally = null;
    this.build(aspect);
    // everything is compiled by now, so the sets can all come back at once. While still filling, `fill()` picks up the new ones
    if (this.filled) for (const { from, to, make } of this.later.splice(0)) this.show(make(), from, to);
  }

  private strike(object: Object3D) {
    this.scene.remove(object);
    object.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
  }

  private compose(width: number, height: number) {
    if (this.quality === 0) {
      this.composer?.dispose();
      this.composer = null;
      return;
    }
    const ratio = this.renderer.getPixelRatio();
    if (!this.composer) {
      // a phone's thin lines need smoothing as much as a big screen's do, and it has few enough pixels to afford it
      const smoothed = this.quality === 2 || (this.handheld && width * height < 500_000);
      const target = new WebGLRenderTarget(width * ratio, height * ratio, { type: HalfFloatType, samples: smoothed ? 4 : 0 });
      this.composer = new EffectComposer(this.renderer, target);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new Vector2(width / 2, height / 2), 0.36, 0.7, 0.6);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
      this.lensPass = new ShaderPass(lens);
      this.composer.addPass(this.lensPass);
    }
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(width, height);
    this.bloom?.setSize((width * ratio) / 2, (height * ratio) / 2);
  }

  /** One step down when the device can't keep up: on a handheld fewer pixels first, and the glow goes last. */
  soften(ratio: number) {
    if (this.quality === 0) return;
    if (this.handheld && this.quality === 1 && this.detail === 1 && this.renderer.getPixelRatio() > 1.6) this.detail = 0.75;
    else {
      this.quality = (this.quality - 1) as Quality;
      this.detail = 1;
    }
    this.resize(this.size.x, this.size.y, ratio);
  }

  /** Back to the best picture, when a lesser one turned out to be no faster. */
  restore(ratio: number) {
    this.quality = this.best;
    this.detail = 1;
    this.resize(this.size.x, this.size.y, ratio);
  }

  point(x: number, y: number) {
    this.pointer.set(x, y);
  }

  frame(u: number, speed: number, time: number) {
    const { scenes } = this.script;
    shared.uTime.value = time % 3600;
    for (const { open, tick } of this.live) {
      open?.(u);
      tick?.(u, time);
    }
    this.stage(u);

    /* light and air drift from one chapter's mood to the next around the join */
    const i = clamp(Math.floor(u), 0, scenes.length - 1);
    const drift = this.script.road?.drift ?? 0;
    const mood = (scene: string, p: number) => MOODS[scene === 'road' && p < drift * THROUGH ? 'rally' : scene] ?? MOODS.top;
    const here = mood(scenes[i], u - i);
    const after = i + 1 < scenes.length ? mood(scenes[i + 1], 0) : here;
    const mix = smooth(0.86, 1, u - i);
    this.air.set(here.air).lerp(scratch.set(after.air), mix);
    this.fog.density = here.fog + (after.fog - here.fog) * mix;
    const haze = this.haze(u);
    this.air.lerp(haze.color, haze.much);
    this.fog.density += (MIST.fog - this.fog.density) * haze.much ** 2;
    this.fog.color.copy(this.air);
    shared.uFog.value.copy(this.air);
    shared.uFogDensity.value = this.fog.density;
    const dust = (this.dust.material as ShaderMaterial).uniforms;
    dust.uTint.value.set(here.dust).lerp(scratch.set(after.dust), mix);
    dust.uScale.value = this.size.y * this.renderer.getPixelRatio() * 0.0042;

    /* the camera, with a slight handheld lean towards the pointer */
    this.track.at(u, this.pose);
    const { camera, pose } = this;
    camera.position.copy(pose.pos);
    camera.lookAt(pose.look);
    const reach = Math.min(0.32, pose.pos.distanceTo(pose.look) * 0.03);
    const steady = 1 - this.haze(u).centred; // no swaying off the drop on the way in
    camera.translateX((this.pointer.x * reach + Math.sin(time * 0.31) * 0.05) * steady);
    camera.translateY((-this.pointer.y * reach * 0.7 + Math.sin(time * 0.43) * 0.04) * steady);
    camera.lookAt(pose.look);
    camera.rotateZ(clamp(speed * -0.05, -0.05, 0.05));
    camera.updateProjectionMatrix();
    // slide the picture sideways (or up, on tall screens) to leave room for the words
    // (in the middle again to go through the drop)
    const shift = this.tall ? [0, (here.lift ?? LIFT) + ((after.lift ?? LIFT) - (here.lift ?? LIFT)) * mix] : [here.shift[0] + (after.shift[0] - here.shift[0]) * mix, here.shift[1] + (after.shift[1] - here.shift[1]) * mix];
    camera.projectionMatrix.elements[8] = -shift[0] * steady;
    camera.projectionMatrix.elements[9] = -shift[1] * steady;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld();
    shared.uCamera.value.copy(camera.position);
    shared.uHead.value = pose.head;
    const road = this.index('road');
    // the drop swallows the line on the way in
    const p = drift ? (u - road) / drift : -1;
    shared.uTail.value = p < 0 ? -1 : p < THROUGH ? this.wayIn + (this.wayOut - this.wayIn) * smooth(0.76, 0.87, p) : this.wayOut + 0.3;

    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (this.rally?.group.visible && this.rally.group.parent) {
      this.rally.size(this.size.y * this.renderer.getPixelRatio() * 0.5 * camera.projectionMatrix.elements[5]);
      this.rally.reflect(this.renderer, this.scene);
    }
    if (this.composer) {
      if (this.lensPass) this.lensPass.uniforms.uSpeed.value = clamp(Math.abs(speed), 0, 1) * (this.tall ? 0.4 : 1); // a flick of the thumb is always fast
      this.composer.render();
    } else this.renderer.render(this.scene, camera);
  }

  /** How much of the mist between two sets there is around the forest, what colour it is, and how far the picture has moved to the middle for the drop. */
  private haze(u: number): { much: number; color: Color; centred: number } {
    const road = this.index('road');
    const drift = this.script.road?.drift ?? 0;
    if (road < 0 || !drift) return { much: 0, color: MIST.into, centred: 0 };
    const p = (u - road) / drift;
    if (p < 0.45) return { much: p < 0 ? smooth(-0.1, -0.008, u - road) : 1 - smooth(0.005, 0.12, p), color: MIST.into, centred: 0 };
    return { much: p < THROUGH ? smooth(THROUGH - 0.05, THROUGH - 0.012, p) : 1 - smooth(THROUGH + 0.03, 1.2, p), color: MIST.out, centred: smooth(0.64, 0.8, p) * (1 - smooth(1, 1.7, p)) };
  }

  /**
   * The CSS matrix3d that lays a flat element over `pin` in perspective, and how far away it is.
   * `cssHeight` is the element's own height in pixels; its transform-origin must be its top left.
   */
  lay(pin: Pin, cssHeight: number): { transform: string; distance: number } {
    const m = this.view;
    centre.setFromMatrixPosition(pin.matrix);
    const distance = -centre.applyMatrix4(this.camera.matrixWorldInverse).z;
    if (distance < 0.8) return { transform: '', distance };
    const k = pin.height / cssHeight;
    const { x: w, y: h } = this.size;
    work.multiplyMatrices(m, pin.matrix).scale(sizeOf.set(k, -k, 1));
    screenOf.set(w / 2, 0, 0, w / 2, 0, -h / 2, 0, h / 2, 0, 0, 1, 0, 0, 0, 0, 1);
    const e = screenOf.multiply(work).elements;
    // flatten depth: the page only needs x, y and w
    e[2] = e[6] = e[14] = 0;
    e[8] = e[9] = e[11] = 0;
    e[10] = 1;
    return { transform: `matrix3d(${e.map((v) => +v.toFixed(6)).join(',')}) translate(-50%, -50%)`, distance };
  }

  /** Where a point lands on the page, in CSS pixels. */
  spot(at: Vector3): { x: number; y: number; distance: number } {
    centre.copy(at).applyMatrix4(this.camera.matrixWorldInverse);
    const distance = -centre.z;
    centre.applyMatrix4(this.camera.projectionMatrix);
    return { x: ((centre.x + 1) / 2) * this.size.x, y: ((1 - centre.y) / 2) * this.size.y, distance };
  }

  /** Shows only the sets that are in play at this moment. */
  private stage(u: number) {
    for (const part of this.parts) part.object.visible = u >= part.from && u <= part.to;
  }

  /**
   * Compiles what is in the picture at this moment, off the main thread where the browser can.
   * `extra` is a set that isn't in the film yet.
   */
  private compile(u: number, extra?: Object3D): Promise<unknown> {
    const { renderer, scene, camera } = this;
    // three compiles hidden objects too, so the sets that aren't in play leave the scene for a moment
    const away = this.parts.filter((part) => u < part.from || u > part.to).map((part) => part.object);
    this.stage(u);
    if (away.length) scene.remove(...away);
    if (extra) scene.add(extra);
    // materials also differ between drawing to the screen and drawing to the composer
    renderer.setRenderTarget(this.composer?.readBuffer ?? null);
    const compiled = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    if (extra) scene.remove(extra);
    if (away.length) scene.add(...away);
    return compiled;
  }

  /** Sends a set's textures to the graphics card, one at a time: left until they are first seen, they would all go at once. */
  private async upload(object: Object3D) {
    const found = new Set<Texture>();
    object.traverse((o) => {
      const material = (o as Mesh).material as (Material & { uniforms?: Record<string, { value: unknown }> }) | undefined;
      if (!material) return;
      for (const value of [...Object.values(material), ...Object.values(material.uniforms ?? {}).map((uniform) => uniform.value)]) {
        if (value instanceof CanvasTexture) found.add(value);
      }
    });
    for (const texture of found) {
      this.renderer.initTexture(texture);
      await breath();
    }
  }

  /** Compiles the finishing passes, and the room the metal reflects. Left alone, each would hold up the page when first drawn. */
  private async prepare(room: Scene) {
    const { renderer, camera, bloom, lensPass } = this;
    const plane = new PlaneGeometry().deleteAttribute('normal'); // like the passes' own: with normals it would be another program
    const sheets = (materials: Material[]) => new Scene().add(...materials.map((material) => new Mesh(plane, material)));
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
    renderer.setRenderTarget(target);
    const compiled = [renderer.compileAsync(room, camera)];
    if (bloom) compiled.push(renderer.compileAsync(sheets([bloom.materialHighPassFilter, ...bloom.separableBlurMaterials, bloom.compositeMaterial, bloom.blendMaterial]), camera));
    renderer.setRenderTarget(null);
    if (lensPass) compiled.push(renderer.compileAsync(sheets([lensPass.material]), camera)); // the last pass draws to the screen
    await Promise.all(compiled);
    plane.dispose();
    target.dispose();
  }

  /** Gets the opening ready to draw, in steps short enough for the page to stay responsive. Call `resize()` first. */
  async warm() {
    const room = new RoomEnvironment();
    await this.prepare(room);
    await breath();
    const pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(room, 0.04).texture;
    pmrem.dispose();
    room.dispose();
    await breath();
    await this.compile(0);
  }

  /**
   * Makes the rest of the film while the opening plays, one set at a time, with a breath between them.
   * A set joins the film once it is compiled, so the first pass through a chapter doesn't stutter.
   */
  async fill(logos: Sheet | null, stopped: () => boolean) {
    if (logos) {
      const texture = new CanvasTexture(logos.canvas);
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 4;
      this.logos = { sheet: logos, texture };
      this.renderer.initTexture(texture);
    }
    while (this.later.length) {
      await breath();
      if (stopped()) return;
      const queue = this.later;
      const next = queue.shift();
      if (!next) break;
      const object = next.make();
      for (const u of next.moments) await this.compile(u, object);
      await this.upload(object);
      if (stopped()) return;
      // turned on its side in the meantime: this one was framed for the old shape
      if (queue !== this.later) this.strike(object);
      else this.show(object, next.from, next.to);
    }
    this.filled = true;
  }
}

/** Lets the browser draw and answer the visitor before the next piece of work. */
const breath = () =>
  new Promise<void>((resolve) => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => resolve(), { timeout: 200 });
    else window.setTimeout(resolve, 30);
  });

const scratch = new Color();
const centre = new Vector3();
const sizeOf = new Vector3();
const work = new Matrix4();
const screenOf = new Matrix4();

/** The glass: streaks outward when the camera moves fast, plus a vignette and a touch of fringing. */
const lens = {
  name: 'Lens',
  uniforms: { tDiffuse: { value: null }, uSpeed: { value: 0 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSpeed;
    varying vec2 vUv;
    void main() {
      vec2 out_ = vUv - 0.5;
      float edge = dot(out_, out_);
      vec3 sum = vec3(0.0);
      float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      float reach = uSpeed * 0.16 * smoothstep(0.0, 0.3, edge);
      for (int i = 0; i < 8; i++) {
        float s = (float(i) + jitter) / 8.0;
        sum += texture2D(tDiffuse, vUv - out_ * reach * s).rgb;
      }
      vec3 color = sum / 8.0;
      float fringe = edge * 0.006;
      color.r = mix(color.r, texture2D(tDiffuse, vUv - out_ * fringe).r, 0.6);
      color.b = mix(color.b, texture2D(tDiffuse, vUv + out_ * fringe).b, 0.6);
      color *= 1.0 - smoothstep(0.12, 0.62, edge) * 0.55;
      gl_FragColor = vec4(color, 1.0);
    }`,
};
