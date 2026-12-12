/**
 * Builds the contents of one tile: roads, trees and every building at every level. Everything is made of the
 * kit's shapes; static parts get merged afterwards by `bake`. Fronts face +z and +x (towards the camera).
 */
import * as THREE from "three";
import { beamMaterial, ledMaterial, type Uniforms } from "./fx";
import { box, cyl, decal, gable, Kit, plane, sphere, type NightGlow } from "./kit";
import {
  asphaltTexture,
  brickTexture,
  cottageFacade,
  dirtTexture,
  facadeTextures,
  grassTexture,
  pavingTexture,
  roofTilesTexture,
  signTexture,
  stripesTexture,
  type FacadeStyle,
} from "./textures";

export const TOP = 0.07;

export type Live = { obj: THREE.Object3D; kind: "blink" | "spin" | "bob"; speed: number; phase: number };

export type TileCtx = {
  kit: Kit;
  u: Uniforms;
  g: THREE.Group;
  era: number;
  x: number;
  y: number;
  r: (salt: number) => number;
  live: Live[];
  chimneys: THREE.Vector3[];
  /** Materials and textures made just for this tile; disposed with it. */
  owned: THREE.Material[];
  ownedTex: THREE.Texture[];
  facades: NightGlow[];
};

export const NEON = ["#e0709e", "#6cc4d8", "#9483d6", "#e07f72", "#7fcfa8", "#dcbf72"];
const JP = ["ロック", "集中", "睡眠", "東京", "ネオン", "夢", "電気", "ラーメン", "カラオケ", "ゲーム"];
const DUTCH_SHOPS = ["BAKKERIJ", "CAFÉ", "SNACKBAR", "BLOEMEN", "KAAS", "FIETSEN", "SLAGERIJ"];

const pick = <T,>(c: TileCtx, list: readonly T[], salt: number) => list[Math.floor(c.r(salt) * list.length) % list.length];

function live(c: TileCtx, obj: THREE.Object3D, kind: Live["kind"], speed = 1, phase = 0) {
  obj.userData.live = true;
  c.live.push({ obj, kind, speed, phase });
  return obj;
}

// ─── Small things ───────────────────────────────────────────────────────────────────────────────────────────────

type TreeKind = "round" | "pine" | "blossom" | "neon" | "palm";

export function tree(c: TileCtx, x: number, z: number, s: number, kind: TreeKind = "round") {
  const k = c.kit;
  const t = new THREE.Group();
  const trunk = k.std("#6b4a2f", { rough: 1 });
  if (kind === "pine") {
    t.add(cyl(0.025 * s, 0.035 * s, 0.12 * s, trunk));
    const greens = ["#3f5a40", "#385239", "#486546"];
    for (let i = 0; i < 3; i++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry((0.2 - i * 0.05) * s, 0.24 * s, 7), k.std(greens[i], { flat: true }));
      cone.position.y = (0.2 + i * 0.13) * s;
      t.add(cone);
    }
  } else if (kind === "palm") {
    t.add(cyl(0.018 * s, 0.03 * s, 0.45 * s, trunk));
    for (let i = 0; i < 6; i++) {
      const leaf = box(0.26 * s, 0.01, 0.06 * s, k.std("#5a7a46", { flat: true }), 0, 0, 0);
      leaf.position.set(Math.cos((i / 6) * Math.PI * 2) * 0.11 * s, 0.45 * s, Math.sin((i / 6) * Math.PI * 2) * 0.11 * s);
      leaf.rotation.y = -(i / 6) * Math.PI * 2;
      leaf.rotation.z = -0.35;
      t.add(leaf);
    }
  } else {
    t.add(cyl(0.022 * s, 0.032 * s, 0.22 * s, trunk));
    const crown =
      kind === "blossom"
        ? [k.std("#d9a3b5", { flat: true }), k.std("#e6bfcb", { flat: true })]
        : kind === "neon"
          ? [k.glow(pick(c, ["#d07aa8", "#6cc4d8"], x * 7 + z), 1.1, true), k.glow("#9483d6", 1.0, true)]
          : [k.std("#56703f", { flat: true }), k.std("#66804a", { flat: true }), k.std("#4a6238", { flat: true })];
    const n = 3;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + c.r(x * 3 + z * 5 + i);
      t.add(sphere((0.12 + c.r(i + x) * 0.05) * s, crown[i % crown.length], Math.cos(a) * 0.06 * s, (0.3 + i * 0.04) * s, Math.sin(a) * 0.06 * s, 0));
    }
    if (kind === "blossom" || kind === "neon") {
      // fallen petals / glow on the ground
      t.add(decal(0.4 * s, 0.4 * s, kind === "neon" ? k.pool("#d07aa8", 0.5) : k.std("#dcb6c2", { rough: 1 }), 0, 0.005, 0));
    }
  }
  t.position.set(x, TOP, z);
  t.rotation.y = c.r(x * 11 + z * 13) * Math.PI;
  c.g.add(t);
  return t;
}

function bush(c: TileCtx, x: number, z: number, s = 1) {
  c.g.add(sphere(0.07 * s, c.kit.std(pick(c, ["#4f6a3c", "#5a7546", "#465f37"], x + z), { flat: true }), x, TOP + 0.04 * s, z, 0));
}

function flowers(c: TileCtx, x: number, z: number, w: number, d: number, salt = 0) {
  const k = c.kit;
  c.g.add(box(w, 0.03, d, k.std("#5b3d26", { rough: 1 }), x, TOP, z));
  const colors = ["#c46a6a", "#d9bf72", "#d59ab0", "#ece6da", "#9a8cc2", "#d08a5a"];
  const n = Math.max(3, Math.round(w * d * 400));
  for (let i = 0; i < n; i++) {
    c.g.add(
      box(0.018, 0.02, 0.018, k.std(colors[Math.floor(c.r(salt + i * 3) * colors.length)], { rough: 0.7 }), x + (c.r(salt + i) - 0.5) * (w - 0.03), TOP + 0.03, z + (c.r(salt + i * 7) - 0.5) * (d - 0.03)),
    );
  }
}

function bench(c: TileCtx, x: number, z: number, rot = 0) {
  const k = c.kit;
  const b = new THREE.Group();
  b.add(box(0.16, 0.012, 0.05, k.std("#8a5a34"), 0, 0.04, 0));
  b.add(box(0.16, 0.04, 0.01, k.std("#8a5a34"), 0, 0.05, -0.022));
  b.add(box(0.01, 0.04, 0.04, k.std("#2a2a30", { metal: 0.6, rough: 0.4 }), -0.07, 0, 0));
  b.add(box(0.01, 0.04, 0.04, k.std("#2a2a30", { metal: 0.6, rough: 0.4 }), 0.07, 0, 0));
  b.position.set(x, TOP, z);
  b.rotation.y = rot;
  c.g.add(b);
}

export function lamp(c: TileCtx, x: number, z: number, color = "#ffd59a", h = 0.42) {
  const k = c.kit;
  const pole = k.std("#24262d", { metal: 0.7, rough: 0.35 });
  c.g.add(cyl(0.012, 0.016, h, pole, x, TOP, z, 6));
  c.g.add(box(0.06, 0.012, 0.012, pole, x - 0.025, TOP + h - 0.01, z));
  c.g.add(box(0.05, 0.02, 0.035, k.glow(color, 3), x - 0.05, TOP + h - 0.03, z));
  c.g.add(decal(0.55, 0.55, k.pool(color, 0.5), x - 0.05, TOP + 0.012, z));
}

