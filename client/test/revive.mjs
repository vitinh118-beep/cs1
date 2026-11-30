// Hồi quy: sau khi chết, nhân vật GLB hồi sinh (vòng 2) phải đi/chạy lại bình thường, không nằm.
import * as THREE from 'three';
import { AnimationController } from '../src/gfx/animationManager.js';
const mk = (n) => { const t = new THREE.AnimationClip(n, 1, [new THREE.NumberKeyframeTrack('.position', [0, 1], [0, 0, 0, 0, 0, 0])]); return t; };
const root = new THREE.Object3D();
const c = new AnimationController(root, ['Idle', 'Walk', 'Run', 'Death'].map(mk));
c.setLocomotion({ speed: 0, dead: false }); c.update(0.1);
c.playDeath(); c.update(2);
c.setLocomotion({ speed: 4, dead: false });
if (c.oneShot !== 'death') throw new Error('giả định sai: death phải giữ');
c.revive(); c.setLocomotion({ speed: 4, dead: false }); c.update(0.1);
if (c.oneShot) throw new Error('oneShot vẫn còn sau revive');
if (c.actions.death.isRunning()) throw new Error('death vẫn chạy');
if (!c.current || c.current === c.actions.death) throw new Error('chưa về đi bộ');
console.log('REVIVE OK');
