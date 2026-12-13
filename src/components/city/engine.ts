/**
 * The 3D city: a 12×12 island seen from above at an angle. Day and night follow the real sun over the
 * Netherlands (sunrise, dusk, moon and stars), random weather (rain, storms with lightning, snow), cars with headlights, chimney smoke, neon, bloom
 * and a colour grade. Tiles are built by buildings.ts and merged per material to keep it fast.
 */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GRID, type CityState, type Tile } from "@/lib/cityCatalog";
import { building, emptyLand, road, TOP, tree, type Live, type TileCtx } from "./buildings";
import { createSky, createSmoke, createSplashes, createUniforms, createWater, GradeShader, WeatherShader, type Uniforms } from "./fx";
import { bake, box, decal, Kit, type NightGlow } from "./kit";
import { sandTexture, settings as textureSettings, soilTexture, stripesTexture } from "./textures";
import { cityNow, darkness, sunPosition, type Weather } from "./weather";

const HALF = GRID / 2;

/** Part of the canvas (fractions, 0–1 from the top left) the city should be fitted into, e.g. next to a panel. */
export type Frame = { x0: number; x1: number; y0: number; y1: number };

type Options = {
  interactive: boolean;
  autoRotate: boolean;
  /** Lock screen: closer in, drifting slowly over the streets. */
  cinematic?: boolean;
  frame?: Frame;
  onSelect?: (x: number, y: number) => void;
};

/** Camera angle above the horizon to start with: steep, like a GTA2-style city. Drag up/down to change it. */
const ELEVATION = THREE.MathUtils.degToRad(57);
const MIN_ELEVATION = THREE.MathUtils.degToRad(18);
const MAX_ELEVATION = THREE.MathUtils.degToRad(88);
const SHORE = 0.9;

type TileRecord = {
  key: string;
  group: THREE.Group;
  born: number;
  live: Live[];
  chimneys: THREE.Vector3[];
  owned: THREE.Material[];
  ownedTex: THREE.Texture[];
  facades: NightGlow[];
};

type Dir = [number, number];

/**
 * Something that follows the roads tile by tile. Inside a tile it drives a smooth curve from the edge it came
 * in on to the edge it leaves by, so there is no jump at corners and it stays in its lane.
 */
type Walker = {
  group: THREE.Group;
  tile: [number, number];
  din: Dir;
  dout: Dir;
  t: number;
  speed: number;
  /** Sideways from the middle of the road, to the right of travel: 0.17 for cars, ±0.42 for people. */
  lane: number;
};

type Boat = { group: THREE.Group; radius: number; speed: number; angle: number };