function fence(c: TileCtx, x0: number, z0: number, x1: number, z1: number, color = "#f2ede2") {
  const m = c.kit.std(color);
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(2, Math.round(len / 0.07));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    c.g.add(box(0.012, 0.06, 0.012, m, x0 + (x1 - x0) * t, TOP, z0 + (z1 - z0) * t));
  }
  const rail = box(len, 0.01, 0.008, m, (x0 + x1) / 2, TOP + 0.04, (z0 + z1) / 2);
  rail.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
  c.g.add(rail);
}

function car(c: TileCtx, x: number, z: number, rot: number, color: string) {
  const k = c.kit;
  const g = new THREE.Group();
  g.add(box(0.2, 0.05, 0.1, k.std(color, { metal: 0.5, rough: 0.3 }), 0, 0.02, 0));
  g.add(box(0.11, 0.04, 0.085, k.std("#1c2533", { metal: 0.6, rough: 0.15 }), -0.01, 0.07, 0));
  g.position.set(x, TOP, z);
  g.rotation.y = rot;
  c.g.add(g);
}

function sign(c: TileCtx, text: string, fg: string, bg: string, vertical: boolean, h: number) {
  const tex = signTexture(text, fg, bg, vertical);
  const m = c.kit.basic(`signmat|${tex.uuid}`, () => {
    const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
    mat.userData.noShadow = true;
    return mat;
  });
  const w = h * (tex.userData.aspect as number);
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
}

/** A building body with a facade texture on the walls and a roof material on top. Returns its top. */
function body(
  c: TileCtx,
  o: {
    w: number;
    d: number;
    floors: number;
    floorH: number;
    cols?: number;
    style: FacadeStyle;
    wall: string;
    warm?: boolean;
    shopFront?: boolean;
    accent?: string;
    y?: number;
    x?: number;
    z?: number;
    roof?: string;
    rough?: number;
    metal?: number;
    night?: number;
    rotY?: number;
  },
) {
  const { map, emissive } = facadeTextures({
    cols: o.cols ?? Math.max(2, Math.round(o.w / 0.16)),
    floors: o.floors,
    style: o.style,
    wall: o.wall,
    seed: c.r(o.floors * 3 + o.w * 10) * 1000 + c.x * 31 + c.y * 17,
    warm: o.warm ?? true,
    shopFront: o.shopFront,
    accent: o.accent,
  });
  const glass = o.style === "glass" || o.style === "dark";
  const facade = new THREE.MeshStandardMaterial({
    map,
    emissiveMap: emissive,
    emissive: 0xffffff,
    emissiveIntensity: 0.02,
    roughness: o.rough ?? (glass ? 0.12 : 0.85),
    metalness: o.metal ?? (glass ? 0.55 : 0.02),
    envMapIntensity: glass ? 1.4 : 0.6,
  });
  c.owned.push(facade);
  c.ownedTex.push(map, emissive);
  c.facades.push({ material: facade, base: (o.night ?? (o.style === "dark" ? 1.0 : 0.9)) * 0.75 });
  const roof = c.kit.std(o.roof ?? "#55585e", { rough: 0.95 });
  const h = o.floors * o.floorH;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(o.w, h, o.d), [facade, facade, roof, roof, facade, facade]);
  mesh.position.set(o.x ?? 0, (o.y ?? TOP) + h / 2, o.z ?? 0);
  mesh.rotation.y = o.rotY ?? 0;
  c.g.add(mesh);
  return (o.y ?? TOP) + h;
}

/** Parapet, AC units, water tank etc. on a flat roof. */
function rooftop(c: TileCtx, w: number, d: number, y: number, x = 0, z = 0, salt = 0) {
  const k = c.kit;
  const m = k.std("#6c7078", { rough: 0.9 });
  c.g.add(box(w, 0.025, 0.015, m, x, y, z + d / 2 - 0.0075));
  c.g.add(box(w, 0.025, 0.015, m, x, y, z - d / 2 + 0.0075));
  c.g.add(box(0.015, 0.025, d, m, x + w / 2 - 0.0075, y, z));
  c.g.add(box(0.015, 0.025, d, m, x - w / 2 + 0.0075, y, z));
  const metal = k.std("#9aa0a8", { metal: 0.6, rough: 0.4 });
  const n = 1 + Math.floor(c.r(salt + 1) * 3);
  for (let i = 0; i < n; i++) c.g.add(box(0.08, 0.05, 0.06, metal, x + (c.r(salt + i * 3) - 0.5) * (w - 0.15), y, z + (c.r(salt + i * 5) - 0.5) * (d - 0.15)));
  if (c.r(salt + 9) > 0.5) {
    c.g.add(cyl(0.05, 0.05, 0.09, k.std("#7a5a40"), x - w / 4, y + 0.06, z - d / 4, 10));
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) c.g.add(box(0.008, 0.06, 0.008, metal, x - w / 4 + sx * 0.035, y, z - d / 4 + sz * 0.035));
  }
}

function beacon(c: TileCtx, x: number, y: number, z: number) {
  c.g.add(live(c, box(0.025, 0.025, 0.025, c.kit.neon("#ff3030", 1.6), x, y, z), "blink", 0.6 + c.r(77 + x) * 0.6));
}

// ─── Ground ─────────────────────────────────────────────────────────────────────────────────────────────────────

export function groundPlate(c: TileCtx, kind: "grass" | "paving" | "dark" | "plaza") {
  const k = c.kit;
  const m =
    kind === "grass"
      ? k.std("#ffffff", { map: grass(c.era) })
      : kind === "dark"
        ? k.std("#ffffff", { map: grass(5) })
        : k.wetStd("#ffffff", pavingTexture(kind === "plaza" ? "#c9bfae" : "#a3a6ad"), 0.85);
  c.g.add(box(1, TOP, 1, m, 0, 0, 0));
}

function grass(era: number) {
  return era >= 5 ? grassTexture("#2f3b35") : era >= 3 ? grassTexture("#66805a") : grassTexture("#6f8a55");
}

