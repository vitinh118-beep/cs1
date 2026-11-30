import { rankKillers, relBearing } from '../src/ui/hudextras.js';
import assert from 'assert';
const r = rankKillers([{id:1,k:2,d:1},{id:2,k:5,d:3},{id:3,k:5,d:1},{id:4,k:0,d:0},{id:5,k:1,d:0},{id:6,k:3,d:0}]);
assert.deepStrictEqual(r.map(p=>p.id),[3,2,6,1,5]);
assert(Math.abs(relBearing(0,-10,0))<1e-9);            // trước mặt (-Z), yaw 0
assert(Math.abs(relBearing(0,10,0)) > 3.1);            // phía sau
const right = relBearing(10,0,0); assert(right < 0, 'bên phải (+X) phải âm'); // yaw dương = quay trái
assert(Math.abs(relBearing(-10,0,Math.PI/2))<1e-9);    // quay trái 90° thì -X ở trước mặt
console.log('ok');
