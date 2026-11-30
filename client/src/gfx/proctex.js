// Texture PBR sinh bằng code cho bề mặt súng và tay: thép chải + vết xước + chỗ mòn, thép sơn đen (parkerized), nhựa nhám, gỗ có vân, vải dệt.
// Hàm thuần (chỉ dùng mảng số): chạy được cả trong Node để kiểm thử/xem trước. Mọi texture đều lặp liền mạch (tileable).
// Mỗi bộ trả về 3 mảng RGBA Uint8 kích thước N×N:
//   color  : màu nền (sRGB)
//   normal : bản đồ pháp tuyến (tangent space) sinh từ chính lớp độ cao (cùng nguồn với vết xước/vân)
//   orm    : G = độ nhám, B = độ kim loại (R = 255); dùng chung cho roughnessMap và metalnessMap của Three.js

export function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const q5 = (t) => t * t * t * (t * (t * 6 - 15) + 10);

// Nhiễu giá trị liền mạch: cx × cy ô lưới, nội suy quintic; kết quả 0..1.
export function lattice(N, cx, cy, seed) {
  const r = rng(seed);
  const g = new Float32Array(cx * cy);
  for (let i = 0; i < g.length; i++) g[i] = r();
  const out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    const fy = (y / N) * cy;
    const y0 = Math.floor(fy);
    const sy = q5(fy - y0);
    const ya = (y0 % cy) * cx;
    const yb = ((y0 + 1) % cy) * cx;
    for (let x = 0; x < N; x++) {
      const fx = (x / N) * cx;
      const x0 = Math.floor(fx);
      const sx = q5(fx - x0);
      const xa = x0 % cx;
      const xb = (x0 + 1) % cx;
      const top = lerp(g[ya + xa], g[ya + xb], sx);
      const bot = lerp(g[yb + xa], g[yb + xb], sx);
      out[y * N + x] = lerp(top, bot, sy);
    }
  }
  return out;
}

