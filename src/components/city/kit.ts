/**
 * Building blocks for the city: a material cache (so tiles can share materials and be merged), simple shapes,
 * and `bake`, which merges all static parts of a tile into one mesh per material to keep draw calls low.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Uniforms } from "./fx";
import { glowTexture } from "./textures";

type StdOptions = {
  rough?: number;
  metal?: number;
  map?: THREE.Texture | null;
  flat?: boolean;
  opacity?: number;
  env?: number;
  side?: THREE.Side;
};

export type NightGlow = { material: THREE.MeshStandardMaterial; base: number; always?: boolean };
export type Pool = { material: THREE.MeshBasicMaterial; base: number; rainBoost: number };
export type Wet = { material: THREE.MeshStandardMaterial; rough: number; metal: number };

export class Kit {
  private mats = new Map<string, THREE.Material>();
  readonly glows: NightGlow[] = [];
  readonly pools: Pool[] = [];
  readonly wet: Wet[] = [];

  constructor(readonly u: Uniforms) {}

  private get<T extends THREE.Material>(key: string, make: () => T): T {
    let m = this.mats.get(key) as T | undefined;
    if (!m) {
      m = make();
      this.mats.set(key, m);
    }
    return m;
  }

  std(color: THREE.ColorRepresentation, o: StdOptions = {}) {
    const key = `std|${new THREE.Color(color).getHexString()}|${o.rough ?? 0.85}|${o.metal ?? 0}|${o.map?.uuid ?? ""}|${o.flat ?? false}|${o.opacity ?? 1}|${o.env ?? 1}|${o.side ?? 0}`;
    return this.get(key, () => {
      const m = new THREE.MeshStandardMaterial({
        color,
        roughness: o.rough ?? 0.85,
        metalness: o.metal ?? 0,
        map: o.map ?? null,
        flatShading: o.flat ?? false,
        transparent: (o.opacity ?? 1) < 1,
        opacity: o.opacity ?? 1,
        envMapIntensity: o.env ?? 1,
        side: o.side ?? THREE.FrontSide,
      });
      if ((o.opacity ?? 1) < 1) m.depthWrite = false;
      return m;
    });
  }

  /** A surface that gets wet and shiny in the rain (roads, plazas). */
  wetStd(color: THREE.ColorRepresentation, map: THREE.Texture, rough = 0.9, metal = 0) {
    const key = `wet|${new THREE.Color(color).getHexString()}|${map.uuid}|${rough}|${metal}`;
    return this.get(key, () => {
      const m = new THREE.MeshStandardMaterial({ color, map, roughness: rough, metalness: metal });
      this.wet.push({ material: m, rough, metal });
      return m;
    });
  }

  /** Lights up at night: windows, lamp heads. `always`: also a little by day (neon). */
  glow(color: THREE.ColorRepresentation, base = 2, always = false) {
    const key = `glow|${new THREE.Color(color).getHexString()}|${base}|${always}`;
    return this.get(key, () => {
      const m = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: base, roughness: 0.5 });
      m.userData.noShadow = true;
      this.glows.push({ material: m, base, always });
      return m;
    });
  }

  /** Flat bright colour: neon tubes, LED dots. */
  neon(color: THREE.ColorRepresentation, k = 1.2) {
    const key = `neon|${new THREE.Color(color).getHexString()}|${k}`;
    return this.get(key, () => {
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k) });
      m.userData.noShadow = true;
      return m;
    });
  }

  /** A soft pool of light on the ground (under lamps, signs, headlights). Shown at night, bigger in the rain. */
  pool(color: THREE.ColorRepresentation, base = 0.5) {
    const key = `pool|${new THREE.Color(color).getHexString()}|${base}`;
    return this.get(key, () => {
      const m = new THREE.MeshBasicMaterial({
        map: glowTexture(),
        color,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      m.userData.noShadow = true;
      this.pools.push({ material: m, base, rainBoost: 0.8 });
      return m;
    });
  }

  basic(key: string, make: () => THREE.Material) {
    return this.get(key, make);
  }

  dispose() {
    for (const m of this.mats.values()) m.dispose();
    this.mats.clear();
  }
}

// ─── Shapes ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** A box standing on y (its bottom at y). */
export function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y + h / 2, z);
  return mesh;
}

export function cyl(rTop: number, rBottom: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, seg = 10) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), m);
  mesh.position.set(x, y + h / 2, z);
  return mesh;
}

export function sphere(r: number, m: THREE.Material, x = 0, y = 0, z = 0, detail = 1) {
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(r, detail), m);
  mesh.position.set(x, y, z);
  return mesh;
}

/** A gable roof: a triangular prism `w` wide, `d` deep, ridge along z, standing on y. */
export function gable(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0, overhang = 0.05) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 - overhang, 0);
  s.lineTo(w / 2 + overhang, 0);
  s.lineTo(0, h);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: d + overhang * 2, bevelEnabled: false });
  geo.translate(0, 0, -(d + overhang * 2) / 2);
  // ExtrudeGeometry UVs are in shape units; scale them so roof textures tile sensibly.
  const uv = geo.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 2);
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  return mesh;
}

/** A flat quad lying on the ground (for light pools, markings). */
export function decal(w: number, d: number, m: THREE.Material, x = 0, y = 0.07, z = 0) {
  const geo = new THREE.PlaneGeometry(w, d);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  return mesh;
}

export function plane(w: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, rotY = 0) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  mesh.position.set(x, y + h / 2, z);
  mesh.rotation.y = rotY;
  return mesh;
}

// ─── Baking ─────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Merges every static single-material mesh under `group` into one mesh per material. Meshes with
 * `userData.live` (animated) or a material array are left alone. Call with the group at the origin.
 */
export function bake(group: THREE.Group) {
  group.updateMatrixWorld(true);
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const remove: THREE.Mesh[] = [];
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || Array.isArray(o.material)) return;
    let live = false;
    for (let p: THREE.Object3D | null = o; p && p !== group; p = p.parent) if (p.userData.live) live = true;
    if (live) return;
    const src = o.geometry as THREE.BufferGeometry;
    const geo = src.index ? src.toNonIndexed() : src.clone();
    for (const name of Object.keys(geo.attributes)) if (!["position", "normal", "uv"].includes(name)) geo.deleteAttribute(name);
    if (!geo.getAttribute("uv")) geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(geo.getAttribute("position").count * 2), 2));
    geo.applyMatrix4(o.matrixWorld);
    const list = buckets.get(o.material) ?? [];
    list.push(geo);
    buckets.set(o.material, list);
    remove.push(o);
  });
  for (const o of remove) {
    o.parent?.remove(o);
    o.geometry.dispose();
  }
  // Empty sub-groups left behind are harmless; drop them to keep the tree small.
  for (const child of [...group.children]) if (child.type === "Group" && child.children.length === 0 && !child.userData.live) group.remove(child);
  for (const [material, geos] of buckets) {
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    const noShadow = material.userData.noShadow || material.transparent || material instanceof THREE.MeshBasicMaterial || material instanceof THREE.ShaderMaterial;
    mesh.castShadow = !noShadow;
    mesh.receiveShadow = !(material instanceof THREE.MeshBasicMaterial) && !(material instanceof THREE.ShaderMaterial);
    group.add(mesh);
  }
  // Remaining unbaked meshes (facades, animated parts) still need shadows.
  group.traverse((o) => {
    if (o instanceof THREE.Mesh && !o.userData.baked && Array.isArray(o.material)) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
}