/** Roads: a dirt track in the village, asphalt with sidewalks, markings and lamps later, wet neon at the end. */
export function road(c: TileCtx, mask: [boolean, boolean, boolean, boolean]) {
  const k = c.kit;
  const [n, e, s, w] = mask;
  const count = mask.filter(Boolean).length;
  if (c.era <= 1) {
    groundPlate(c, "grass");
    const dirt = k.std("#ffffff", { map: dirtTexture(), rough: 1 });
    c.g.add(box(0.46, 0.012, 0.46, dirt, 0, TOP, 0));
    if (n) c.g.add(box(0.46, 0.012, 0.28, dirt, 0, TOP, -0.36));
    if (s) c.g.add(box(0.46, 0.012, 0.28, dirt, 0, TOP, 0.36));
    if (e) c.g.add(box(0.28, 0.012, 0.46, dirt, 0.36, TOP, 0));
    if (w) c.g.add(box(0.28, 0.012, 0.46, dirt, -0.36, TOP, 0));
    if (c.r(3) > 0.6) c.g.add(sphere(0.03, k.std("#8c8c8c", { flat: true }), 0.4, TOP + 0.01, 0.42, 0));
    return;
  }
  const neon = c.era >= 5;
  const asphalt = neon ? k.wetStd("#ffffff", asphaltTexture(true), 0.4, 0.25) : k.wetStd("#ffffff", asphaltTexture(false), 0.92);
  c.g.add(box(1, TOP, 1, asphalt, 0, 0, 0));
  const walk = k.wetStd("#ffffff", pavingTexture(neon ? "#4a4c5a" : "#b3b5bb"), 0.8);
  const curb = 0.14;
  const sh = 0.025;
  if (!n) c.g.add(box(1, sh, curb, walk, 0, TOP, -0.5 + curb / 2));
  if (!s) c.g.add(box(1, sh, curb, walk, 0, TOP, 0.5 - curb / 2));
  if (!e) c.g.add(box(curb, sh, 1, walk, 0.5 - curb / 2, TOP, 0));
  if (!w) c.g.add(box(curb, sh, 1, walk, -0.5 + curb / 2, TOP, 0));
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) c.g.add(box(curb, sh, curb, walk, sx * (0.5 - curb / 2), TOP, sz * (0.5 - curb / 2)));
  if (neon) {
    const edge = k.neon("#6cc4d8", 1.0);
    if (!n) c.g.add(box(1, 0.006, 0.01, edge, 0, TOP + sh, -0.5 + curb));
    if (!s) c.g.add(box(1, 0.006, 0.01, edge, 0, TOP + sh, 0.5 - curb));
    if (!e) c.g.add(box(0.01, 0.006, 1, edge, 0.5 - curb, TOP + sh, 0));
    if (!w) c.g.add(box(0.01, 0.006, 1, edge, -0.5 + curb, TOP + sh, 0));
  }
  const paint = neon ? k.neon("#ffffff", 0.9) : k.std("#f1ecd8", { rough: 0.7 });
  if (count >= 3) {
    // Zebra crossings on each arm.
    const arms: [boolean, number, number][] = [
      [n, 0, -1],
      [s, 0, 1],
      [e, 1, 0],
      [w, -1, 0],
    ];
    for (const [on, ax, az] of arms) {
      if (!on) continue;
      for (let i = -2; i <= 2; i++) {
        if (ax) c.g.add(box(0.1, 0.004, 0.05, paint, ax * 0.36, TOP, i * 0.12));
        else c.g.add(box(0.05, 0.004, 0.1, paint, i * 0.12, TOP, az * 0.36));
      }
    }
  } else if ((n || s) && !(e || w)) {
    for (const z of [-0.3, 0.1]) c.g.add(box(0.025, 0.004, 0.2, neon ? k.neon("#6cc4d8", 1.0) : paint, 0, TOP, z));
  } else if ((e || w) && !(n || s)) {
    for (const x of [-0.3, 0.1]) c.g.add(box(0.2, 0.004, 0.025, neon ? k.neon("#6cc4d8", 1.0) : paint, x, TOP, 0));
  }
  if (c.r(4) > 0.7) c.g.add(cyl(0.04, 0.04, 0.004, k.std("#25262b", { metal: 0.6, rough: 0.5 }), 0.2, TOP, -0.18, 12));
  // Lamps on every other tile, on a sidewalk.
  if ((c.x + c.y) % 2 === 0) {
    const lc = neon ? "#d07aa8" : c.era >= 4 ? "#dff2ff" : "#ffd59a";
    if (!s) lamp(c, 0.2, 0.5 - curb / 2, lc);
    else if (!e) lamp(c, 0.5 - curb / 2, 0.2, lc);
    else lamp(c, 0.5 - curb / 2, 0.5 - curb / 2, lc);
  }
  if (c.era >= 3 && count >= 3) {
    // Traffic light on a corner.
    const pole = k.std("#2a2c33", { metal: 0.6, rough: 0.4 });
    c.g.add(cyl(0.01, 0.012, 0.32, pole, -0.43, TOP, -0.43, 6));
    c.g.add(box(0.035, 0.09, 0.03, k.std("#1a1b20"), -0.43, TOP + 0.3, -0.43));
    c.g.add(box(0.016, 0.016, 0.005, k.glow("#ff3b30", 2.5, true), -0.43, TOP + 0.365, -0.413));
    c.g.add(box(0.016, 0.016, 0.005, k.std("#3a2a10"), -0.43, TOP + 0.34, -0.413));
    c.g.add(box(0.016, 0.016, 0.005, k.std("#103a20"), -0.43, TOP + 0.315, -0.413));
  }
}

export function emptyLand(c: TileCtx) {
  const r = c.r;
  if (c.era >= 5) {
    groundPlate(c, "dark");
    if (r(1) > 0.55) tree(c, (r(2) - 0.5) * 0.5, (r(3) - 0.5) * 0.5, 0.9, "neon");
    if (r(4) > 0.75) {
      const vm = c.kit;
      c.g.add(box(0.12, 0.2, 0.08, vm.std("#e8e8ee", { rough: 0.4 }), 0.3, TOP, 0.3));
      c.g.add(box(0.09, 0.12, 0.005, vm.glow("#9ff3ff", 2, true), 0.3, TOP + 0.06, 0.342));
      c.g.add(decal(0.4, 0.4, vm.pool("#9ff3ff", 0.5), 0.3, TOP + 0.01, 0.45));
    }
    return;
  }
  groundPlate(c, "grass");
  const trees = c.era <= 2 ? (r(1) > 0.35 ? 1 + Math.floor(r(2) * 3) : 0) : r(1) > 0.6 ? 1 : 0;
  for (let i = 0; i < trees; i++) tree(c, (r(10 + i) - 0.5) * 0.7, (r(20 + i) - 0.5) * 0.7, 0.75 + r(30 + i) * 0.5, r(40 + i) > 0.5 ? "pine" : "round");
  if (r(5) > 0.6) bush(c, (r(6) - 0.5) * 0.7, (r(7) - 0.5) * 0.7);
  if (c.era <= 2 && r(8) > 0.75) c.g.add(sphere(0.05, c.kit.std("#8e8f94", { flat: true }), (r(9) - 0.5) * 0.6, TOP + 0.02, (r(11) - 0.5) * 0.6, 0));
  if (c.era <= 2 && r(12) > 0.8) flowers(c, (r(13) - 0.5) * 0.4, (r(14) - 0.5) * 0.4, 0.18, 0.12, 50);
}

// ─── Homes ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** Roof as two sloped slabs with the triangular gable ends in the wall colour. Ridge along x. */
function pitchedRoof(c: TileCtx, w: number, d: number, h: number, y: number, roofColor: string, wall: THREE.Material, x = 0, z = 0) {
  const k = c.kit;
  const oh = 0.04;
  const half = d / 2 + oh;
  const len = Math.hypot(half, h + 0.02);
  const a = Math.atan2(h, d / 2);
  const roofMat = k.std("#ffffff", { map: roofTilesTexture(roofColor) });
  for (const side of [1, -1]) {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w + oh * 2, 0.025, len), roofMat);
    slab.position.set(x, y + h / 2, z + (side * half) / 2);
    slab.rotation.x = side * a;
    c.g.add(slab);
  }
  const ends = gable(d, h, w - 0.01, wall, x, y, z, 0);
  ends.rotation.y = Math.PI / 2;
  c.g.add(ends);
}