export function fbm(N, cx, cy, oct, seed, gain = 0.5) {
  const out = new Float32Array(N * N);
  let amp = 1;
  let norm = 0;
  for (let o = 0; o < oct; o++) {
    const l = lattice(N, Math.min(N, cx << o), Math.min(N, cy << o), seed + o * 101);
    for (let i = 0; i < out.length; i++) out[i] += l[i] * amp;
    norm += amp;
    amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

// Vết xước: các nét mảnh ngẫu nhiên (chủ yếu dọc theo trục x), liền mạch qua mép; giá trị 0..1.
export function scratches(N, count, seed, { len = [8, 60], spread = 0.35, depth = [0.3, 1] } = {}) {
  const r = rng(seed);
  const out = new Float32Array(N * N);
  for (let k = 0; k < count; k++) {
    let x = r() * N;
    let y = r() * N;
    const ang = (r() - 0.5) * spread * 2 + (r() < 0.12 ? Math.PI / 2 : 0);
    const L = lerp(len[0], len[1], r() * r());
    const d = lerp(depth[0], depth[1], r());
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    for (let s = 0; s < L; s += 0.5) {
      const px = ((Math.round(x) % N) + N) % N;
      const py = ((Math.round(y) % N) + N) % N;
      const fade = Math.min(1, s / 3, (L - s) / 3);
      const i = py * N + px;
      if (out[i] < d * fade) out[i] = d * fade;
      x += dx * 0.5;
      y += dy * 0.5;
    }
  }
  return out;
}

// Bản đồ pháp tuyến từ độ cao (Sobel liền mạch). strength lớn = gồ ghề hơn.
export function heightToNormal(h, N, strength = 2) {
  strength *= N / 256; // độ dốc theo điểm ảnh giảm khi tăng độ phân giải: bù lại để độ gồ ghề không đổi theo N
  const out = new Uint8Array(N * N * 4);
  const at = (x, y) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      let nx = -dx * strength;
      let ny = -dy * strength;
      let nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * N + x) * 4;
      out[i] = (nx * 0.5 + 0.5) * 255;
      out[i + 1] = (ny * 0.5 + 0.5) * 255;
      out[i + 2] = (nz * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  return out;
}

function pack(N, color, normal, rough, metal) {
  const col = new Uint8Array(N * N * 4);
  const orm = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    col[i * 4] = clamp(color[i * 3], 0, 255);
    col[i * 4 + 1] = clamp(color[i * 3 + 1], 0, 255);
    col[i * 4 + 2] = clamp(color[i * 3 + 2], 0, 255);
    col[i * 4 + 3] = 255;
    orm[i * 4] = 255;
    orm[i * 4 + 1] = clamp(rough[i], 0.04, 1) * 255;
    orm[i * 4 + 2] = clamp(metal[i]) * 255;
    orm[i * 4 + 3] = 255;
  }
  return { size: N, color: col, normal, orm };
}

// ---------------------------------------------------------------------------------------------
// Thép chải (nòng, thanh trượt, hộp khoá): vân chải ngang, xước, vài chỗ mòn lộ kim loại sáng.
export function steel(N = 256, seed = 11, base = [78, 82, 90]) {
  const brushed = lattice(N, 4, N >> 1, seed);
  const fine = lattice(N, N >> 2, N >> 2, seed + 3);
  const patina = fbm(N, 3, 3, 4, seed + 5);
  const wearN = fbm(N, 5, 5, 4, seed + 9);
  const S = N / 256; // số vết ∝ diện tích, độ dài ∝ cạnh: mật độ và kích thước vết không đổi theo độ phân giải
  const scr = scratches(N, Math.round(77 * S * S), seed + 13, { len: [6 * S, 34 * S], depth: [0.15, 0.55] });
  const h = new Float32Array(N * N);
  const color = new Float32Array(N * N * 3);
  const rough = new Float32Array(N * N);
  const metal = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const wear = smooth(0.7, 0.8, wearN[i]);
    h[i] = 0.4 * brushed[i] + 0.12 * fine[i] - scr[i] * 0.4;
    const tone = 0.82 + 0.3 * patina[i] + 0.1 * (brushed[i] - 0.5);
    const lit = lerp(1, 1.5, wear) + scr[i] * 0.4;
    for (let c = 0; c < 3; c++) color[i * 3 + c] = base[c] * tone * lit;
    rough[i] = lerp(0.36 + 0.22 * brushed[i] + 0.1 * patina[i], 0.26 + 0.12 * brushed[i], wear) + scr[i] * 0.12;
    metal[i] = lerp(0.9, 1.0, wear);
  }
  return pack(N, color, heightToNormal(h, N, 1.2), rough, metal);
}

// Thép sơn đen kiểu parkerized: mờ, hạt mịn, mòn nhẹ ở vài mảng.
export function parkerized(N = 256, seed = 23, base = [38, 40, 44]) {
  const grain = lattice(N, N >> 1, N >> 1, seed);
  const mid = fbm(N, 6, 6, 4, seed + 4);
  const wearN = fbm(N, 4, 4, 5, seed + 8);
  const S = N / 256;
  const scr = scratches(N, Math.round(56 * S * S), seed + 12, { len: [6 * S, 28 * S], depth: [0.15, 0.5] });
  const h = new Float32Array(N * N);
  const color = new Float32Array(N * N * 3);
  const rough = new Float32Array(N * N);
  const metal = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const wear = smooth(0.73, 0.82, wearN[i]) + scr[i] * 0.35;
    h[i] = 0.3 * grain[i] + 0.12 * mid[i] - scr[i] * 0.35;
    const tone = 0.85 + 0.35 * mid[i] + 0.12 * (grain[i] - 0.5);
    for (let c = 0; c < 3; c++) color[i * 3 + c] = lerp(base[c] * tone, 104 + 14 * mid[i], clamp(wear) * 0.8);
    rough[i] = lerp(0.62 + 0.18 * grain[i], 0.34, clamp(wear));
    metal[i] = lerp(0.55, 1.0, clamp(wear));
  }
  return pack(N, color, heightToNormal(h, N, 1.1), rough, metal);
}

