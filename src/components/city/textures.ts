/**
 * Procedural textures, drawn on canvases once and cached: grass, asphalt, paving, bricks, roof tiles,
 * awnings, signs and building facades (a day map plus a night map with the lit windows).
 */
import * as THREE from "three";

export const settings = { anisotropy: 4 };

const cache = new Map<string, THREE.Texture>();

export function rng(seed: number) {
  let a = Math.floor(seed * 2654435761) >>> 0 || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}

function texture(c: HTMLCanvasElement, repeat = 1, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = settings.anisotropy;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  return t;
}

function cached(key: string, make: () => THREE.Texture) {
  let t = cache.get(key);
  if (!t) {
    t = make();
    cache.set(key, t);
  }
  return t;
}

function speckle(g: CanvasRenderingContext2D, w: number, h: number, n: number, colors: string[], size: [number, number], seed: number) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[Math.floor(r() * colors.length)];
    const s = size[0] + r() * (size[1] - size[0]);
    g.fillRect(r() * w, r() * h, s, s);
  }
}

export function grassTexture(tint = "#6f8a55") {
  return cached("grass" + tint, () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = tint;
    g.fillRect(0, 0, 256, 256);
    const r = rng(7);
    for (let i = 0; i < 70; i++) {
      const grad = g.createRadialGradient(0, 0, 0, 0, 0, 30);
      const light = r() > 0.5;
      grad.addColorStop(0, light ? "rgba(170,180,120,0.16)" : "rgba(40,55,35,0.18)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.save();
      g.translate(r() * 256, r() * 256);
      g.fillStyle = grad;
      g.fillRect(-30, -30, 60, 60);
      g.restore();
    }
    for (let i = 0; i < 2600; i++) {
      g.strokeStyle = r() > 0.5 ? "rgba(150,165,105,0.3)" : "rgba(50,70,40,0.3)";
      const x = r() * 256;
      const y = r() * 256;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (r() - 0.5) * 2, y - 2 - r() * 3);
      g.stroke();
    }
    return texture(c);
  });
}

export function asphaltTexture(dark = false) {
  return cached("asphalt" + dark, () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = dark ? "#16151d" : "#34363c";
    g.fillRect(0, 0, 256, 256);
    speckle(g, 256, 256, 5000, dark ? ["#1f1e28", "#0e0d14", "#24232e"] : ["#3f4148", "#2b2d33", "#474950"], [0.8, 2], 3);
    // cracks and patches
    const r = rng(11);
    g.strokeStyle = dark ? "rgba(0,0,0,0.5)" : "rgba(20,20,24,0.5)";
    for (let i = 0; i < 6; i++) {
      g.beginPath();
      let x = r() * 256;
      let y = r() * 256;
      g.moveTo(x, y);
      for (let j = 0; j < 6; j++) {
        x += (r() - 0.5) * 30;
        y += (r() - 0.5) * 30;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    return texture(c);
  });
}

export function dirtTexture() {
  return cached("dirt", () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = "#9a7a52";
    g.fillRect(0, 0, 256, 256);
    speckle(g, 256, 256, 3000, ["#8a6b45", "#ad8d63", "#7a5d3b", "#b59a72"], [1, 3], 5);
    // wheel ruts
    g.fillStyle = "rgba(90,65,40,0.35)";
    g.fillRect(80, 0, 14, 256);
    g.fillRect(162, 0, 14, 256);
    return texture(c);
  });
}