function cottage(c: TileCtx) {
  const k = c.kit;
  const wallColor = pick(c, ["#f3e6cf", "#efe1c6", "#f5ebe0", "#e9d8c4"], 1);
  const shutter = pick(c, ["#4d6b5a", "#4a6178", "#8a4f44", "#5f5878"], 2);
  const { map, emissive } = cottageFacade(wallColor, shutter, c.r(3) * 1000);
  const front = new THREE.MeshStandardMaterial({ map, emissiveMap: emissive, emissive: 0xffffff, emissiveIntensity: 0.02, roughness: 0.9 });
  c.owned.push(front);
  c.ownedTex.push(map, emissive);
  c.facades.push({ material: front, base: 1.4 });
  const plain = k.std(wallColor, { rough: 0.9 });
  const w = 0.52;
  const d = 0.4;
  const h = 0.3;
  const z0 = -0.12;
  const walls = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [plain, plain, plain, plain, front, front]);
  walls.position.set(0, TOP + h / 2, z0);
  c.g.add(walls);
  pitchedRoof(c, w, d, 0.24, TOP + h, pick(c, ["#9a5544", "#87503f", "#555a62", "#6b5444"], 4), plain, 0, z0);
  // chimney with smoke
  const cx = w / 2 - 0.1;
  c.g.add(box(0.07, 0.24, 0.07, k.std("#ffffff", { map: brickTexture("#8a4a38") }), cx, TOP + h + 0.05, z0 - 0.05));
  c.chimneys.push(new THREE.Vector3(cx, TOP + h + 0.31, z0 - 0.05));
  // doorstep, path, garden, fence, mailbox
  c.g.add(box(0.14, 0.02, 0.05, k.std("#bdb7ad"), 0, TOP, z0 + d / 2 + 0.025));
  c.g.add(box(0.12, 0.008, 0.3, k.std("#ffffff", { map: pavingTexture("#c9c2b4") }), 0, TOP, 0.25));
  flowers(c, -0.27, 0.22, 0.2, 0.12, 5);
  if (c.r(6) > 0.4) tree(c, 0.3, 0.25, 0.6, "round");
  else flowers(c, 0.27, 0.22, 0.2, 0.12, 9);
  fence(c, -0.46, 0.46, -0.08, 0.46);
  fence(c, 0.08, 0.46, 0.46, 0.46);
  c.g.add(cyl(0.006, 0.006, 0.07, k.std("#3a3a3a"), 0.1, TOP, 0.44, 5));
  c.g.add(box(0.035, 0.025, 0.05, k.std("#9e4a42"), 0.1, TOP + 0.07, 0.44));
  // warm porch light
  c.g.add(box(0.025, 0.025, 0.015, k.glow("#ffcf8a", 2.5), 0.09, TOP + 0.2, z0 + d / 2 + 0.008));
  c.g.add(decal(0.4, 0.4, k.pool("#ffb35a", 0.35), 0, TOP + 0.01, z0 + d / 2 + 0.12));
}

/** Dutch canal houses: two or three narrow, tall houses with stepped or spout gables and a hoist beam. */
function canalHouses(c: TileCtx) {
  const k = c.kit;
  const n = c.r(1) > 0.4 ? 3 : 2;
  const width = 0.86 / n;
  const colors = ["#7c2f24", "#5b3a2e", "#e9dfc9", "#2f4a3a", "#8a6a4a", "#3b3f58", "#c9b48a"];
  for (let i = 0; i < n; i++) {
    const x = -0.43 + width * (i + 0.5);
    const floors = 3 + Math.floor(c.r(10 + i) * 2);
    const wall = colors[Math.floor(c.r(20 + i) * colors.length)];
    const brick = wall !== "#e9dfc9" && wall !== "#c9b48a";
    const top = body(c, { w: width - 0.01, d: 0.62, floors, floorH: 0.12, cols: 2, style: brick ? "brick" : "plaster", wall, x, z: -0.08, roof: "#3c3f46" });
    const wallMat = brick ? k.std("#ffffff", { map: brickTexture(wall) }) : k.std(wall);
    const trim = k.std("#f4f1ea");
    c.g.add(box(width - 0.005, 0.015, 0.63, trim, x, top - 0.015, -0.08));
    // Roof behind the gable (ridge front-to-back).
    c.g.add(gable(width - 0.03, 0.18, 0.55, k.std("#ffffff", { map: roofTilesTexture("#3a3d44") }), x, top, -0.1, 0.01));
    const fz = -0.08 + 0.31;
    if (c.r(30 + i) > 0.45) {
      // Stepped gable on the front.
      const steps = 3;
      for (let s = 0; s < steps; s++) {
        const sw = (width - 0.03) * (1 - (s + 1) / (steps + 1.3));
        c.g.add(box(sw, 0.065, 0.04, wallMat, x, top + s * 0.065, fz - 0.02));
        c.g.add(box(sw + 0.01, 0.01, 0.045, trim, x, top + (s + 1) * 0.065 - 0.01, fz - 0.02));
      }
    } else {
      // Spout gable with a white curl.
      const sg = gable(width - 0.03, 0.2, 0.04, wallMat, x, top, fz - 0.02, 0);
      c.g.add(sg);
      c.g.add(box(0.05, 0.05, 0.045, trim, x, top + 0.17, fz - 0.02));
    }
    // hoist beam
    c.g.add(box(0.012, 0.012, 0.07, k.std("#3a2a1e"), x, top + 0.08, fz + 0.03));
    // door with stoop
    c.g.add(box(0.07, 0.11, 0.01, k.std(pick(c, ["#21402f", "#1d2b44", "#4a1f1f"], 40 + i)), x, TOP, fz + 0.005));
    c.g.add(box(0.11, 0.025, 0.06, k.std("#a9a49b"), x, TOP, fz + 0.03));
    c.g.add(box(0.02, 0.02, 0.012, k.glow("#ffcf8a", 2.2), x + 0.05, TOP + 0.09, fz + 0.012));
  }
  // bikes and a planter along the front
  for (let i = 0; i < 2; i++) {
    const bx = -0.3 + i * 0.5;
    const bike = new THREE.Group();
    const metal = k.std(pick(c, ["#1b1b1f", "#8a4a44", "#4a6178"], 50 + i), { metal: 0.5, rough: 0.4 });
    for (const dx of [-0.035, 0.035]) {
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.004, 4, 10), metal);
      wheel.position.set(dx, 0.024, 0);
      bike.add(wheel);
    }
    bike.add(box(0.07, 0.005, 0.005, metal, 0, 0.035, 0));
    bike.position.set(bx, TOP, 0.42);
    c.g.add(bike);
  }
  c.g.add(decal(0.5, 0.3, k.pool("#ffb35a", 0.3), 0, TOP + 0.01, 0.38));
}

function apartments(c: TileCtx) {
  const k = c.kit;
  const floors = 5 + Math.floor(c.r(1) * 3);
  const fh = 0.14;
  const wall = pick(c, ["#e8dcc6", "#d6e0e6", "#e0c4ae", "#cfd6c8", "#eeeeea"], 2);
  const w = 0.78;
  const d = 0.66;
  const top = body(c, { w, d, floors, floorH: fh, cols: 5, style: c.r(3) > 0.5 ? "plaster" : "concrete", wall, z: -0.05 });
  const slab = k.std("#f2f2f0");
  const rail = k.std("#bfe8ff", { opacity: 0.35, rough: 0.05, metal: 0.2 });
  for (let f = 1; f < floors; f++) {
    const y = TOP + f * fh;
    c.g.add(box(w * 0.86, 0.018, 0.1, slab, 0, y, -0.05 + d / 2 + 0.05));
    c.g.add(box(w * 0.86, 0.05, 0.006, rail, 0, y + 0.018, -0.05 + d / 2 + 0.1));
    c.g.add(box(0.1, 0.018, d * 0.8, slab, w / 2 + 0.05, y, -0.05));
    c.g.add(box(0.006, 0.05, d * 0.8, rail, w / 2 + 0.1, y + 0.018, -0.05));
    // a plant here and there
    if (c.r(10 + f) > 0.6) c.g.add(sphere(0.022, k.std("#4c8f3e", { flat: true }), (c.r(20 + f) - 0.5) * 0.6, y + 0.04, -0.05 + d / 2 + 0.07, 0));
  }
  rooftop(c, w, d, top, 0, -0.05, 3);
  // entrance canopy with light
  c.g.add(box(0.22, 0.015, 0.12, k.std("#3a3d44", { metal: 0.4 }), -0.2, TOP + 0.13, -0.05 + d / 2 + 0.06));
  c.g.add(box(0.12, 0.006, 0.02, k.glow("#fff0d0", 2.5), -0.2, TOP + 0.123, -0.05 + d / 2 + 0.06));
  c.g.add(decal(0.45, 0.35, k.pool("#ffe0a8", 0.45), -0.2, TOP + 0.01, 0.4));
  bush(c, 0.25, 0.42, 0.8);
  bush(c, 0.38, 0.4, 0.7);
}