function hash(x: number, y: number, salt = 0) {
  const s = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

const col = (hex: string) => new THREE.Color(hex);
const SKY = {
  dayTop: col("#5f86ad"),
  dayBottom: col("#d3dde4"),
  duskTop: col("#33457e"),
  duskBottom: col("#d49a80"),
  nightTop: col("#03081a"),
  nightBottom: col("#10213f"),
  neonTop: col("#07031a"),
  neonBottom: col("#1f1233"),
  rainDayTop: col("#5f6c7a"),
  rainDayBottom: col("#a3adb8"),
  rainNightTop: col("#05070c"),
  rainNightBottom: col("#161b26"),
};

export class CityEngine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.OrthographicCamera;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;
  private weatherPass: ShaderPass;
  private u: Uniforms = createUniforms();
  private kit: Kit;
  private sun = new THREE.DirectionalLight(0xffffff, 2.5);
  private hemi = new THREE.HemisphereLight(0xcfe6ff, 0x5a6b4a, 1);
  private tiles = new Map<string, TileRecord>();
  private cars: Walker[] = [];
  private people: Walker[] = [];
  private boats: Boat[] = [];
  private target = new THREE.Vector3();
  private carGroup = new THREE.Group();
  private carGeos: THREE.BufferGeometry[] = [];
  private smoke: THREE.Points | null = null;
  private smokeKey = "";
  private selection: THREE.Group;
  private roads = new Set<string>();
  private era = 1;
  private weather: Weather = { rain: 0, snow: 0, clouds: 0.3, storm: false };
  private flash = 0;
  private nextFlash = 5;
  private azimuth = Math.PI / 4;
  private elevation = ELEVATION;
  private zoom = 1;
  private raf = 0;
  private clock = new THREE.Timer();
  private lastFrame = 0;
  private shadowTimer = 0;
  private resizeObserver: ResizeObserver;
  private dragging: { x: number; y: number; azimuth: number; elevation: number; moved: boolean } | null = null;
  private disposed = false;

  constructor(
    private host: HTMLElement,
    private options: Options,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Shadows are redrawn only when something changes (see the loop); the first frame must create the map.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    textureSettings.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.touchAction = "none";
    this.kit = new Kit(this.u);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 200);
    this.scene.add(this.hemi, this.sun, this.sun.target, this.carGroup);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    const sc = this.sun.shadow.camera;
    sc.left = -10;
    sc.right = 10;
    sc.top = 10;
    sc.bottom = -10;
    sc.near = 1;
    sc.far = 90;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;

    // Sky, water and weather.
    const water = createWater(this.u, HALF + SHORE);
    water.position.y = -0.08;
    // Rain and snow themselves are drawn over the whole screen (the weather pass below); splashes stay on the ground.
    this.scene.add(createSky(this.u), water, createSplashes(this.u, HALF));

    // The island under the grid: layers of soil on the sides.
    const soil = new THREE.MeshStandardMaterial({ map: soilTexture(), roughness: 1 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a221c, roughness: 1 });
    const island = new THREE.Mesh(new THREE.BoxGeometry(GRID + 0.02, 1.1, GRID + 0.02), [soil, soil, dark, dark, soil, soil]);
    island.position.y = -0.55;
    island.receiveShadow = true;
    this.scene.add(island);
    this.buildShore();

    // Selection marker: a glowing outline with a soft fill.
    this.selection = new THREE.Group();
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 0.04, 1)),
      new THREE.LineBasicMaterial({ color: new THREE.Color("#9fdcf0").multiplyScalar(1.6) }),
    );
    edges.position.y = TOP + 0.03;
    this.selection.add(edges, decal(1, 1, new THREE.MeshBasicMaterial({ color: "#9fdcf0", transparent: true, opacity: 0.15, depthWrite: false }), 0, TOP + 0.012, 0));
    this.selection.visible = false;
    this.scene.add(this.selection);

    // Post: multisampled HDR render, bloom, tone mapping, grade.
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.4, 0.8);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.weatherPass = new ShaderPass(WeatherShader);
    this.composer.addPass(this.weatherPass);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
    this.updateLighting(0);

    if (options.interactive) this.attachControls();
    this.loop();
  }

  // ─── Camera and controls ──────────────────────────────────────────────────────────────────────────────────────

  private resize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    const aspect = w / h;
    const { x0, x1, y0, y1 } = this.options.frame ?? { x0: 0, x1: 1, y0: 0, y1: 1 };
    // Half the view height so the island fits the frame.
    const zoom = this.zoom * (this.options.cinematic ? 1.2 : 1);
    const half = Math.max((GRID * 0.8) / (y1 - y0), (GRID * 0.92) / ((x1 - x0) * aspect)) / zoom;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    this.camera.left = -cx * 2 * half * aspect;
    this.camera.right = (1 - cx) * 2 * half * aspect;
    this.camera.top = cy * 2 * half;
    this.camera.bottom = -(1 - cy) * 2 * half;
    this.camera.updateProjectionMatrix();
    const pr = this.renderer.getPixelRatio();
    this.u.uRes.value.set(w * pr, h * pr);
    this.u.uScale.value = (h * pr) / (2 * half);
    (this.grade.uniforms.uRes.value as THREE.Vector2).set(w * pr, h * pr);
    (this.weatherPass.uniforms.uRes.value as THREE.Vector2).set(w * pr, h * pr);
  }

  setFrame(frame: Frame) {
    this.options.frame = frame;
    this.resize();
  }

  private placeCamera(elapsed = 0) {
    const d = 50;
    // The lock screen circles the island evenly around its centre (see the loop); the target stays in the middle.
    void elapsed;
    const h = Math.cos(this.elevation) * d;
    this.camera.position.set(this.target.x + Math.cos(this.azimuth) * h, Math.sin(this.elevation) * d, this.target.z + Math.sin(this.azimuth) * h);
    this.camera.lookAt(this.target);
  }

  private attachControls() {
    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", (e) => {
      this.dragging = { x: e.clientX, y: e.clientY, azimuth: this.azimuth, elevation: this.elevation, moved: false };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.dragging.x;
      const dy = e.clientY - this.dragging.y;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) this.dragging.moved = true;
      // Left/right turns around the island, up/down tilts between a low view and straight down.
      this.azimuth = this.dragging.azimuth + dx * 0.008;
      this.elevation = THREE.MathUtils.clamp(this.dragging.elevation + dy * 0.006, MIN_ELEVATION, MAX_ELEVATION);
    });
    el.addEventListener("pointerup", (e) => {
      const wasClick = this.dragging && !this.dragging.moved;
      this.dragging = null;
      if (wasClick) this.pick(e);
    });
    el.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.zoom = Math.min(3, Math.max(0.7, this.zoom * (e.deltaY > 0 ? 0.9 : 1.1)));
        this.resize();
      },
      { passive: false },
    );
  }

  private pick(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hits = ray.intersectObjects([...this.tiles.values()].map((t) => t.group), true);
    for (const hit of hits) {
      let o: THREE.Object3D | null = hit.object;
      while (o && !o.userData.cell) o = o.parent;
      if (o?.userData.cell) {
        const [x, y] = o.userData.cell as [number, number];
        this.options.onSelect?.(x, y);
        return;
      }
    }
  }

  select(cell: [number, number] | null) {
    if (!cell) {
      this.selection.visible = false;
      return;
    }
    this.selection.position.set(-HALF + cell[0] + 0.5, 0, -HALF + cell[1] + 0.5);
    this.selection.visible = true;
  }

  // ─── City ─────────────────────────────────────────────────────────────────────────────────────────────────────

  setCity(state: CityState) {
    const eraChanged = state.era !== this.era;
    this.era = state.era;
    this.u.uEra.value = state.era;
    const roads = new Set<string>();
    state.grid.forEach((row, y) => row.forEach((t, x) => t?.k === "road" && roads.add(`${x},${y}`)));
    const roadsChanged = roads.size !== this.roads.size || [...roads].some((r) => !this.roads.has(r));
    this.roads = roads;
    const first = this.tiles.size === 0;

    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const tile = state.grid[y][x];
        const key = `${tile ? `${tile.k}:${tile.l}` : "empty"}|${this.era}|${tile?.k === "road" ? this.roadMask(x, y).join("") : ""}`;
        const id = `${x},${y}`;
        const existing = this.tiles.get(id);
        if (existing?.key === key) continue;
        if (existing) this.removeTile(existing);
        const record = this.buildTile(tile, x, y, key);
        // New or upgraded buildings grow into place.
        record.born = !first && tile && tile.k !== "road" ? performance.now() : 0;
        this.tiles.set(id, record);
      }
    }
    this.updateSmoke();
    if (eraChanged || roadsChanged || first) this.spawnCars();
    this.renderer.shadowMap.needsUpdate = true;
    this.updateLighting(0);
  }

  private roadMask(x: number, y: number): [boolean, boolean, boolean, boolean] {
    const r = (dx: number, dy: number) => this.roads.has(`${x + dx},${y + dy}`);
    return [r(0, -1), r(1, 0), r(0, 1), r(-1, 0)];
  }

  private buildTile(tile: Tile, x: number, y: number, key: string): TileRecord {
    const group = new THREE.Group();
    const ctx: TileCtx = {
      kit: this.kit,
      u: this.u,
      g: group,
      era: this.era,
      x,
      y,
      r: (salt) => hash(x, y, salt),
      live: [],
      chimneys: [],
      owned: [],
      ownedTex: [],
      facades: [],
    };
    if (!tile) emptyLand(ctx);
    else if (tile.k === "road") road(ctx, this.roadMask(x, y));
    else building(ctx, tile.k, Math.min(tile.l, 5));
    bake(group);
    group.userData.cell = [x, y];
    const px = -HALF + x + 0.5;
    const pz = -HALF + y + 0.5;
    group.position.set(px, 0, pz);
    for (const l of ctx.live) l.obj.userData.baseY = l.obj.position.y;
    this.scene.add(group);
    return {
      key,
      group,
      born: 0,
      live: ctx.live,
      chimneys: ctx.chimneys.map((c) => c.clone().add(new THREE.Vector3(px, 0, pz))),
      owned: ctx.owned,
      ownedTex: ctx.ownedTex,
      facades: ctx.facades,
    };
  }

  private removeTile(t: TileRecord) {
    this.scene.remove(t.group);
    t.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.LineSegments) o.geometry.dispose();
    });
    for (const m of t.owned) m.dispose();
    for (const tex of t.ownedTex) tex.dispose();
  }

  private updateSmoke() {
    const chimneys = [...this.tiles.values()].flatMap((t) => t.chimneys);
    const key = chimneys.map((c) => `${c.x.toFixed(2)},${c.z.toFixed(2)}`).join("|");
    if (key === this.smokeKey) return;
    this.smokeKey = key;
    if (this.smoke) {
      this.scene.remove(this.smoke);
      this.smoke.geometry.dispose();
      (this.smoke.material as THREE.Material).dispose();
      this.smoke = null;
    }
    if (chimneys.length) {
      this.smoke = createSmoke(this.u, chimneys);
      this.scene.add(this.smoke);
    }
  }

  // ─── Weather ──────────────────────────────────────────────────────────────────────────────────────────────────

  setWeather(w: Weather) {
    this.weather = w;
  }

  // ─── Cars ─────────────────────────────────────────────────────────────────────────────────────────────────────

  private roadNeighbours(x: number, y: number): [number, number][] {
    return (
      [
        [x, y - 1],
        [x + 1, y],
        [x, y + 1],
        [x - 1, y],
      ] as [number, number][]
    ).filter(([a, b]) => this.roads.has(`${a},${b}`));
  }

  private makeCar(i: number) {
    const k = this.kit;
    const neon = this.era >= 5;
    const r = (s: number) => hash(i, 7, s);
    const type = this.era >= 3 && r(1) < 0.12 ? "bus" : this.era >= 3 && r(1) < 0.3 ? "taxi" : r(1) < 0.45 ? "van" : "car";
    const palette = neon ? ["#3a3f4a", "#d8d6d0", "#6b5b8a", "#4c7b8a", "#1d1f26"] : ["#a2534a", "#45607e", "#d9d2c3", "#3a3f47", "#7d8c6e", "#b08d5a", "#8a8f99"];
    const color = type === "taxi" ? "#d9b04a" : type === "bus" ? (neon ? "#4c7b8a" : "#a2534a") : palette[Math.floor(r(2) * palette.length)];
    const g = new THREE.Group();
    const paint = k.std(color, { metal: 0.6, rough: 0.25, env: 1.4 });
    const glass = k.std("#141b26", { metal: 0.7, rough: 0.08, env: 1.6 });
    const tyre = k.std("#141416", { rough: 0.8 });
    const len = type === "bus" ? 0.38 : type === "van" ? 0.24 : 0.22;
    const tall = type === "bus" ? 0.12 : type === "van" ? 0.09 : 0.05;
    g.add(box(len, tall, 0.11, paint, 0, 0.018, 0));
    if (type === "bus") g.add(box(len - 0.03, 0.035, 0.112, k.glow("#fff1cc", 1.2), 0, 0.075, 0));
    else if (type === "van") g.add(box(0.07, 0.05, 0.104, glass, 0.07, 0.04, 0));
    else g.add(box(0.12, 0.045, 0.096, glass, -0.012, 0.068, 0));
    if (type === "taxi") g.add(box(0.04, 0.02, 0.05, k.glow("#fff3b0", 2, true), -0.01, 0.113, 0));
    for (const wx of [-len / 2 + 0.045, len / 2 - 0.045]) {
      for (const wz of [-0.052, 0.052]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.014, 10), tyre);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(wx, 0.02, wz);
        g.add(wheel);
      }
    }
    const head = k.glow("#fff4d0", 3, true);
    const tail = k.glow("#ff2a2a", 2.5, true);
    for (const z of [-0.035, 0.035]) {
      g.add(box(0.006, 0.016, 0.022, head, len / 2, 0.032, z));
      g.add(box(0.006, 0.014, 0.022, tail, -len / 2, 0.032, z));
    }
    g.add(decal(0.42, 0.3, k.pool("#fff2c8", 0.55), len / 2 + 0.2, 0.004, 0));
    if (neon) g.add(decal(len + 0.12, 0.18, k.pool(color, 0.7), 0, 0.003, 0));
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) this.carGeos.push(o.geometry);
    });
    g.position.y = TOP;
    return g;
  }

  private spawnCars() {
    for (const car of [...this.cars, ...this.people]) this.carGroup.remove(car.group);
    this.people = [];
    for (const geo of this.carGeos) geo.dispose();
    this.carGeos = [];
    this.cars = [];
    const connected = [...this.roads].map((r) => r.split(",").map(Number) as [number, number]).filter(([x, y]) => this.roadNeighbours(x, y).length);
    if (!connected.length) return;
    const count = Math.min(45, Math.ceil(connected.length * (0.15 + this.era * 0.07)));
    for (let i = 0; i < count; i++) {
      const group = this.makeCar(i);
      this.carGroup.add(group);
      this.cars.push(this.startWalker(group, i, 0.16 + hash(i, 4, 1) * 0.14, 0.17, connected));
    }
    // People on the sidewalks (from the town era on; the village has dirt tracks).
    const walkers = this.era >= 2 ? Math.min(70, Math.ceil(connected.length * (0.25 + this.era * 0.1))) : Math.min(8, connected.length);
    for (let i = 0; i < walkers; i++) {
      const group = this.makePerson(i);
      this.carGroup.add(group);
      const lane = this.era >= 2 ? (hash(i, 23, 1) > 0.5 ? 0.41 : -0.41) : 0.12;
      this.people.push(this.startWalker(group, i + 500, 0.05 + hash(i, 25, 3) * 0.05, lane, connected));
    }
  }

  private dirsFrom(x: number, y: number): Dir[] {
    return this.roadNeighbours(x, y).map(([a, b]) => [a - x, b - y] as Dir);
  }

  /** Picks where to go next from a tile: never straight back unless it's a dead end. */
  private nextDir(tile: [number, number], din: Dir): Dir {
    const all = this.dirsFrom(...tile);
    const ahead = all.filter(([a, b]) => !(a === -din[0] && b === -din[1]));
    const choices = ahead.length ? ahead : all.length ? all : [[-din[0], -din[1]] as Dir];
    // Mostly straight on, sometimes a turn.
    const straight = choices.find(([a, b]) => a === din[0] && b === din[1]);
    if (straight && Math.random() < 0.55) return straight;
    return choices[Math.floor(Math.random() * choices.length)];
  }

  private startWalker(group: THREE.Group, seed: number, speed: number, lane: number, roads: [number, number][]): Walker {
    const tile = roads[Math.floor(hash(seed, 1, 77) * roads.length)];
    const dirs = this.dirsFrom(...tile);
    const din = dirs[Math.floor(hash(seed, 2, 5) * dirs.length)] ?? ([1, 0] as Dir);
    const w: Walker = { group, tile, din, dout: din, t: hash(seed, 3, 9), speed, lane };
    w.dout = this.nextDir(tile, din);
    return w;
  }

  private move(list: Walker[], dt: number) {
    const p = new THREE.Vector2();
    const ahead = new THREE.Vector2();
    for (const w of list) {
      w.t += dt * w.speed;
      while (w.t >= 1) {
        w.t -= 1;
        const next: [number, number] = [w.tile[0] + w.dout[0], w.tile[1] + w.dout[1]];
        if (this.roads.has(`${next[0]},${next[1]}`)) {
          w.tile = next;
          w.din = w.dout;
        } else w.din = w.dout; // the road was removed under it: turn around here
        w.dout = this.nextDir(w.tile, w.din);
      }
      this.pathPoint(w, w.t, p);
      if (w.t <= 0.98) this.pathPoint(w, w.t + 0.02, ahead);
      else {
        // Near the end of the tile: continue the direction from just behind.
        this.pathPoint(w, w.t - 0.02, ahead);
        ahead.set(2 * p.x - ahead.x, 2 * p.y - ahead.y);
      }
      w.group.position.x = p.x;
      w.group.position.z = p.y;
      const vx = ahead.x - p.x;
      const vz = ahead.y - p.y;
      if (vx * vx + vz * vz > 1e-8) w.group.rotation.y = Math.atan2(-vz, vx);
    }
  }

  /** Point on the curve through a tile: from the entry edge (in lane) to the exit edge (in lane). */
  private pathPoint(w: Walker, t: number, out: THREE.Vector2) {
    const cx = -HALF + w.tile[0] + 0.5;
    const cz = -HALF + w.tile[1] + 0.5;
    const [ix, iz] = w.din;
    const [ox, oz] = w.dout;
    // To the right of travel: (-dz, dx) with x east and z south.
    const ex = cx - ix * 0.5 - iz * w.lane;
    const ez = cz - iz * 0.5 + ix * w.lane;
    const xx = cx + ox * 0.5 - oz * w.lane;
    const xz = cz + oz * 0.5 + ox * w.lane;
    const kx = cx - iz * w.lane - oz * w.lane;
    const kz = cz + ix * w.lane + ox * w.lane;
    const straight = ix === ox && iz === oz;
    const ctrlX = straight ? (ex + xx) / 2 : kx;
    const ctrlZ = straight ? (ez + xz) / 2 : kz;
    const u = 1 - t;
    out.set(u * u * ex + 2 * u * t * ctrlX + t * t * xx, u * u * ez + 2 * u * t * ctrlZ + t * t * xz);
  }

  private makePerson(i: number) {
    const k = this.kit;
    const r = (s: number) => hash(i, 13, s);
    const shirts = ["#a2534a", "#45607e", "#d9d2c3", "#3a3f47", "#7d8c6e", "#b08d5a", "#6b5b8a"];
    const g = new THREE.Group();
    g.add(box(0.026, 0.035, 0.03, k.std(r(1) > 0.5 ? "#2a2f3a" : "#3d4a63"), 0, 0, 0));
    g.add(box(0.03, 0.04, 0.036, k.std(shirts[Math.floor(r(2) * shirts.length)]), 0, 0.035, 0));
    const skin = ["#f1c7a5", "#d9a27c", "#a86b48", "#6b4429", "#ffdcc0"][Math.floor(r(3) * 5)];
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.014, 1), k.std(skin));
    head.position.y = 0.09;
    g.add(head);
    if (r(4) > 0.6) g.add(box(0.03, 0.008, 0.03, k.std(["#1b1b1f", "#7a4a2a", "#e8455a"][Math.floor(r(5) * 3)]), 0, 0.1, 0));
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) this.carGeos.push(o.geometry);
    });
    g.position.y = TOP + 0.025;
    return g;
  }

  /** Beach all around the island with palms, parasols and loungers, and a few boats sailing around. */
  private buildShore() {
    const g = new THREE.Group();
    const ctx: TileCtx = {
      kit: this.kit,
      u: this.u,
      g,
      era: 2,
      x: 0,
      y: 0,
      r: (salt) => hash(99, 99, salt),
      live: [],
      chimneys: [],
      owned: [],
      ownedTex: [],
      facades: [],
    };
    const sand = this.kit.std("#ffffff", { map: sandTexture(), rough: 1 });
    const wet = this.kit.std("#c7b07a", { map: sandTexture(), rough: 0.6 });
    const W = GRID + SHORE * 2;
    // flat beach, then a lower wet strip that runs into the water
    for (const [w, d, x, z] of [
      [W, SHORE, 0, -(HALF + SHORE / 2)],
      [W, SHORE, 0, HALF + SHORE / 2],
      [SHORE, GRID, -(HALF + SHORE / 2), 0],
      [SHORE, GRID, HALF + SHORE / 2, 0],
    ] as const) {
      g.add(box(w, 0.5, d, sand, x, -0.48, z));
    }
    const W2 = W + 0.8;
    for (const [w, d, x, z] of [
      [W2, 0.4, 0, -(W / 2 + 0.2)],
      [W2, 0.4, 0, W / 2 + 0.2],
      [0.4, W, -(W / 2 + 0.2), 0],
      [0.4, W, W / 2 + 0.2, 0],
    ] as const) {
      g.add(box(w, 0.5, d, wet, x, -0.6, z));
    }
    // palms, parasols and loungers along the beach
    const spots: [number, number][] = [];
    for (let i = 0; i < 44; i++) {
      const side = i % 4;
      const along = (hash(i, 3, 1) - 0.5) * (GRID + 1);
      const out = HALF + 0.2 + hash(i, 4, 2) * (SHORE - 0.35);
      spots.push(side === 0 ? [along, -out] : side === 1 ? [along, out] : side === 2 ? [-out, along] : [out, along]);
    }
    spots.forEach(([x, z], i) => {
      const kind = hash(i, 5, 3);
      if (kind < 0.45) tree(ctx, x, z, 0.75 + hash(i, 6, 4) * 0.4, "palm").position.y = 0.02;
      else if (kind < 0.75) {
        const colors = [["#b55a4e", "#ece5d6"], ["#4f6f8f", "#ece5d6"], ["#c9944a", "#ece5d6"], ["#4f8f82", "#ece5d6"]];
        const [a, b] = colors[i % colors.length];
        g.add(box(0.008, 0.22, 0.008, this.kit.std("#e8e2d0"), x, 0.02, z));
        const top = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.06, 8), this.kit.std("#ffffff", { map: stripesTexture(a, b) }));
        top.position.set(x, 0.25, z);
        g.add(top);
        g.add(box(0.06, 0.012, 0.14, this.kit.std("#f4f1ea"), x + 0.1, 0.02, z + 0.04));
      } else {
        g.add(box(0.12, 0.004, 0.07, this.kit.std(["#c98a8a", "#7fa6b5", "#d6b87a"][i % 3]), x, 0.021, z));
      }
    });
    bake(g);
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) o.receiveShadow = true;
    });
    this.scene.add(g);

    // Boats
    for (let i = 0; i < 4; i++) {
      const boat = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.06, 0.07, 6, 1), this.kit.std(i % 2 ? "#e9e6df" : "#a2534a", { rough: 0.4 }));
      hull.scale.set(2.4, 1, 1);
      hull.position.y = 0.03;
      boat.add(hull);
      boat.add(box(0.14, 0.06, 0.1, this.kit.std("#f4f4f8"), -0.03, 0.065, 0));
      boat.add(box(0.1, 0.02, 0.102, this.kit.std("#1c2533", { metal: 0.6, rough: 0.1 }), -0.03, 0.09, 0));
      boat.add(box(0.03, 0.03, 0.03, this.kit.glow("#fff4d0", 2.5, true), 0.2, 0.05, 0));
      boat.add(decal(0.7, 0.18, new THREE.MeshBasicMaterial({ color: "#e8fbff", transparent: true, opacity: 0.35, depthWrite: false }), -0.45, 0.012, 0));
      boat.traverse((o) => {
        if (o instanceof THREE.Mesh && !(o.material instanceof THREE.MeshBasicMaterial)) o.castShadow = true;
      });
      this.scene.add(boat);
      this.boats.push({ group: boat, radius: HALF + SHORE + 2.0 + i * 0.55, speed: (i % 2 ? -1 : 1) * (0.05 + i * 0.012), angle: i * 1.7 });
    }
  }

  // ─── Light, sky and weather ───────────────────────────────────────────────────────────────────────────────────

  private updateLighting(dt: number) {
    const now = cityNow();
    const n = darkness(now);
    const u = this.u;
    // Weather eases in and out.
    const ease = dt ? Math.min(1, dt * 0.5) : 1;
    u.uRain.value += (this.weather.rain - u.uRain.value) * ease;
    u.uSnow.value += (this.weather.snow - u.uSnow.value) * ease;
    u.uClouds.value += (this.weather.clouds - u.uClouds.value) * ease;
    u.uNight.value = n;
    const rain = Math.max(u.uRain.value, u.uSnow.value * 0.6);

    const dusk = Math.max(0, 1 - Math.abs(n - 0.5) * 2.2);
    const nightTop = this.era >= 5 ? SKY.neonTop : SKY.nightTop;
    const nightBottom = this.era >= 5 ? SKY.neonBottom : SKY.nightBottom;
    const top = SKY.dayTop.clone().lerp(nightTop, n).lerp(SKY.duskTop, dusk * 0.6);
    const bottom = SKY.dayBottom.clone().lerp(nightBottom, n).lerp(SKY.duskBottom, dusk * 0.75);
    top.lerp(SKY.rainDayTop.clone().lerp(SKY.rainNightTop, n), rain * 0.85);
    bottom.lerp(SKY.rainDayBottom.clone().lerp(SKY.rainNightBottom, n), rain * 0.85);
    u.uSkyTop.value.copy(top);
    u.uSkyBottom.value.copy(bottom);
    u.uGlow.value.set(this.era >= 5 ? "#8a5aa8" : this.era >= 3 ? "#d9b27a" : "#d89a5a");

    // The real sun over the Netherlands (north is -z, east is +x), kept a little high so winter shadows don't
    // swallow the whole city. At night the same light is a cool moon.
    const { elevation, azimuth } = sunPosition(now);
    const el = THREE.MathUtils.degToRad(Math.max(22, elevation));
    const az = THREE.MathUtils.degToRad(azimuth);
    const sunPos =
      n < 0.5
        ? new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az)).multiplyScalar(30)
        : new THREE.Vector3(-12, 20, 8);
    this.sun.position.copy(sunPos);
    u.uSunDir.value.copy(sunPos).normalize();
    this.sun.color.set(n > 0.6 ? "#8fa8ff" : dusk > 0.3 ? "#ffb27a" : "#fff3e2");
    this.sun.intensity = (2.8 * (1 - n) + 0.45 * n) * (1 - rain * 0.65);
    this.hemi.color.set(n > 0.5 ? "#3a4a7a" : "#cfe6ff");
    this.hemi.groundColor.set(n > 0.5 ? "#0e0f18" : "#5a6b4a");
    this.hemi.intensity = (1.05 * (1 - n) + 0.32 * n) * (1 - rain * 0.3) + this.flash * 3;
    this.scene.environmentIntensity = 0.55 * (1 - n) + 0.12 * n;
    this.renderer.toneMappingExposure = 1 + n * 0.15;

    for (const { material, base, always } of this.kit.glows) material.emissiveIntensity = Math.max(0.03, always ? base * (0.45 + 0.55 * n) : base * n);
    for (const t of this.tiles.values()) for (const f of t.facades) f.material.emissiveIntensity = Math.max(0.02, f.base * n);
    for (const p of this.kit.pools) p.material.opacity = p.base * n * (1 + rain * p.rainBoost);
    for (const w of this.kit.wet) {
      w.material.roughness = THREE.MathUtils.lerp(w.rough, 0.14, u.uRain.value);
      w.material.metalness = THREE.MathUtils.lerp(w.metal, 0.35, u.uRain.value);
      w.material.color.setScalar(1 - u.uRain.value * 0.3);
    }
    this.bloom.strength = 0.15 + n * (this.era >= 5 ? 0.42 : this.era >= 3 ? 0.36 : 0.32) + rain * n * 0.08;
    this.bloom.radius = 0.35;
    this.bloom.threshold = n > 0.5 ? 0.82 : 0.95;
    const gu = this.grade.uniforms;
    gu.uNight.value = n;
    gu.uRain.value = u.uRain.value;
    gu.uEra.value = this.era;
    const wu = this.weatherPass.uniforms;
    wu.uRain.value = u.uRain.value;
    wu.uSnow.value = u.uSnow.value;
    wu.uNight.value = n;
  }

  // ─── Loop ─────────────────────────────────────────────────────────────────────────────────────────────────────

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const nowMs = performance.now();
    // The lock screen runs for hours: 30 fps is plenty there.
    if (!this.options.interactive && nowMs - this.lastFrame < 1000 / 30 - 2) return;
    this.lastFrame = nowMs;
    this.clock.update();
    const dt = Math.min(0.05, this.clock.getDelta());
    const elapsed = this.clock.getElapsed();
    this.u.uTime.value = elapsed;
    this.grade.uniforms.uTime.value = elapsed;
    this.weatherPass.uniforms.uTime.value = elapsed;
    // One slow, even circle around the island: about three minutes per round.
    if (this.options.autoRotate && !this.dragging) this.azimuth += dt * 0.035;
    this.placeCamera(elapsed);

    // Lightning in storms: a (sometimes double) flash every 8–25 s.
    if (this.weather.storm) {
      this.nextFlash -= dt;
      if (this.nextFlash <= 0) {
        this.flash = 1;
        this.nextFlash = 8 + Math.random() * 17;
      }
      if (this.flash > 0.4 && this.flash < 0.45 && Math.random() < 0.4) this.flash = 0.9;
    }
    this.flash = Math.max(0, this.flash - dt * 3.5);
    this.u.uFlash.value = this.flash;
    this.updateLighting(dt);

    this.move(this.cars, dt);
    this.move(this.people, dt);
    for (const b of this.boats) {
      // A rounded square around the island, so the boats stay clear of its corners.
      b.angle += (dt * b.speed) / b.radius * 6;
      const at = (a: number) => {
        const c = Math.cos(a);
        const s2 = Math.sin(a);
        return [Math.sign(c) * Math.abs(c) ** 0.5 * b.radius, Math.sign(s2) * Math.abs(s2) ** 0.5 * b.radius] as const;
      };
      const [x, z] = at(b.angle);
      const [nx, nz] = at(b.angle + 0.01 * Math.sign(b.speed));
      b.group.position.set(x, -0.08 + Math.sin(elapsed * 1.3 + b.radius) * 0.01, z);
      b.group.rotation.set(0, Math.atan2(-(nz - z), nx - x), Math.sin(elapsed * 1.1 + b.radius) * 0.04);
    }
    for (const tile of this.tiles.values()) {
      for (const l of tile.live) {
        if (l.kind === "blink") l.obj.visible = Math.sin(elapsed * 3 * l.speed + l.phase) > 0.3;
        else if (l.kind === "spin") l.obj.rotation.y += dt * l.speed;
        else l.obj.position.y = (l.obj.userData.baseY as number) + Math.sin(elapsed * l.speed + l.phase) * 0.015;
      }
      if (!tile.born) continue;
      const p = Math.min(1, (nowMs - tile.born) / 700);
      const s = p < 1 ? 1 + 0.12 * Math.sin(p * Math.PI) - (1 - p) * 0.9 : 1;
      tile.group.scale.set(1, Math.max(0.05, s), 1);
      if (p >= 1) tile.born = 0;
      this.renderer.shadowMap.needsUpdate = true;
    }
    // The sun moves slowly: refreshing shadows every few seconds is enough.
    this.shadowTimer += dt;
    if (this.shadowTimer > 3) {
      this.shadowTimer = 0;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.composer.render();
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    for (const tile of this.tiles.values()) this.removeTile(tile);
    for (const geo of this.carGeos) geo.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.LineSegments) {
        o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) m.dispose();
      }
    });
    this.kit.dispose();
    this.scene.environment?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