export function pavingTexture(tone = "#a7a9b0") {
  return cached("paving" + tone, () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = tone;
    g.fillRect(0, 0, 256, 256);
    const r = rng(9);
    for (let y = 0; y < 256; y += 32) {
      for (let x = 0; x < 256; x += 32) {
        const v = Math.floor((r() - 0.5) * 22);
        g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 200})`;
        g.fillRect(x + 1, y + 1, 30, 30);
      }
    }
    g.strokeStyle = "rgba(40,40,48,0.45)";
    g.lineWidth = 2;
    for (let i = 0; i <= 256; i += 32) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, 256);
      g.moveTo(0, i);
      g.lineTo(256, i);
      g.stroke();
    }
    speckle(g, 256, 256, 1200, ["rgba(0,0,0,0.12)", "rgba(255,255,255,0.12)"], [1, 2], 2);
    return texture(c);
  });
}

export function roofTilesTexture(color: string) {
  return cached("rooftiles" + color, () => {
    const [c, g] = canvas(128, 128);
    g.fillStyle = color;
    g.fillRect(0, 0, 128, 128);
    for (let row = 0; row < 8; row++) {
      const y = row * 16;
      const grad = g.createLinearGradient(0, y, 0, y + 16);
      grad.addColorStop(0, "rgba(255,255,255,0.12)");
      grad.addColorStop(1, "rgba(0,0,0,0.35)");
      g.fillStyle = grad;
      g.fillRect(0, y, 128, 16);
      g.fillStyle = "rgba(0,0,0,0.35)";
      for (let x = row % 2 ? 8 : 0; x < 128; x += 16) g.fillRect(x, y, 1.5, 16);
    }
    return texture(c);
  });
}

export function brickTexture(color: string) {
  return cached("brick" + color, () => {
    const [c, g] = canvas(128, 128);
    g.fillStyle = "#cbbfae";
    g.fillRect(0, 0, 128, 128);
    const r = rng(color.length * 13);
    const base = new THREE.Color(color);
    for (let row = 0; row < 16; row++) {
      for (let col = -1; col < 8; col++) {
        const tint = base.clone().offsetHSL(0, 0, (r() - 0.5) * 0.08);
        g.fillStyle = `#${tint.getHexString()}`;
        g.fillRect(col * 16 + (row % 2 ? 8 : 0) + 1, row * 8 + 1, 14, 6);
      }
    }
    return texture(c);
  });
}