function residentialTower(c: TileCtx) {
  const k = c.kit;
  const podium = body(c, { w: 0.88, d: 0.84, floors: 1, floorH: 0.16, cols: 6, style: "concrete", wall: "#cfd3d8", shopFront: true, accent: "#ffe2b0" });
  const floors = 12 + Math.floor(c.r(1) * 5);
  const fh = 0.13;
  const w = 0.6;
  const top = body(c, { w, d: w, floors, floorH: fh, cols: 4, style: "plaster", wall: pick(c, ["#e6e9ee", "#ece4d8", "#dfe7e2"], 2), y: podium });
  const slab = k.std("#ffffff", { rough: 0.6 });
  const glass = k.std("#a8dcff", { opacity: 0.3, rough: 0.05, metal: 0.3 });
  for (let f = 1; f < floors; f += 2) {
    const y = podium + f * fh;
    c.g.add(box(w + 0.06, 0.015, w + 0.06, slab, 0, y, 0));
    c.g.add(box(w + 0.06, 0.045, w + 0.06, glass, 0, y + 0.015, 0));
  }
  // roof garden and pavilion
  c.g.add(box(w - 0.06, 0.03, w - 0.06, k.std("#4f8f3c", { rough: 1 }), 0, top, 0));
  tree(c, -0.12, -0.1, 0.5, "round").position.y = top + 0.03;
  tree(c, 0.14, 0.12, 0.45, "round").position.y = top + 0.03;
  c.g.add(box(0.16, 0.08, 0.12, k.std("#bfe8ff", { opacity: 0.45, rough: 0.05, metal: 0.3 }), 0.1, top + 0.03, -0.14));
  c.g.add(cyl(0.006, 0.01, 0.3, k.std("#c0c4ca", { metal: 0.8, rough: 0.2 }), -0.2, top, 0.2, 5));
  beacon(c, -0.2, top + 0.3, 0.2);
  c.g.add(decal(0.9, 0.3, k.pool("#ffe2b0", 0.4), 0, TOP + 0.01, 0.46));
}

function neonTower(c: TileCtx) {
  const k = c.kit;
  const c1 = pick(c, NEON, 1);
  const c2 = pick(c, NEON, 2);
  const podium = body(c, { w: 0.88, d: 0.84, floors: 1, floorH: 0.18, cols: 6, style: "dark", wall: "#111", shopFront: true, accent: c2, night: 1.4 });
  let y = podium;
  const tiers: [number, number][] = [
    [0.7, 10 + Math.floor(c.r(3) * 4)],
    [0.56, 8 + Math.floor(c.r(4) * 4)],
    [0.42, 5 + Math.floor(c.r(5) * 4)],
  ];
  const strip = k.neon(c1, 1.25);
  for (const [w, floors] of tiers) {
    const top = body(c, { w, d: w, floors, floorH: 0.12, cols: 4, style: "dark", wall: "#0d0d18", accent: c1, y });
    const h = top - y;
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) c.g.add(box(0.014, h, 0.014, strip, (sx * w) / 2, y, (sz * w) / 2));
    c.g.add(box(w + 0.02, 0.012, w + 0.02, k.neon(c2, 1.1), 0, top - 0.006, 0));
    y = top;
  }
  // LED screen on the front of the lowest tier, a vertical sign on the side.
  const led = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.42), ledMaterial(c.u, c1, c2, c.r(6)));
  c.owned.push(led.material as THREE.Material);
  led.position.set(0, podium + 0.5, 0.351 + 0.001);
  c.g.add(led);
  const s = sign(c, pick(c, JP, 7).slice(0, 4), c2, "#07020f", true, Math.min(1.2, (y - podium) * 0.45));
  s.rotation.y = Math.PI / 2;
  s.position.set(0.36, podium + 0.75, 0.1);
  c.g.add(s);
  // crown and spire
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.012, 6, 28), k.neon(c1, 1.4));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = y + 0.06;
  c.g.add(ring);
  c.g.add(cyl(0.004, 0.02, 0.45, k.std("#d0d4dc", { metal: 0.9, rough: 0.2 }), 0, y, 0, 6));
  beacon(c, 0, y + 0.45, 0);
  c.g.add(decal(1, 0.5, k.pool(c2, 0.7), 0, TOP + 0.01, 0.48));
  c.g.add(decal(0.5, 1, k.pool(c1, 0.6), 0.48, TOP + 0.01, 0));
}

// ─── Shops ──────────────────────────────────────────────────────────────────────────────────────────────────────

function marketStalls(c: TileCtx) {
  const k = c.kit;
  const wood = k.std("#8a5a34");
  for (let i = 0; i < 2; i++) {
    const x = -0.22 + i * 0.44;
    const z = i ? 0.1 : -0.15;
    c.g.add(box(0.34, 0.12, 0.2, wood, x, TOP, z));
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) c.g.add(box(0.012, 0.3, 0.012, wood, x + sx * 0.16, TOP, z + sz * 0.1));
    const [a, b] = i ? ["#4f6f8f", "#ece5d6"] : ["#a8534a", "#ece5d6"];
    const awning = box(0.42, 0.02, 0.3, k.std("#ffffff", { map: stripesTexture(a, b) }), x, TOP + 0.3, z + 0.02);
    awning.rotation.x = 0.18;
    c.g.add(awning);
    const produce = ["#d0823e", "#b04a44", "#8aa25a", "#d9b85a", "#7a5a8a"];
    for (let j = 0; j < 5; j++) {
      c.g.add(box(0.055, 0.03, 0.08, k.std("#b88a5a"), x - 0.13 + j * 0.065, TOP + 0.12, z));
      for (let q = 0; q < 3; q++) c.g.add(sphere(0.013, k.std(produce[(j + i) % produce.length], { rough: 0.5 }), x - 0.14 + j * 0.065 + q * 0.012, TOP + 0.158, z - 0.015 + q * 0.015, 0));
    }
    c.g.add(sphere(0.02, k.glow("#ffcf70", 2.5), x, TOP + 0.27, z + 0.12, 1));
    c.g.add(decal(0.4, 0.4, k.pool("#ffb35a", 0.45), x, TOP + 0.01, z + 0.2));
  }
  // barrels and a crate stack
  c.g.add(cyl(0.04, 0.04, 0.08, k.std("#6b4a2f"), 0.36, TOP, -0.35, 10));
  c.g.add(cyl(0.04, 0.04, 0.08, k.std("#6b4a2f"), 0.28, TOP, -0.38, 10));
  c.g.add(box(0.08, 0.08, 0.08, k.std("#a57a4c"), -0.38, TOP, 0.36));
  c.g.add(box(0.07, 0.07, 0.07, k.std("#a57a4c"), -0.37, TOP + 0.08, 0.35));
}

function cornerShop(c: TileCtx) {
  const k = c.kit;
  const wall = pick(c, ["#f1e3c8", "#e9d5c0", "#dfe6ea", "#f3e9dc"], 1);
  const accent = "#ffd08a";
  const top = body(c, { w: 0.8, d: 0.62, floors: 3, floorH: 0.14, cols: 5, style: "plaster", wall, shopFront: true, accent, z: -0.1 });
  pitchedRoof(c, 0.8, 0.62, 0.2, top, "#4f5560", k.std(wall), 0, -0.1);
  const [a, b] = pick(c, [["#3f6b55", "#ece5d6"], ["#a8534a", "#ece5d6"], ["#4a5f80", "#ece5d6"]] as const, 2);
  const stripes = k.std("#ffffff", { map: stripesTexture(a, b) });
  const awning = box(0.8, 0.018, 0.16, stripes, 0, TOP + 0.13, 0.27);
  awning.rotation.x = 0.3;
  c.g.add(awning);
  const s = sign(c, pick(c, DUTCH_SHOPS, 3), "#fff3d6", a, false, 0.07);
  s.position.set(0, TOP + 0.19, 0.212);
  c.g.add(s);
  // café tables out front
  for (const tx of [-0.25, 0.05, 0.3]) {
    c.g.add(cyl(0.035, 0.035, 0.008, k.std("#f4f1ea"), tx, TOP + 0.05, 0.4, 10));
    c.g.add(cyl(0.005, 0.005, 0.05, k.std("#2a2a2e"), tx, TOP, 0.4, 5));
    c.g.add(box(0.025, 0.03, 0.025, k.std("#2a2a2e"), tx - 0.05, TOP, 0.4));
  }
  c.g.add(decal(0.9, 0.35, k.pool("#ffc070", 0.55), 0, TOP + 0.01, 0.35));
  tree(c, 0.42, 0.42, 0.45, "round");
}

