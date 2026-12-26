/**
 * The film at /tours/: the land, a line of light for every trip, and a camera that goes from one to the next.
 * main.ts calls `frame()` with the scroll position: 0 is the opening, each trip is a chapter, then the end.
 */
import {
  ACESFilmicToneMapping,
  Color,
  FogExp2,
  HalfFloatType,
  Matrix4,
  PerspectiveCamera,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  type Sprite,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { AtlasTour, Spot } from '../../lib/atlas';
import { DRAWN, type LandInfo } from '../../lib/land';
import { color } from '../take/colors';
import { shared } from '../take/glsl';
import { glow } from '../take/sets';
import { makeThread, type Knot } from '../take/thread';
import { Track, type Key, type Pose } from '../take/track';
import { makeLand, type Land } from './land';

export type Quality = 0 | 1 | 2;

interface Line {
  tour: AtlasTour;
  points: Vector3[];
  own: { uHead: { value: number }; uLit: { value: number }; uFat: { value: number } };
  /** Lights on the ground where the line starts and where each stretch of it ends. */
  lamps: { sprite: Sprite; at: number }[];
}

const AIR = '#050b0d';
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
const rad = Math.PI / 180;

export class Atlas {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(38, 1, 0.5, 600);
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private land: Land;
  private lines: Line[];
  private track!: Track;
  private pose: Pose = { pos: V(0, 0, 0), look: V(0, 0, 0), head: 0 };
  /** Where the camera was when it was sent somewhere far off, and how long ago. */
  private flight: { pos: Vector3; look: Vector3; age: number } | null = null;
  /** The quality to come back to: see `restore()`. */
  private best: Quality;
  private size = new Vector2(1, 1);
  private pointer = new Vector2();
  private view = new Matrix4();
  private framed = 0;
  /** Seconds since the first frame: the lines draw themselves in. */
  private age = 0;
  /** Framed for a tall screen: the words are under the picture, not beside it. */
  tall = false;

  constructor(
    canvas: HTMLCanvasElement,
    info: LandInfo,
    picture: Parameters<typeof makeLand>[1],
    tours: AtlasTour[],
    private quality: Quality,
    private handheld: boolean,
  ) {
    this.best = quality;
    this.renderer = new WebGLRenderer({ canvas, antialias: quality < 2, powerPreference: 'high-performance', stencil: false });
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene.background = new Color(AIR);
    this.scene.fog = new FogExp2(AIR, 0);
    shared.uFog.value.set(AIR);

    this.land = makeLand(info, picture, quality === 2 ? 480 : 300);
    this.scene.add(this.land.mesh);
    this.lines = tours.map((tour) => this.string(tour));
  }

  /** Lays a trip's line over the hills. */
  private string(tour: AtlasTour): Line {
    const knots: Knot[] = [];
    for (const { accent, from, to, arc } of tour.stretches) {
      const c = color(accent);
      const start = this.land.place(tour.line[from], 0.14);
      const end = this.land.place(tour.line[to], 0.14);
      for (let i = from; i <= to; i++) {
        const at = this.land.place(tour.line[i], 0.14);
        if (arc) {
          const t = (i - from) / Math.max(1, to - from);
          at.y = start.y + (end.y - start.y) * t + Math.sin(t * Math.PI) * start.distanceTo(end) * 0.17;
        }
        knots.push({ at, color: c, width: 1 });
      }
    }
    const own = { uHead: { value: 0 }, uLit: { value: 1 }, uFat: { value: 1 } };
    this.scene.add(makeThread(knots, undefined, own));

    const lamp = (at: number, accent: string) => {
      const sprite = glow(color(accent), 1, 1.2);
      sprite.material.sizeAttenuation = false;
      sprite.material.depthTest = false;
      sprite.position.copy(knots[at].at);
      this.scene.add(sprite);
      return { sprite, at };
    };
    const lamps = [lamp(0, tour.stretches[0].accent), ...tour.stretches.map(({ to, accent }) => lamp(to, accent))];
    return { tour, points: knots.map((k) => k.at), own, lamps };
  }

  /**
   * Where the camera stands to get all of `points` in the part of the frame that has no words on it.
   * `tilt` is how far it looks down, in degrees, and `turn` how far round from the south it stands.
   */
  private frameOn(points: Vector3[], tilt: number, turn: number, nearest: number): { pos: Vector3; look: Vector3; away: number } {
    const lo = points[0].clone();
    const hi = points[0].clone();
    for (const p of points) {
      lo.min(p);
      hi.max(p);
    }
    const look = lo.clone().add(hi).multiplyScalar(0.5);
    const half = Math.tan((this.camera.fov * rad) / 2);
    const [across, down] = this.tall ? [0.78, 0.42] : [0.46, 0.66];
    const away = Math.max(nearest, (hi.x - lo.x) / 2 / (half * this.camera.aspect * across), (((hi.z - lo.z) / 2) * Math.sin(tilt * rad) + 1.5) / (half * down));
    const flat = Math.cos(tilt * rad) * away;
    return { look, away, pos: look.clone().add(V(Math.sin(turn * rad) * flat, Math.sin(tilt * rad) * away, Math.cos(turn * rad) * flat)) };
  }

  /** The camera's path for the shape of this window. */
  private direct() {
    const keys: Key[] = [];
    const key = (u: number, { pos, look }: { pos: Vector3; look: Vector3 }) => keys.push({ u, pos, look, head: 0 });
    const everything = this.lines.flatMap((line) => line.points);
    const over = (turn: number) => this.frameOn(everything, 58, turn, 30);
    key(0, over(-10));
    key(0.55, over(-3));

    let before = over(0);
    this.lines.forEach(({ points, tour }, i) => {
      const u = i + 1;
      const side = i % 2 ? -1 : 1;
      const whole = this.frameOn(points, 52, side * 8, 26);
      // up and over on the way from the last one
      const look = before.look.clone().lerp(whole.look, 0.5);
      const away = Math.max(before.away, whole.away) + before.look.distanceTo(whole.look) * 0.35;
      if (i > 0) key(u - 0.02, { look, pos: look.clone().add(V(0, away * 0.86, away * 0.5)) });
      key(u + 0.1, whole);

      const [from, to] = DRAWN;
      const step = (to - from) / tour.stretches.length;
      if (tour.stretches.length > 1) {
        // closer for each day, but never so close that the trip is lost sight of
        tour.stretches.forEach((stretch, d) => {
          const day = this.frameOn(points.slice(stretch.from, stretch.to + 1), 46, side * (10 - (d / tour.stretches.length) * 22), Math.max(24, whole.away * 0.42));
          key(u + from + (d + 0.6) * step, day);
        });
        key(u + 0.93, whole);
      } else {
        // down to the hills or the coast it is about
        const there = this.land.place(tour.focus);
        key(u + from + step * 0.45, this.frameOn(points, 48, side * 2, 26));
        key(u + to, this.frameOn([there], 34, side * -14, 26));
        key(u + 0.93, this.frameOn([there], 32, side * -20, 24));
      }
      before = whole;
    });

    const fin = this.lines.length + 1;
    key(fin + 0.25, over(4));
    key(fin + 1, over(10));
    this.track = new Track(keys);
  }

  resize(width: number, height: number, ratio: number) {
    this.size.set(width, height);
    const aspect = width / height;
    this.tall = aspect < 0.9;
    this.camera.aspect = aspect;
    this.camera.fov = this.tall ? 46 : 38;
    if (this.framed !== aspect) this.direct();
    this.framed = aspect;
    this.renderer.setPixelRatio(Math.min(ratio, this.cap(width * height)));
    this.renderer.setSize(width, height, false);
    this.compose(width, height);
  }

  /** Device pixels per CSS pixel, at most. A handheld gets as many as fit a budget for the whole frame. */
  private cap(area: number): number {
    if (this.quality === 2) return 1.75;
    if (!this.handheld) return this.quality === 1 ? 1.25 : 1;
    return this.quality === 1 ? clamp(Math.sqrt(1_600_000 / area), 1.25, 2) : clamp(Math.sqrt(800_000 / area), 1, 1.5);
  }

  private compose(width: number, height: number) {
    if (this.quality === 0) {
      this.composer?.dispose();
      this.composer = null;
      return;
    }
    const ratio = this.renderer.getPixelRatio();
    if (!this.composer) {
      const smoothed = this.quality === 2 || (this.handheld && width * height < 500_000);
      this.composer = new EffectComposer(this.renderer, new WebGLRenderTarget(width * ratio, height * ratio, { type: HalfFloatType, samples: smoothed ? 4 : 0 }));
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new Vector2(width / 2, height / 2), 0.34, 0.7, 0.6);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(width, height);
    this.bloom?.setSize((width * ratio) / 2, (height * ratio) / 2);
  }

  soften(ratio: number) {
    if (this.quality === 0) return;
    this.quality = (this.quality - 1) as Quality;
    this.resize(this.size.x, this.size.y, ratio);
  }

  restore(ratio: number) {
    this.quality = this.best;
    this.resize(this.size.x, this.size.y, ratio);
  }

  point(x: number, y: number) {
    this.pointer.set(x, y);
  }

  /** The next frame is somewhere else entirely: fly there from here instead of scrolling past everything between. */
  fly() {
    this.flight = { pos: this.pose.pos.clone(), look: this.pose.look.clone(), age: 0 };
  }

  /** Compiles the scene off the main thread where the browser can. Call `resize()` first. */
  async warm() {
    this.renderer.setRenderTarget(this.composer?.readBuffer ?? null);
    const compiled = this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    await compiled;
  }

  frame(u: number, dt: number, time: number) {
    const { camera, pose } = this;
    shared.uTime.value = time % 3600;
    this.age += dt;

    this.track.at(u, pose);
    if (this.flight) {
      const flight = this.flight;
      flight.age += dt / 1.7;
      const t = smooth(0, 1, flight.age);
      const hop = Math.sin(Math.PI * t) * flight.look.distanceTo(pose.look) * 0.3;
      pose.pos.lerpVectors(flight.pos, pose.pos, t).add(scratch.set(0, hop, hop * 0.5));
      pose.look.lerpVectors(flight.look, pose.look, t);
      if (flight.age >= 1) this.flight = null;
    }
    const away = pose.pos.distanceTo(pose.look);
    camera.position.copy(pose.pos);
    camera.lookAt(pose.look);
    camera.translateX((this.pointer.x + Math.sin(time * 0.21) * 0.4) * away * 0.025);
    camera.translateY((-this.pointer.y + Math.sin(time * 0.29) * 0.4) * away * 0.018);
    camera.lookAt(pose.look);
    camera.updateProjectionMatrix();
    // slide the picture sideways (or up, on tall screens) to leave room for the words
    camera.projectionMatrix.elements[8] = this.tall ? 0 : -0.3;
    camera.projectionMatrix.elements[9] = this.tall ? -0.34 : -0.04;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld();
    shared.uCamera.value.copy(camera.position);
    // the haze starts behind whatever the camera is looking at, near or far
    shared.uFogDensity.value = 0.42 / away;
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    this.light(u, dt, away);
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, camera);
  }

  /** How much of each line is drawn, how bright it is, and the light its tip throws on the hills. */
  private light(u: number, dt: number, away: number) {
    const { tip } = this.land;
    const chapter = Math.floor(u + 0.12) - 1; // the one coming up counts as soon as it is close
    const visiting = chapter >= 0 && chapter < this.lines.length;
    const ease = 1 - Math.exp(-dt * 5);
    let reach = 0;
    this.lines.forEach((line, i) => {
      const { own, points, lamps, tour } = line;
      const last = points.length - 1;
      const [from, to] = DRAWN;
      let head = last * smooth(0.2 + i * 0.35, 2.6 + i * 0.35, this.age);
      if (i === chapter) {
        // each day gets the same share of the scroll, however far it goes
        const done = clamp((u - (i + 1) - from) / (to - from)) * tour.stretches.length;
        const d = Math.min(tour.stretches.length - 1, Math.floor(done));
        const stretch = tour.stretches[d];
        const target = stretch.from + (stretch.to - stretch.from) * smooth(0, 0.92, done - d);
        head = own.uHead.value + (target - own.uHead.value) * ease;
        tip.at.lerp(scratch.copy(points[Math.round(clamp(head, 0, last))]), ease * 1.6 > 1 ? 1 : ease * 1.6);
        tip.color.lerp(tint.copy(color(stretch.accent)), ease);
        reach = away * 0.16;
      } else if (this.age > 3.5 + i * 0.35) head = own.uHead.value + (last + 1.5 - own.uHead.value) * ease;
      own.uHead.value = head;
      own.uLit.value += ((visiting && i !== chapter ? 0.14 : 1) - own.uLit.value) * ease;
      own.uFat.value = away * 0.05;
      const size = 0.042 * (0.35 + 0.65 * own.uLit.value);
      for (const { sprite, at } of lamps) {
        sprite.scale.setScalar(size);
        sprite.material.opacity = own.uLit.value * smooth(at - 1.5, at, head + 0.01);
      }
    });
    tip.reach.value += (reach - tip.reach.value) * ease;
  }

  /** Where a place lands on the page, in CSS pixels. */
  spot(at: Spot): { x: number; y: number } {
    scratch.copy(this.land.place(at)).applyMatrix4(this.view);
    return { x: ((scratch.x + 1) / 2) * this.size.x, y: ((1 - scratch.y) / 2) * this.size.y };
  }
}

const scratch = new Vector3();
const tint = new Color();
