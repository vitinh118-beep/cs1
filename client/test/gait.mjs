import { gaitParams, headingAngle, lowerBodyTarget, crouchPose, footHeight, LEG, readyTarget, armsPose, flinchAmount, swapAmount, SWAP_TIME, deathPose } from '../src/gfx/gait.js';
let fail = 0;
const check = (n, ok) => { console.log((ok ? '  ✓ ' : '  ✗ ') + n); if (!ok) fail++; };
const near = (a, b, e = 0.02) => Math.abs(a - b) < e;

// Hướng di chuyển: nhân vật yaw=0 nhìn về -Z. Đi tới = vz âm.
check('Đi thẳng tới: góc 0', near(headingAngle(0, -3, 0), 0, 1e-6));
check('Đi sang phải (+X) khi yaw=0: +π/2', near(headingAngle(3, 0, 0), Math.PI / 2, 1e-6));
check('Lùi: ±π', near(Math.abs(headingAngle(0, 3, 0)), Math.PI, 1e-6));
const yaw = 0.7; // nhìn về (-sin, -cos): đi tới theo hướng nhìn thì góc vẫn 0
check('Đi theo hướng nhìn ở yaw bất kỳ: góc 0', near(headingAngle(-Math.sin(yaw) * 4, -Math.cos(yaw) * 4, yaw), 0, 1e-6));
check('Sang phải ở yaw bất kỳ: +π/2', near(headingAngle(Math.cos(yaw) * 4, -Math.sin(yaw) * 4, yaw), Math.PI / 2, 1e-6));

const fwd = lowerBodyTarget(0, 5);
check('Đi tới: chân không xoay, bước thuận', fwd.yaw === 0 && fwd.dir === 1);
const right = lowerBodyTarget(Math.PI / 2, 5);
check('Đi ngang phải: chân xoay sang phải (yaw âm), bước thuận', right.yaw < -0.8 && right.dir === 1);
const left = lowerBodyTarget(-Math.PI / 2, 5);
check('Đi ngang trái: chân xoay sang trái (yaw dương)', left.yaw > 0.8 && left.dir === 1);
const back = lowerBodyTarget(Math.PI, 5);
check('Lùi: chân hướng ra trước, bước ngược', Math.abs(back.yaw) < 0.01 && back.dir === -1);
check('Đứng yên: không xoay', lowerBodyTarget(1.5, 0.1).yaw === 0);
check('Yaw chân không quá ~63°', Math.abs(lowerBodyTarget(1.7, 5).yaw) <= 1.1 + 1e-9);

// Không trượt chân: tốc độ ngang của bàn chân khi tiếp đất ≈ tốc độ nhân vật.
for (const v of [2.2, 4, 5.6]) {
  const g = gaitParams(v);
  // chân vung từ +amp đến -amp: quãng đường bàn chân so với hông trong một nửa chu kỳ ≈ 2*L*sin(amp) = chiều dài bước
  const stepLen = 2 * LEG.hipY * Math.sin(g.amp);
  const cadence = g.omega / Math.PI; // bước/giây
  check(`v=${v}: quãng bước × nhịp ≈ tốc độ (${(stepLen * cadence).toFixed(2)} ≈ ${v}, lệch ≤ 15%)`, Math.abs(stepLen * cadence - v) / v < 0.15);
}
check('Biên độ tăng theo tốc độ', gaitParams(5.6).amp > gaitParams(2.2).amp);
check('Ngồi làm giảm biên độ', gaitParams(3, 1).amp < gaitParams(3, 0).amp);

// Ngồi: bàn chân vẫn chạm đất, mắt thấp hơn 0.45 m, gối gập đúng chiều (âm)
check('Đứng: bàn chân chạm đất', near(footHeight(0), 0, 0.01));
check('Ngồi hết cỡ: bàn chân vẫn chạm đất (|y| < 3 cm)', near(footHeight(1), 0, 0.03));
check('Ngồi nửa chừng: bàn chân không lún quá 8 cm hoặc lơ lửng quá 12 cm', footHeight(0.5) > -0.08 && footHeight(0.5) < 0.12);
check('Ngồi: gối gập ra sau (rotation.x âm), đùi nâng về trước (dương)', crouchPose(1).knee < 0 && crouchPose(1).thigh > 0);
check('Ngồi: đầu hạ 0.45 m', near(crouchPose(1).headDrop, 0.45, 1e-9));

// Hạ súng khi chạy
check('Đứng/đi bộ: giữ súng ngắm (ready 0)', readyTarget(0, 0) === 0 && readyTarget(2.5, 0) === 0);
check('Chạy nhanh: hạ súng hoàn toàn', readyTarget(5.6, 0) === 1);
check('Vừa bắn: nâng súng dù đang chạy', readyTarget(5.6, 0.4) === 0);
check('Trên không: hạ súng nhẹ hơn', readyTarget(5.6, 0, true) < 1);
check('Hạ súng: nòng chúc xuống ≥ 40° so với ngắm thẳng', armsPose(1, 0).rx < -0.7 && armsPose(0, 0.3).rx === 0.3);
check('Hạ súng: chuyển mượt giữa hai trạng thái (nội suy tuyến tính theo r)', near(armsPose(0.5, 0).rx, -0.39, 1e-6));

// Trúng đạn: bắt đầu 0, đạt đỉnh giữa chừng, về 0
check('Giật trúng đạn: 0 → đỉnh → 0', flinchAmount(1) < 1e-9 && flinchAmount(0.5) > 0.99 && flinchAmount(0) === 0);

// Đổi súng: hạ xuống rồi nâng lên, đổi hình đúng lúc thấp nhất
check('Đổi súng: 0 → 1 giữa chừng → 0', swapAmount(SWAP_TIME) < 1e-9 && swapAmount(SWAP_TIME / 2) > 0.99 && swapAmount(0) === 0);

// Ngã chết
const d0 = deathPose(0), dEnd = deathPose(3, { back: 1 }), dFwd = deathPose(3, { back: -1 });
check('Chết: lúc đầu giữ nguyên tư thế (không có độ lệch)', d0.bodyRx === 0 && d0.kb === 0 && d0.lowerDrop === 0);
check('Ngã ngửa: cuối cùng nằm ngang (≈ +80°)', near(dEnd.bodyRx, Math.PI / 2 - 0.1, 0.01) && dEnd.bodyRx > 1.4);
check('Ngã sấp: nằm ngang theo chiều ngược lại', near(dFwd.bodyRx, -(Math.PI / 2 - 0.1), 0.01));
let mono = true;
let prev = -1;
for (let t = 0; t <= 0.85; t += 0.02) { const r = deathPose(t).topple; if (r < prev - 1e-9) mono = false; prev = r; }
check('Thân đổ tăng dần, không lùi lại', mono);
check('Khuỵu gối: gối gập ra sau (âm) khi đang đổ', deathPose(0.3).kneeX < -0.5);
const early = deathPose(0.3, { head: true }).topple, late = deathPose(0.3, { head: false }).topple;
check('Bị bắn đầu: đổ nhanh hơn', early > late);
check('Nảy nhẹ lúc chạm đất nhỏ (< 3 cm) và tắt dần', Math.abs(deathPose(0.9).bodyY - 0.1) < 0.035 && near(deathPose(3).bodyY, 0.1, 0.001));
check('Không ra NaN', Object.values(deathPose(1.234, { back: 1, side: 0.7, head: true })).every(Number.isFinite));
console.log(fail ? `GAIT FAIL (${fail})` : 'GAIT OK');
process.exit(fail ? 1 : 0);