function departmentStore(c: TileCtx) {
  const k = c.kit;
  const floors = 4 + Math.floor(c.r(1) * 2);
  const top = body(c, { w: 0.86, d: 0.8, floors, floorH: 0.16, cols: 6, style: "ribbon", wall: pick(c, ["#d9d4cb", "#c9ccd2", "#e3d9c6"], 2), shopFront: true, accent: "#fff1cc" });
  rooftop(c, 0.86, 0.8, top, 0, 0, 2);
  // rooftop billboard
  const frame = k.std("#3a3d44", { metal: 0.5 });
  c.g.add(box(0.01, 0.14, 0.01, frame, -0.2, top, 0.1));
  c.g.add(box(0.01, 0.14, 0.01, frame, 0.2, top, 0.1));
  const s = sign(c, pick(c, ["MEGA", "STORE", "HEMA", "STAD"], 3), "#f4efe6", "#9e4a42", false, 0.14);
  s.position.set(0, top + 0.12, 0.11);
  c.g.add(s);
  // entrance canopy and flags
  c.g.add(box(0.4, 0.015, 0.12, k.std("#2a2c33", { metal: 0.6, rough: 0.3 }), 0, TOP + 0.15, 0.46));
  c.g.add(box(0.3, 0.006, 0.03, k.glow("#fff4dc", 2.5), 0, TOP + 0.143, 0.46));
  for (const fx of [-0.38, 0.38]) {
    c.g.add(cyl(0.004, 0.004, 0.35, k.std("#d0d0d0", { metal: 0.8 }), fx, TOP, 0.46, 5));
    c.g.add(box(0.008, 0.06, 0.09, k.std(pick(c, ["#a8534a", "#4f6f8f", "#c9a25a"], fx > 0 ? 5 : 6)), fx, TOP + 0.27, 0.5));
  }
  c.g.add(decal(1, 0.4, k.pool("#fff1cc", 0.55), 0, TOP + 0.01, 0.46));
}

function mall(c: TileCtx) {
  const k = c.kit;
  const low = body(c, { w: 0.92, d: 0.86, floors: 2, floorH: 0.16, cols: 6, style: "ribbon", wall: "#e2e4e8", shopFront: true, accent: "#fff1cc" });
  const top = body(c, { w: 0.66, d: 0.6, floors: 2, floorH: 0.14, cols: 4, style: "glass", wall: "#fff", y: low, z: -0.05 });
  // glass atrium dome
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), k.std("#bfe8ff", { opacity: 0.45, rough: 0.05, metal: 0.4 }));
  dome.position.set(0, top, -0.05);
  c.g.add(dome);
  c.g.add(sphere(0.06, k.glow("#fff4dc", 1.5), 0, top, -0.05, 1));
  // LED wall on the side
  const led = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.24), ledMaterial(c.u, "#6cc4d8", "#d07aa8", c.r(4)));
  c.owned.push(led.material as THREE.Material);
  led.rotation.y = Math.PI / 2;
  led.position.set(0.461, TOP + 0.18, 0);
  c.g.add(led);
  tree(c, -0.4, 0.47, 0.5, "palm");
  tree(c, 0.4, 0.47, 0.5, "palm");
  c.g.add(decal(1, 0.4, k.pool("#fff1cc", 0.5), 0, TOP + 0.01, 0.47));
  c.g.add(decal(0.4, 0.9, k.pool("#22e7ff", 0.5), 0.47, TOP + 0.01, 0));
}

function neonArcade(c: TileCtx) {
  const k = c.kit;
  const c1 = pick(c, NEON, 1);
  const c2 = pick(c, NEON, 2);
  const top = body(c, { w: 0.84, d: 0.8, floors: 5, floorH: 0.17, cols: 5, style: "dark", wall: "#111", shopFront: true, accent: c1, night: 1.3 });
  // a wall of signs
  const signs: [number, number, number, number][] = [
    [0.43, TOP + 0.55, 0.25, Math.PI / 2],
    [0.43, TOP + 0.5, -0.2, Math.PI / 2],
    [-0.25, TOP + 0.55, 0.41, 0],
    [0.15, TOP + 0.62, 0.41, 0],
  ];
  signs.forEach(([x, y, z, rot], i) => {
    const s = sign(c, pick(c, JP, 10 + i).slice(0, 3), NEON[(i * 2 + Math.floor(c.r(3) * 6)) % NEON.length], "#07020f", true, 0.42);
    s.position.set(x, y, z);
    s.rotation.y = rot;
    c.g.add(s);
  });
  const led = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.26), ledMaterial(c.u, c1, c2, c.r(5)));
  c.owned.push(led.material as THREE.Material);
  led.position.set(0, top - 0.3, 0.401 + 0.001);
  c.g.add(led);
  // paper lanterns across the front
  for (let i = 0; i < 7; i++) c.g.add(sphere(0.022, k.glow(i % 2 ? "#d0624f" : "#dca45a", 2.0, true), -0.36 + i * 0.12, TOP + 0.22, 0.44, 1));
  c.g.add(box(0.84, 0.004, 0.004, k.std("#222"), 0, TOP + 0.24, 0.44));
  // vending machines
  for (const vx of [0.25, 0.37]) {
    c.g.add(box(0.1, 0.18, 0.07, k.std("#f2f2f6", { rough: 0.35 }), vx, TOP, 0.47));
    c.g.add(box(0.08, 0.1, 0.004, k.glow(vx > 0.3 ? "#a6dbe8" : "#e8d6a8", 1.8, true), vx, TOP + 0.06, 0.507));
  }
  c.g.add(cyl(0.006, 0.02, 0.3, k.std("#d0d4dc", { metal: 0.9, rough: 0.2 }), 0, top, 0, 6));
  beacon(c, 0, top + 0.3, 0);
  c.g.add(decal(1, 0.45, k.pool(c1, 0.75), 0, TOP + 0.01, 0.47));
  c.g.add(decal(0.45, 1, k.pool(c2, 0.7), 0.47, TOP + 0.01, 0));
}

// ─── Offices ────────────────────────────────────────────────────────────────────────────────────────────────────

