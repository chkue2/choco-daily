import { floors, PLAYER_RADIUS, DOOR } from './layout.js';

export function createNavigation(colliders, getDoorAngle, { radius = PLAYER_RADIUS } = {}) {
  const diagonal = radius / Math.sqrt(2);
  const floorEpsilon = 1e-9;
  const bodyOffsets = [[0,0], [radius,0], [-radius,0], [0,radius], [0,-radius], [diagonal,diagonal], [-diagonal,diagonal], [diagonal,-diagonal], [-diagonal,-diagonal]];
  // 접선 위 좌표를 보간할 때 생기는 부동소수점 차이만 허용한다 (거리 제곱).
  const collisionDistanceSquared = radius ** 2 - 1e-10;
  function pointBoxDistanceSquared(x, z, box) {
    const dx = x - Math.max(box.x1, Math.min(x, box.x2));
    const dz = z - Math.max(box.z1, Math.min(z, box.z2));
    return dx * dx + dz * dz;
  }
  function pointSegmentDistanceSquared(x, z, a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, lengthSquared = dx * dx + dz * dz;
    const t = lengthSquared > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lengthSquared)) : 0;
    return (x - a.x - t * dx) ** 2 + (z - a.z - t * dz) ** 2;
  }
  function segmentBlockedByBox(a, b, box) {
    if (Math.max(a.x, b.x) < box.x1 - radius || Math.min(a.x, b.x) > box.x2 + radius ||
        Math.max(a.z, b.z) < box.z1 - radius || Math.min(a.z, b.z) > box.z2 + radius) return false;
    // 선분이 사각형을 관통하는지 먼저 검사한다.
    const dx = b.x - a.x, dz = b.z - a.z;
    let enter = 0, leave = 1;
    if (dx === 0) { if (a.x < box.x1 || a.x > box.x2) leave = -1; }
    else {
      const t1 = (box.x1 - a.x) / dx, t2 = (box.x2 - a.x) / dx;
      enter = Math.max(enter, Math.min(t1, t2)); leave = Math.min(leave, Math.max(t1, t2));
    }
    if (dz === 0) { if (a.z < box.z1 || a.z > box.z2) leave = -1; }
    else {
      const t1 = (box.z1 - a.z) / dz, t2 = (box.z2 - a.z) / dz;
      enter = Math.max(enter, Math.min(t1, t2)); leave = Math.min(leave, Math.max(t1, t2));
    }
    if (enter <= leave) return true;
    // 관통하지 않아도 몸 반경이 모서리나 면에 닿으면 이동 불가다.
    const distanceSquared = Math.min(
      pointBoxDistanceSquared(a.x, a.z, box), pointBoxDistanceSquared(b.x, b.z, box),
      pointSegmentDistanceSquared(box.x1, box.z1, a, b), pointSegmentDistanceSquared(box.x1, box.z2, a, b),
      pointSegmentDistanceSquared(box.x2, box.z1, a, b), pointSegmentDistanceSquared(box.x2, box.z2, a, b),
    );
    return distanceSquared < collisionDistanceSquared;
  }
  function onFloor(x, z) {
    return floors.some(f => x >= f.x1 - floorEpsilon && x <= f.x2 + floorEpsilon && z >= f.z1 - floorEpsilon && z <= f.z2 + floorEpsilon);
  }
  function segmentOnFloor(a, b, offsetX, offsetZ) {
    const x = a.x + offsetX, z = a.z + offsetZ, dx = b.x - a.x, dz = b.z - a.z;
    const intervals = [];
    for (const floor of floors) {
      let enter = 0, leave = 1;
      if (dx === 0) { if (x < floor.x1 - floorEpsilon || x > floor.x2 + floorEpsilon) continue; }
      else {
        const t1 = (floor.x1 - floorEpsilon - x) / dx, t2 = (floor.x2 + floorEpsilon - x) / dx;
        enter = Math.max(enter, Math.min(t1, t2)); leave = Math.min(leave, Math.max(t1, t2));
      }
      if (dz === 0) { if (z < floor.z1 - floorEpsilon || z > floor.z2 + floorEpsilon) continue; }
      else {
        const t1 = (floor.z1 - floorEpsilon - z) / dz, t2 = (floor.z2 + floorEpsilon - z) / dz;
        enter = Math.max(enter, Math.min(t1, t2)); leave = Math.min(leave, Math.max(t1, t2));
      }
      if (enter <= leave) intervals.push([enter, leave]);
    }
    intervals.sort((a, b) => a[0] - b[0]);
    let covered = 0;
    for (const [enter, leave] of intervals) {
      if (enter > covered + 1e-10) return false;
      covered = Math.max(covered, leave);
      if (covered >= 1) return true;
    }
    return false;
  }
  function canStand(x, z, doorAngle = getDoorAngle()) {
    // 모서리에서도 몸 전체가 바닥 위에 있도록 확인한다.
    for (const [dx, dz] of bodyOffsets) {
      if (!onFloor(x + dx, z + dz)) return false;
    }
    for (const c of colliders) {
      const nearX = Math.max(c.x1, Math.min(x, c.x2));
      const nearZ = Math.max(c.z1, Math.min(z, c.z2));
      if ((x - nearX) ** 2 + (z - nearZ) ** 2 < collisionDistanceSquared) return false;
    }
    // 회전 중인 문은 로컬 좌표에서 검사해 각도와 무관하게 충돌을 유지한다.
    const dx = x - DOOR.x1, dz = z - DOOR.z;
    const lx = Math.cos(doorAngle) * dx - Math.sin(doorAngle) * dz;
    const lz = Math.sin(doorAngle) * dx + Math.cos(doorAngle) * dz;
    const closestX = Math.max(.02, Math.min(lx, DOOR.x2 - DOOR.x1 - .02));
    const closestZ = Math.max(-.04, Math.min(lz, .04));
    return (lx - closestX) ** 2 + (lz - closestZ) ** 2 >= collisionDistanceSquared;
  }
  function lineClear(a, b, angle = getDoorAngle()) {
    if (!canStand(a.x, a.z, angle) || !canStand(b.x, b.z, angle)) return false;
    // 점 검사 사이의 짧은 모서리 충돌까지 잡기 위해 이동 선분 전체를 검사한다.
    for (const box of colliders) if (segmentBlockedByBox(a, b, box)) return false;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const local = p => ({ x: cos * (p.x - DOOR.x1) - sin * (p.z - DOOR.z), z: sin * (p.x - DOOR.x1) + cos * (p.z - DOOR.z) });
    if (segmentBlockedByBox(local(a), local(b), { x1: .02, x2: DOOR.x2 - DOOR.x1 - .02, z1: -.04, z2: .04 })) return false;
    // 각 바닥 사각형 위에 놓이는 구간을 합쳐 틈 없이 전 구간이 덮이는지 확인한다.
    for (const [dx, dz] of bodyOffsets) if (!segmentOnFloor(a, b, dx, dz)) return false;
    return true;
  }
  function findPath(start, target, angle = -Math.PI / 2) {
    // 전달받은 문 각도로 경로를 구한다. 생략 시에는 실내 투어용 열린 문을 기준으로 한다.
    if (!canStand(target.x, target.z, angle)) return null;
    if (lineClear(start, target, angle)) return [target];
    const cell = .12, cols = 92, rows = 85;
    const point = id => ({ x: (id % cols) * cell, z: Math.floor(id / cols) * cell });
    const passable = new Map();
    const valid = id => {
      if (!passable.has(id)) { const p = point(id); passable.set(id, canStand(p.x, p.z, angle)); }
      return passable.get(id);
    };
    function nearest(p) {
      const cx = Math.round(p.x / cell), cz = Math.round(p.z / cell);
      let best = -1, distance = Infinity;
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
        const x = cx + dx, z = cz + dz;
        if (x < 0 || x >= cols || z < 0 || z >= rows) continue;
        const id = z * cols + x, q = point(id), d = Math.hypot(p.x - q.x, p.z - q.z);
        if (d < distance && valid(id) && lineClear(p, q, angle)) { best = id; distance = d; }
      }
      return best;
    }
    const first = nearest(start), last = nearest(target);
    if (first < 0 || last < 0) return null;
    const open = new Set([first]), closed = new Set(), parents = new Map();
    const g = new Map([[first, 0]]), f = new Map();
    const goal = point(last);
    const heuristic = id => { const p = point(id); return Math.hypot(p.x - goal.x, p.z - goal.z); };
    f.set(first, heuristic(first));
    while (open.size) {
      let current = -1, lowest = Infinity;
      for (const id of open) if (f.get(id) < lowest) { current = id; lowest = f.get(id); }
      if (current === last) {
        const path = [target]; let id = last;
        while (id !== undefined) { path.unshift(point(id)); id = parents.get(id); }
        path.unshift(start);
        const smooth = []; let anchor = 0;
        while (anchor < path.length - 1) {
          let next = path.length - 1;
          while (next > anchor + 1 && !lineClear(path[anchor], path[next], angle)) next--;
          smooth.push(path[next]); anchor = next;
        }
        return smooth;
      }
      open.delete(current); closed.add(current);
      const cx = current % cols, cz = Math.floor(current / cols);
      for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
        const nx = cx + dx, nz = cz + dz;
        if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) continue;
        const id = nz * cols + nx;
        if (closed.has(id) || !valid(id) || !lineClear(point(current), point(id), angle)) continue;
        const cost = g.get(current) + Math.hypot(dx, dz) * cell;
        if (cost >= (g.get(id) ?? Infinity)) continue;
        parents.set(id, current); g.set(id, cost); f.set(id, cost + heuristic(id)); open.add(id);
      }
    }
    return null;
  }
  return { canStand, lineClear, findPath };
}
