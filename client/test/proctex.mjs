// Texture procedural cho súng: liền mạch, giá trị hợp lệ, có chiều sâu: node test/proctex.mjs
import assert from 'assert';
import { steel, parkerized, polymer, wood, fabric } from '../src/gfx/proctex.js';

const N = 128;
const sets = { steel, parkerized, polymer, wood, fabric };
for (const [name, gen] of Object.entries(sets)) {
  const a = gen(N, 7);
  const b = gen(N, 7);
  assert.deepStrictEqual(Buffer.from(a.color), Buffer.from(b.color), name + ': cùng seed phải cho cùng texture');
  assert(Buffer.compare(Buffer.from(a.color), Buffer.from(gen(N, 8).color)) !== 0, name + ': seed khác phải khác');
  for (const k of ['color', 'normal', 'orm']) assert.strictEqual(a[k].length, N * N * 4, `${name}.${k} sai kích thước`);
  // Liền mạch: chênh lệch giữa hai mép đối diện không lớn hơn chênh lệch giữa hai điểm ảnh kề nhau điển hình
  const lum = (i) => (a.color[i] + a.color[i + 1] + a.color[i + 2]) / 3;
  let seam = 0;
  let inner = 0;
  for (let y = 0; y < N; y++) {
    seam += Math.abs(lum((y * N) * 4) - lum((y * N + N - 1) * 4));
    inner += Math.abs(lum((y * N + 40) * 4) - lum((y * N + 41) * 4));
  }
  assert(seam <= inner * 3 + N * 4, `${name}: mép trái/phải lệch bất thường (seam=${seam.toFixed(0)}, inner=${inner.toFixed(0)})`);
  // Pháp tuyến phải hướng lên (z > 0.5) và có biến thiên; độ nhám nằm trong khoảng hợp lý
  let nzMin = 255;
  let nVar = 0;
  let rMin = 255;
  let rMax = 0;
  for (let i = 0; i < N * N; i++) {
    nzMin = Math.min(nzMin, a.normal[i * 4 + 2]);
    nVar += Math.abs(a.normal[i * 4] - 128);
    rMin = Math.min(rMin, a.orm[i * 4 + 1]);
    rMax = Math.max(rMax, a.orm[i * 4 + 1]);
  }
  assert(nzMin > 100, name + ': pháp tuyến quay xuống');
  assert(nVar > N * N * 0.5, name + ': pháp tuyến phẳng, không có chiều sâu');
  assert(rMax - rMin > 8, name + ': độ nhám không biến thiên');
  console.log('  ✓ ' + name);
}
const m = steel(N, 3);
let metal = 0;
for (let i = 0; i < N * N; i++) metal += m.orm[i * 4 + 2];
assert(metal / (N * N) > 200, 'thép phải có độ kim loại cao');
const p = polymer(N, 3);
let pm = 0;
for (let i = 0; i < N * N; i++) pm += p.orm[i * 4 + 2];
assert(pm / (N * N) < 20, 'nhựa không được là kim loại');
console.log('\nPROCTEX OK');