// Nhựa polymer (báng, tay cầm): bề mặt sần hạt, hơi xước.
export function polymer(N = 256, seed = 31, base = [44, 46, 50]) {
  const a = lattice(N, N >> 2, N >> 2, seed);
  const b = lattice(N, N >> 1, N >> 1, seed + 2);
  const low = fbm(N, 4, 4, 3, seed + 6);
  const S = N / 256;
  const scr = scratches(N, Math.round(90 * S * S), seed + 10, { len: [6 * S, 30 * S], depth: [0.2, 0.6] });
  const h = new Float32Array(N * N);
  const color = new Float32Array(N * N * 3);
  const rough = new Float32Array(N * N);
  const metal = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const peb = smooth(0.35, 0.8, 0.6 * a[i] + 0.4 * b[i]);
    h[i] = peb * 0.8 - scr[i] * 0.3;
    const tone = 0.88 + 0.2 * low[i] + 0.1 * peb;
    for (let c = 0; c < 3; c++) color[i * 3 + c] = base[c] * tone + scr[i] * 22;
    rough[i] = 0.7 + 0.18 * peb - 0.1 * scr[i];
    metal[i] = 0.02;
  }
  return pack(N, color, heightToNormal(h, N, 1.5), rough, metal);
}

// Gỗ (ốp tay, báng AK, báng shotgun): vân năm + thớ dọc + lỗ thớ; bóng nhẹ như đã đánh vecni.
export function wood(N = 256, seed = 41, dark = [88, 54, 30], light = [140, 94, 54]) {
  const warp = fbm(N, 2, 3, 3, seed);
  const fiber = lattice(N, 64, 4, seed + 2); // thớ chạy dọc theo trục y (đổi nhanh theo x)
  const pores = lattice(N, N >> 1, N >> 4, seed + 4);
  const patch = fbm(N, 3, 3, 3, seed + 6);
  const h = new Float32Array(N * N);
  const color = new Float32Array(N * N * 3);
  const rough = new Float32Array(N * N);
  const metal = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const u = (x / N) * 16 + warp[i] * 1.1 + 0.25 * fiber[i];
      const ring = Math.sin(u * Math.PI * 2) * 0.5 + 0.5;
      const late = smooth(0.35, 0.95, ring); // vòng gỗ muộn: sẫm hơn
      const tone = clamp((1 - late * 0.5) * (0.92 + 0.14 * patch[i]) * (0.95 + 0.1 * fiber[i]));
      h[i] = 0.25 * late + 0.2 * fiber[i] - 0.25 * smooth(0.7, 0.95, pores[i]);
      for (let c = 0; c < 3; c++) color[i * 3 + c] = lerp(dark[c], light[c], tone) * (1 - 0.18 * smooth(0.75, 0.95, pores[i]));
      rough[i] = 0.5 + 0.1 * late + 0.08 * smooth(0.7, 0.95, pores[i]);
      metal[i] = 0.02;
    }
  }
  return pack(N, color, heightToNormal(h, N, 1.4), rough, metal);
}

// Vải dệt (tay áo, găng): sợi đan chéo + nhiễu, rất nhám.
export function fabric(N = 256, seed = 51, base = [75, 83, 64], cells = 32) {
  const low = fbm(N, 4, 4, 4, seed);
  const fuzz = lattice(N, N >> 1, N >> 1, seed + 3);
  const h = new Float32Array(N * N);
  const color = new Float32Array(N * N * 3);
  const rough = new Float32Array(N * N);
  const metal = new Float32Array(N * N);
  const w = (Math.PI * 2 * cells) / N;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const over = Math.sin(x * w) * 0.5 + 0.5;
      const under = Math.sin(y * w) * 0.5 + 0.5;
      const checker = ((Math.floor((x * cells) / N) + Math.floor((y * cells) / N)) & 1) === 0;
      const weave = checker ? over * (0.55 + 0.45 * under) : under * (0.55 + 0.45 * over);
      h[i] = weave * 0.8 + fuzz[i] * 0.25;
      const tone = 0.72 + 0.3 * weave + 0.25 * (low[i] - 0.5) + 0.08 * fuzz[i];
      for (let c = 0; c < 3; c++) color[i * 3 + c] = base[c] * tone;
      rough[i] = 0.92 - 0.06 * weave;
      metal[i] = 0;
    }
  }
  return pack(N, color, heightToNormal(h, N, 1.7), rough, metal);
}
