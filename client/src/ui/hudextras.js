// HUD bổ sung: bảng xếp hạng hạ nhiều nhất (góc phải trên) và la bàn có chấm đồng đội.
import { TEAM_COLORS } from '../config.js';

const $ = (id) => document.getElementById(id);
const TOP_N = 5;

// Bảng xếp hạng theo số lần hạ (cả hai đội). Hạ bằng nhau: ít chết hơn xếp trên.
export function rankKillers(players, n = TOP_N) {
  return [...(players || [])].sort((a, b) => b.k - a.k || a.d - b.d || a.id - b.id).slice(0, n);
}

export function renderTopKillers(players, meId) {
  const box = $('topkillers');
  if (!box) return;
  box.textContent = '';
  const h = document.createElement('div');
  h.className = 'tkh';
  h.textContent = 'HẠ NHIỀU NHẤT';
  box.appendChild(h);
  rankKillers(players).forEach((p, i) => {
    const row = document.createElement('div');
    row.className = 'tkr ' + (p.team === 'A' ? 'r' : 'b') + (p.id === meId ? ' me' : '') + (p.alive ? '' : ' dead');
    const rank = document.createElement('i');
    rank.textContent = i + 1;
    const name = document.createElement('span');
    name.textContent = p.name;
    const k = document.createElement('b');
    k.textContent = p.k;
    row.append(rank, name, k);
    box.appendChild(row);
  });
}

// Góc tương đối (rad, -π..π) của mục tiêu so với hướng nhìn. Hướng tiến ở yaw = 0 là -Z.
export function relBearing(dx, dz, yaw) {
  let r = Math.atan2(-dx, -dz) - yaw;
  r = ((r + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  return r;
}

const CARDINALS = [['B', 0], ['T', Math.PI / 2], ['N', Math.PI], ['Đ', -Math.PI / 2]]; // Bắc = -Z

export class Compass {
  constructor() {
    this.cv = $('compass');
    this.ctx = this.cv ? this.cv.getContext('2d') : null;
    this.W = 320;
    this.H = 34;
    this.span = Math.PI * 0.6; // nửa góc nhìn hiển thị (±108°)
    if (this.cv) {
      this.cv.width = this.W * 2; // vẽ nét trên màn hình độ phân giải cao
      this.cv.height = this.H * 2;
    }
  }

  // x,z,yaw: người chơi; mates: [{x,z}] đồng đội còn sống; color: màu đội của mình.
  draw(x, z, yaw, mates, color) {
    const c = this.ctx;
    if (!c) return;
    const W = this.W;
    const H = this.H;
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.clearRect(0, 0, W, H);
    const px = (rel) => W / 2 - (rel / this.span) * (W / 2); // góc dương = bên trái (yaw tăng khi quay trái)
    // vạch chia mỗi 15°
    c.strokeStyle = 'rgba(255,255,255,0.35)';
    c.lineWidth = 1;
    for (let d = -180; d < 180; d += 15) {
      const rel = ((d * Math.PI) / 180) - yaw;
      const r = ((rel + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
      if (Math.abs(r) > this.span) continue;
      const X = px(r);
      c.beginPath();
      c.moveTo(X, H - 6);
      c.lineTo(X, H - (d % 45 === 0 ? 12 : 9));
      c.stroke();
    }
    c.font = 'bold 13px sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const [label, b] of CARDINALS) {
      const r = relBearing(-Math.sin(b), -Math.cos(b), yaw); // hướng b so với góc nhìn
      if (Math.abs(r) > this.span) continue;
      c.fillStyle = label === 'B' ? '#ff8b6b' : '#ffffff';
      c.fillText(label, px(r), 10);
    }
    // đồng đội: chấm theo màu đội; ngoài tầm hiển thị thì dính mép và mờ
    for (const m of mates) {
      const r = relBearing(m.x - x, m.z - z, yaw);
      const out = Math.abs(r) > this.span;
      const X = px(Math.max(-this.span, Math.min(this.span, r)));
      c.globalAlpha = out ? 0.45 : 1;
      c.fillStyle = color;
      c.strokeStyle = '#000';
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(X, H - 20, out ? 3.5 : 5, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
    c.globalAlpha = 1;
    // kim chỉ hướng nhìn ở giữa
    c.fillStyle = '#ffd24a';
    c.beginPath();
    c.moveTo(W / 2 - 5, 0);
    c.lineTo(W / 2 + 5, 0);
    c.lineTo(W / 2, 7);
    c.fill();
  }

  setVisible(on) {
    if (this.cv) this.cv.style.display = on ? '' : 'none';
  }
}

export { TEAM_COLORS };