function workshop(c: TileCtx) {
  const k = c.kit;
  const brick = k.std("#ffffff", { map: brickTexture("#8a4232") });
  const w = 0.72;
  const d = 0.56;
  const h = 0.26;
  c.g.add(box(w, h, d, brick, 0, TOP, -0.1));
  // sawtooth roof
  for (let i = 0; i < 3; i++) {
    const x = -w / 2 + (w / 3) * (i + 0.5);
    const g = gable(w / 3, 0.12, d, k.std("#ffffff", { map: roofTilesTexture("#4f545c") }), x, TOP + h, -0.1, 0.005);
    c.g.add(g);
    c.g.add(box(0.008, 0.07, d - 0.02, k.glow("#ffe2a8", 1.4), x + w / 6 - 0.03, TOP + h + 0.01, -0.1));
  }
  // big door, windows
  c.g.add(box(0.22, 0.18, 0.01, k.std("#5d636b", { metal: 0.6, rough: 0.5 }), -0.15, TOP, -0.1 + d / 2 + 0.005));
  for (let i = 0; i < 6; i++) c.g.add(box(0.21, 0.004, 0.012, k.std("#3e434a"), -0.15, TOP + 0.02 + i * 0.03, -0.1 + d / 2 + 0.006));
  c.g.add(box(0.12, 0.08, 0.01, k.glow("#ffd38a", 1.6), 0.18, TOP + 0.08, -0.1 + d / 2 + 0.005));
  // tall chimney with smoke
  c.g.add(cyl(0.035, 0.05, 0.62, brick, 0.28, TOP, -0.3, 10));
  c.chimneys.push(new THREE.Vector3(0.28, TOP + 0.66, -0.3));
  // yard
  for (let i = 0; i < 3; i++) c.g.add(box(0.07, 0.07, 0.07, k.std("#a57a4c"), 0.2 + (i % 2) * 0.08, TOP + Math.floor(i / 2) * 0.07, 0.36));
  car(c, -0.2, 0.36, 0, "#b08d5a");
  c.g.add(decal(0.6, 0.35, k.pool("#ffd38a", 0.4), 0, TOP + 0.01, 0.3));
}

function office(c: TileCtx) {
  const k = c.kit;
  const floors = 4 + Math.floor(c.r(1) * 2);
  const top = body(c, { w: 0.8, d: 0.7, floors, floorH: 0.15, cols: 5, style: "ribbon", wall: pick(c, ["#d8d4cc", "#cfd4da", "#e0d6c8"], 2), warm: false, z: -0.06 });
  rooftop(c, 0.8, 0.7, top, 0, -0.06, 4);
  c.g.add(box(0.3, 0.015, 0.14, k.std("#2a2c33", { metal: 0.6, rough: 0.3 }), 0, TOP + 0.14, 0.36));
  c.g.add(box(0.22, 0.006, 0.03, k.glow("#eaf6ff", 2.5), 0, TOP + 0.133, 0.36));
  for (const [fx, color] of [[-0.35, "#a8534a"], [-0.28, "#4f6f8f"]] as const) {
    c.g.add(cyl(0.004, 0.004, 0.4, k.std("#d0d0d0", { metal: 0.8 }), fx, TOP, 0.44, 5));
    c.g.add(box(0.008, 0.05, 0.08, k.std(color), fx, TOP + 0.33, 0.48));
  }
  bush(c, 0.3, 0.44, 0.8);
  bush(c, 0.4, 0.42, 0.7);
  c.g.add(decal(0.6, 0.35, k.pool("#eaf6ff", 0.4), 0, TOP + 0.01, 0.42));
}

function businessCenter(c: TileCtx) {
  const k = c.kit;
  const floors = 7 + Math.floor(c.r(1) * 3);
  const low = body(c, { w: 0.82, d: 0.78, floors, floorH: 0.14, cols: 5, style: "glass", wall: "#fff", warm: false });
  const top = body(c, { w: 0.6, d: 0.56, floors: 2, floorH: 0.14, cols: 4, style: "glass", wall: "#fff", warm: false, y: low });
  rooftop(c, 0.82, 0.78, low, 0, 0, 5);
  c.g.add(box(0.36, 0.05, 0.01, k.glow("#a6dbe8", 1.8, true), 0, top - 0.09, 0.281));
  c.g.add(cyl(0.006, 0.01, 0.22, k.std("#c0c4ca", { metal: 0.8, rough: 0.2 }), 0.2, top, -0.15, 5));
  beacon(c, 0.2, top + 0.22, -0.15);
  c.g.add(decal(1, 0.35, k.pool("#cfeaff", 0.45), 0, TOP + 0.01, 0.46));
}

function skyscraper(c: TileCtx) {
  const k = c.kit;
  let y = TOP;
  const tiers: [number, number][] = [
    [0.74, 10 + Math.floor(c.r(1) * 3)],
    [0.6, 8 + Math.floor(c.r(2) * 3)],
    [0.46, 5 + Math.floor(c.r(3) * 3)],
  ];
  const fin = k.std("#e8ecf2", { metal: 0.6, rough: 0.25 });
  for (const [w, floors] of tiers) {
    const top = body(c, { w, d: w, floors, floorH: 0.13, cols: 4, style: "glass", wall: "#fff", warm: false, y });
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) c.g.add(box(0.02, top - y, 0.02, fin, (sx * w) / 2, y, (sz * w) / 2));
    c.g.add(box(w + 0.03, 0.02, w + 0.03, fin, 0, top - 0.01, 0));
    y = top;
  }
  // helipad with landing lights
  c.g.add(cyl(0.17, 0.17, 0.02, k.std("#3a3d44"), 0, y, 0, 24));
  c.g.add(box(0.02, 0.003, 0.1, k.std("#f2f2f2"), -0.03, y + 0.02, 0));
  c.g.add(box(0.02, 0.003, 0.1, k.std("#f2f2f2"), 0.03, y + 0.02, 0));
  c.g.add(box(0.06, 0.003, 0.02, k.std("#f2f2f2"), 0, y + 0.02, 0));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    c.g.add(box(0.012, 0.008, 0.012, k.glow("#8fd6b0", 2.0, true), Math.cos(a) * 0.15, y + 0.02, Math.sin(a) * 0.15));
  }
  c.g.add(cyl(0.004, 0.012, 0.35, k.std("#d0d4dc", { metal: 0.9 }), 0.2, y, 0.2, 5));
  beacon(c, 0.2, y + 0.35, 0.2);
  beacon(c, -0.2, y, -0.2);
  c.g.add(decal(1, 0.4, k.pool("#cfeaff", 0.45), 0, TOP + 0.01, 0.46));
}

/** A twisting tower: every floor turned a little, neon bands, and search lights sweeping the sky. */
function megacorp(c: TileCtx) {
  const k = c.kit;
  const c1 = pick(c, NEON, 1);
  const floors = 26 + Math.floor(c.r(2) * 6);
  const core = k.std("#0f1220", { metal: 0.8, rough: 0.15 });
  const windows = k.glow("#7fd8ff", 0.75);
  const band = k.neon(c1, 1.25);
  const fh = 0.1;
  for (let i = 0; i < floors; i++) {
    const turn = (i / floors) * (Math.PI / 2);
    const s = 0.62 - (i / floors) * 0.14;
    const f = new THREE.Group();
    f.add(box(s, fh * 0.45, s, core, 0, 0, 0));
    f.add(box(s - 0.02, fh * 0.55, s - 0.02, i % 4 === 3 ? band : windows, 0, fh * 0.45, 0));
    f.position.y = TOP + i * fh;
    f.rotation.y = turn;
    c.g.add(f);
  }
  const top = TOP + floors * fh;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.016, 6, 32), k.neon(c1, 1.5));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = top + 0.05;
  c.g.add(ring);
  c.g.add(cyl(0.004, 0.03, 0.6, k.std("#d0d4dc", { metal: 0.9, rough: 0.15 }), 0, top, 0, 6));
  beacon(c, 0, top + 0.6, 0);
  // search lights
  const beams = new THREE.Group();
  const mat = beamMaterial(c.u, c1);
  c.owned.push(mat);
  for (const side of [1, -1]) {
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.03, 7, 16, 1, true), mat);
    cone.geometry.translate(0, 3.5, 0);
    cone.rotation.z = side * 0.35;
    beams.add(cone);
  }
  beams.position.y = top;
  c.g.add(beams);
  live(c, beams, "spin", 0.25);
  c.g.add(decal(1, 1, k.pool(c1, 0.6), 0, TOP + 0.01, 0));
}