export function soilTexture() {
  return cached("soil", () => {
    const [c, g] = canvas(64, 256);
    const layers = ["#5f7a48", "#6b4a2f", "#5a3d27", "#6e5a48", "#4b4038", "#3a332e"];
    const stops = [0, 0.05, 0.3, 0.55, 0.78, 1];
    for (let i = 0; i < layers.length - 1; i++) {
      g.fillStyle = layers[i];
      g.fillRect(0, stops[i] * 256, 64, (stops[i + 1] - stops[i]) * 256 + 1);
    }
    speckle(g, 64, 256, 500, ["rgba(0,0,0,0.25)", "rgba(255,255,255,0.08)"], [1, 3], 4);
    const t = texture(c);
    t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

export function stripesTexture(a: string, b: string) {
  return cached("stripes" + a + b, () => {
    const [c, g] = canvas(64, 16);
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? b : a;
      g.fillRect(i * 8, 0, 8, 16);
    }
    return texture(c);
  });
}

/** Soft round light falloff, used for light pools on the ground. */
export function glowTexture() {
  return cached("glow", () => {
    const [c, g] = canvas(128, 128);
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.35, "rgba(255,255,255,0.45)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return texture(c, 1, false);
  });
}

export function signTexture(text: string, fg: string, bg: string, vertical = false) {
  return cached(`sign|${text}|${fg}|${bg}|${vertical}`, () => {
    const chars = [...text];
    const [c, g] = vertical ? canvas(96, 96 * chars.length + 24) : canvas(Math.max(160, chars.length * 46 + 40), 80);
    g.fillStyle = bg;
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = fg;
    g.lineWidth = 4;
    g.strokeRect(5, 5, c.width - 10, c.height - 10);
    g.font = `bold ${vertical ? 62 : 46}px 'Yu Gothic', 'Meiryo', 'Noto Sans CJK JP', 'Segoe UI', sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.shadowColor = fg;
    g.shadowBlur = 12;
    g.fillStyle = fg;
    if (vertical) chars.forEach((ch, i) => g.fillText(ch, 48, 12 + 96 * i + 50));
    else g.fillText(text, c.width / 2, 43);
    const t = texture(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.userData.aspect = c.width / c.height;
    return t;
  });
}

export type FacadeStyle = "plaster" | "brick" | "concrete" | "glass" | "ribbon" | "dark";

/**
 * A facade: windows on a grid of `cols` × `floors`. Returns the day look and a night map where some windows are lit.
 * Not cached: every building gets its own pattern of lit windows.
 */
export function facadeTextures(o: {
  cols: number;
  floors: number;
  style: FacadeStyle;
  wall: string;
  seed: number;
  warm: boolean;
  shopFront?: boolean;
  accent?: string;
}) {
  const cw = 32;
  const ch = 32;
  const w = o.cols * cw;
  const h = Math.min(2048, o.floors * ch);
  const [c, g] = canvas(w, h);
  const [e, ge] = canvas(w, h);
  const r = rng(o.seed);
  ge.fillStyle = "#000";
  ge.fillRect(0, 0, w, h);

  // Wall
  if (o.style === "brick") {
    const brick = brickTexture(o.wall).image as HTMLCanvasElement;
    for (let y = 0; y < h; y += 128) for (let x = 0; x < w; x += 128) g.drawImage(brick, x, y, 128, 128);
  } else if (o.style === "glass" || o.style === "dark") {
    const grad = g.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, o.style === "dark" ? "#1b1d2c" : "#7e9bb8");
    grad.addColorStop(0.5, o.style === "dark" ? "#0b0c15" : "#3c5673");
    grad.addColorStop(1, o.style === "dark" ? "#151626" : "#6d8aa8");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  } else {
    g.fillStyle = o.wall;
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, (w * h) / 40, ["rgba(0,0,0,0.05)", "rgba(255,255,255,0.06)"], [1, 3], o.seed + 1);
  }

  const glassGrad = (x: number, y: number, gw: number, gh: number) => {
    const grad = g.createLinearGradient(x, y, x + gw * 0.6, y + gh);
    grad.addColorStop(0, "#a9c3da");
    grad.addColorStop(0.45, "#4d6886");
    grad.addColorStop(1, "#2b3b52");
    return grad;
  };
  const warmLight = () => {
    const t = r();
    return o.warm ? (t > 0.8 ? "#ffe2b0" : t > 0.3 ? "#ffc678" : "#ffb062") : t > 0.7 ? "#e8f6ff" : t > 0.25 ? "#bfe6ff" : "#9fd2ff";
  };

  for (let f = 0; f < o.floors; f++) {
    const y = h - (f + 1) * ch;
    if (y < -ch) break;
    // Floor slab line
    if (o.style !== "brick") {
      g.fillStyle = o.style === "glass" ? "rgba(20,30,45,0.8)" : o.style === "dark" ? "#05050a" : "rgba(0,0,0,0.12)";
      g.fillRect(0, y + ch - 3, w, 3);
    }
    if (o.shopFront && f === 0) {
      // Ground floor shop window over the whole width.
      g.fillStyle = glassGrad(0, y, w, ch);
      g.fillRect(3, y + 6, w - 6, ch - 9);
      g.fillStyle = "rgba(255,255,255,0.5)";
      for (let x = 3; x < w; x += cw) g.fillRect(x, y + 6, 2, ch - 9);
      ge.fillStyle = o.accent ?? "#ffd08a";
      ge.fillRect(3, y + 6, w - 6, ch - 9);
      continue;
    }
    if (o.style === "ribbon") {
      g.fillStyle = glassGrad(0, y, w, ch);
      g.fillRect(0, y + 8, w, 15);
      g.fillStyle = "rgba(230,235,240,0.7)";
      for (let x = 0; x < w; x += 16) g.fillRect(x, y + 8, 1.5, 15);
      for (let col = 0; col < o.cols * 2; col++) {
        if (r() < 0.55) {
          ge.fillStyle = warmLight();
          ge.fillRect(col * 16 + 1, y + 9, 14, 13);
        }
      }
      continue;
    }
    for (let col = 0; col < o.cols; col++) {
      const x = col * cw;
      const lit = r() < (o.style === "dark" ? 0.42 : 0.55);
      if (o.style === "glass" || o.style === "dark") {
        g.strokeStyle = o.style === "dark" ? "rgba(90,100,140,0.35)" : "rgba(220,235,250,0.55)";
        g.lineWidth = 1.5;
        g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 3);
        if (lit) {
          const col2 = o.style === "dark" ? (r() > 0.75 ? (o.accent ?? "#ff4fd8") : r() > 0.5 ? "#5ff3ff" : "#cfe4ff") : warmLight();
          ge.fillStyle = col2;
          ge.globalAlpha = 0.6 + r() * 0.4;
          ge.fillRect(x + 2, y + 2, cw - 4, ch - 7);
          ge.globalAlpha = 1;
          // ceiling lights stripe
          ge.fillStyle = "rgba(255,255,255,0.5)";
          ge.fillRect(x + 2, y + 2, cw - 4, 2);
        }
        continue;
      }
      // Punched window with frame, glass, cross bars and a sill.
      const wx = x + 8;
      const wy = y + 6;
      const ww = 16;
      const wh = 19;
      g.fillStyle = o.style === "brick" ? "#efe6d6" : "#f4f1ea";
      g.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
      g.fillStyle = glassGrad(wx, wy, ww, wh);
      g.fillRect(wx, wy, ww, wh);
      g.fillStyle = "rgba(255,255,255,0.85)";
      g.fillRect(wx + ww / 2 - 0.75, wy, 1.5, wh);
      g.fillRect(wx, wy + wh / 2 - 0.75, ww, 1.5);
      g.fillStyle = "rgba(0,0,0,0.25)";
      g.fillRect(wx - 3, wy + wh + 2, ww + 6, 2);
      if (lit) {
        const lc = warmLight();
        const grad = ge.createLinearGradient(0, wy, 0, wy + wh);
        grad.addColorStop(0, lc);
        grad.addColorStop(1, r() > 0.5 ? lc : "#7a4a20");
        ge.fillStyle = grad;
        ge.fillRect(wx, wy, ww, wh);
        if (r() > 0.6) {
          // half-drawn curtain
          ge.fillStyle = "rgba(0,0,0,0.55)";
          ge.fillRect(wx, wy, ww / 2 - 1, wh);
        }
        ge.fillStyle = "#000";
        ge.fillRect(wx + ww / 2 - 0.75, wy, 1.5, wh);
        ge.fillRect(wx, wy + wh / 2 - 0.75, ww, 1.5);
      }
    }
  }
  const map = texture(c);
  const emissive = texture(e);
  map.wrapS = map.wrapT = emissive.wrapS = emissive.wrapT = THREE.ClampToEdgeWrapping;
  return { map, emissive };
}

/** Facade for a small house: a door in the middle and windows with shutters either side. */
export function cottageFacade(wall: string, shutter: string, seed: number) {
  const [c, g] = canvas(128, 64);
  const [e, ge] = canvas(128, 64);
  const r = rng(seed);
  g.fillStyle = wall;
  g.fillRect(0, 0, 128, 64);
  speckle(g, 128, 64, 300, ["rgba(0,0,0,0.06)", "rgba(255,255,255,0.08)"], [1, 3], seed);
  ge.fillStyle = "#000";
  ge.fillRect(0, 0, 128, 64);
  for (const wx of [14, 94]) {
    g.fillStyle = shutter;
    g.fillRect(wx - 7, 16, 6, 24);
    g.fillRect(wx + 21, 16, 6, 24);
    g.fillStyle = "#f5f1e8";
    g.fillRect(wx - 1, 15, 22, 26);
    g.fillStyle = "#47607a";
    g.fillRect(wx + 1, 17, 18, 22);
    g.fillStyle = "#f5f1e8";
    g.fillRect(wx + 9, 17, 2, 22);
    g.fillRect(wx + 1, 27, 18, 2);
    if (r() > 0.25) {
      ge.fillStyle = r() > 0.5 ? "#ffc070" : "#ffd9a0";
      ge.fillRect(wx + 1, 17, 18, 22);
      ge.fillStyle = "#000";
      ge.fillRect(wx + 9, 17, 2, 22);
      ge.fillRect(wx + 1, 27, 18, 2);
    }
    // flower box
    g.fillStyle = "#7a4a2a";
    g.fillRect(wx - 2, 41, 24, 4);
    for (let i = 0; i < 6; i++) {
      g.fillStyle = ["#e8455a", "#ffd23d", "#ff8ad8", "#ffffff"][Math.floor(r() * 4)];
      g.fillRect(wx + i * 4, 38, 3, 3);
    }
  }
  // door
  g.fillStyle = shutter;
  g.fillRect(52, 22, 24, 42);
  g.fillStyle = "rgba(255,255,255,0.25)";
  g.fillRect(56, 26, 16, 12);
  g.fillStyle = "#d9b45a";
  g.fillRect(70, 44, 3, 3);
  ge.fillStyle = "#ffcf8a";
  ge.fillRect(56, 26, 16, 12);
  const map = texture(c);
  const emissive = texture(e);
  map.wrapS = map.wrapT = emissive.wrapS = emissive.wrapT = THREE.ClampToEdgeWrapping;
  return { map, emissive };
}

export function sandTexture() {
  return cached("sand", () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = "#d8c59c";
    g.fillRect(0, 0, 256, 256);
    speckle(g, 256, 256, 6000, ["#e4d3ac", "#c9b48a", "#d2bf96", "#ece0c2"], [1, 2], 21);
    // ripples left by the wind
    g.strokeStyle = "rgba(170,140,80,0.18)";
    const r = rng(22);
    for (let i = 0; i < 40; i++) {
      g.beginPath();
      const y = r() * 256;
      g.moveTo(0, y);
      for (let x = 0; x <= 256; x += 16) g.lineTo(x, y + Math.sin(x * 0.05 + i) * 4);
      g.stroke();
    }
    return texture(c);
  });
}