// ─── Parks ──────────────────────────────────────────────────────────────────────────────────────────────────────

function water(c: TileCtx) {
  return c.kit.std("#3a8fb8", { rough: 0.05, metal: 0.3, env: 1.5 });
}

function garden(c: TileCtx) {
  const path = c.kit.std("#ffffff", { map: pavingTexture("#cfc6b4") });
  c.g.add(box(0.14, 0.008, 1, path, 0, TOP, 0));
  c.g.add(box(1, 0.008, 0.14, path, 0, TOP, 0));
  tree(c, -0.27, -0.27, 0.95, "round");
  tree(c, 0.28, -0.25, 0.9, "pine");
  tree(c, -0.28, 0.28, 0.8, "round");
  flowers(c, 0.27, 0.27, 0.26, 0.2, 3);
  bench(c, 0.16, 0.12, Math.PI);
  bush(c, -0.12, 0.38);
  bush(c, 0.4, -0.08, 0.8);
}

function fountainPark(c: TileCtx) {
  const k = c.kit;
  const stone = k.std("#cfcabf", { rough: 0.7 });
  c.g.add(cyl(0.26, 0.27, 0.05, stone, 0, TOP, 0, 24));
  c.g.add(cyl(0.23, 0.23, 0.052, water(c), 0, TOP + 0.002, 0, 24));
  c.g.add(cyl(0.04, 0.06, 0.12, stone, 0, TOP, 0, 10));
  c.g.add(cyl(0.09, 0.07, 0.02, stone, 0, TOP + 0.12, 0, 14));
  const jet = cyl(0.008, 0.03, 0.12, k.std("#d8f3ff", { opacity: 0.6, rough: 0.05 }), 0, TOP + 0.14, 0, 8);
  c.g.add(live(c, jet, "bob", 2.2));
  c.g.add(cyl(0.22, 0.22, 0.003, k.glow("#6ec6ff", 0.6), 0, TOP + 0.054, 0, 24));
  tree(c, -0.36, -0.36, 0.9);
  tree(c, 0.36, -0.34, 0.85, "pine");
  bench(c, -0.35, 0.3, Math.PI / 4);
  bench(c, 0.35, 0.3, -Math.PI / 4);
  lamp(c, 0.42, 0.0);
  flowers(c, -0.4, 0.05, 0.12, 0.25, 7);
}

function plaza(c: TileCtx) {
  const k = c.kit;
  groundPlate(c, "plaza");
  const bronze = k.std("#8a6a3a", { metal: 0.85, rough: 0.35 });
  c.g.add(box(0.16, 0.12, 0.16, k.std("#d9d4cb"), 0, TOP, 0));
  c.g.add(cyl(0.03, 0.035, 0.14, bronze, 0, TOP + 0.12, 0, 8));
  c.g.add(sphere(0.03, bronze, 0, TOP + 0.29, 0, 1));
  c.g.add(box(0.12, 0.015, 0.02, bronze, 0.04, TOP + 0.22, 0));
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    c.g.add(box(0.14, 0.06, 0.14, k.std("#b9b2a5"), sx * 0.3, TOP, sz * 0.3));
    tree(c, sx * 0.3, sz * 0.3, 0.75).position.y = TOP + 0.06;
  }
  lamp(c, 0, 0.42, "#fff0d0");
  lamp(c, 0, -0.42, "#fff0d0");
  bench(c, 0.25, 0, Math.PI / 2);
  bench(c, -0.25, 0, -Math.PI / 2);
}

function zenGarden(c: TileCtx) {
  const k = c.kit;
  c.g.add(cyl(0.3, 0.3, 0.01, k.std("#6a5a44", { rough: 1 }), -0.05, TOP, -0.05, 20));
  c.g.add(cyl(0.28, 0.28, 0.012, water(c), -0.05, TOP + 0.001, -0.05, 20));
  // arched bridge
  const wood = k.std("#a5452e", { rough: 0.7 });
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    c.g.add(box(0.08, 0.012, 0.09, wood, -0.33 + t * 0.56, TOP + 0.02 + Math.sin(t * Math.PI) * 0.06, -0.05));
  }
  tree(c, 0.32, -0.32, 0.9, "blossom");
  tree(c, -0.34, 0.32, 0.8, "blossom");
  tree(c, 0.34, 0.3, 0.7, "pine");
  for (const [lx, lz] of [[0.25, 0.05], [-0.2, -0.38]]) {
    c.g.add(box(0.05, 0.08, 0.05, k.std("#a9a49b"), lx, TOP, lz));
    c.g.add(box(0.035, 0.03, 0.035, k.glow("#ffd38a", 2), lx, TOP + 0.08, lz));
    c.g.add(box(0.07, 0.015, 0.07, k.std("#8e897f"), lx, TOP + 0.11, lz));
    c.g.add(decal(0.3, 0.3, k.pool("#ffb35a", 0.4), lx, TOP + 0.01, lz));
  }
  for (let i = 0; i < 4; i++) c.g.add(sphere(0.03, k.std("#8e8f94", { flat: true }), -0.3 + c.r(i) * 0.5, TOP + 0.01, 0.25 + c.r(i + 5) * 0.15, 0));
}

function neonGarden(c: TileCtx) {
  const k = c.kit;
  c.g.add(cyl(0.3, 0.3, 0.012, k.std("#0b1020", { rough: 0.1, metal: 0.4 }), 0, TOP, 0.05, 24));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.008, 4, 40), k.neon("#6cc4d8", 1.2));
  rim.rotation.x = Math.PI / 2;
  rim.position.set(0, TOP + 0.012, 0.05);
  c.g.add(rim);
  // torii gate
  const red = k.std("#a8463e", { rough: 0.5 });
  c.g.add(box(0.03, 0.32, 0.03, red, -0.14, TOP, -0.36));
  c.g.add(box(0.03, 0.32, 0.03, red, 0.14, TOP, -0.36));
  c.g.add(box(0.4, 0.03, 0.05, red, 0, TOP + 0.32, -0.36));
  c.g.add(box(0.34, 0.02, 0.03, red, 0, TOP + 0.25, -0.36));
  c.g.add(box(0.42, 0.006, 0.006, k.neon("#e0709e", 1.2), 0, TOP + 0.355, -0.33));
  tree(c, -0.34, 0.3, 0.9, "neon");
  tree(c, 0.35, 0.28, 0.85, "neon");
  tree(c, 0.36, -0.3, 0.7, "neon");
  for (let i = 0; i < 4; i++) {
    const l = sphere(0.025, k.glow(i % 2 ? "#d07aa8" : "#6cc4d8", 2.0, true), -0.15 + i * 0.1, TOP + 0.08, 0.05 + (i % 2) * 0.1, 1);
    c.g.add(live(c, l, "bob", 0.8 + i * 0.2, i));
  }
}

// ─── Dispatch ───────────────────────────────────────────────────────────────────────────────────────────────────

export function building(c: TileCtx, kind: "house" | "shop" | "office" | "park", level: number) {
  const l = Math.max(1, Math.min(5, level));
  if (kind === "park") {
    if (l === 3) return plaza(c);
    groundPlate(c, c.era >= 5 && l >= 5 ? "dark" : "grass");
    return [garden, fountainPark, plaza, zenGarden, neonGarden][l - 1](c);
  }
  groundPlate(c, c.era <= 2 ? "grass" : "paving");
  const table = {
    house: [cottage, canalHouses, apartments, residentialTower, neonTower],
    shop: [marketStalls, cornerShop, departmentStore, mall, neonArcade],
    office: [workshop, office, businessCenter, skyscraper, megacorp],
  }[kind];
  table[l - 1](c);
}
