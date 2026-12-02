import * as THREE from 'three';
import { floors, walls, WALL_HEIGHT, DOOR, rooms } from './layout.js';
import { createTVScreenTexture } from './tv-screen.js';
import { createSurfaces } from './surfaces.js';

export function createWorld(scene, renderer) {
  const structure = new THREE.Group();
  const ceilings = new THREE.Group();
  scene.add(structure, ceilings);
  const colliders = [];
  const interactive = [];
  const boxGeometry = new THREE.BoxGeometry(1, 1, 1), boxMeshes = [];
  const surfaces = createSurfaces(renderer);
  function mat(color, roughness = .85, metalness = 0) {
    return surfaces.material(color, roughness, metalness);
  }
  function box(x, y, z, w, h, d, material, parent = scene, solid = false) {
    const mesh = new THREE.Mesh(boxGeometry, typeof material === 'string' ? mat(material) : material);
    mesh.scale.set(w, h, d); boxMeshes.push(mesh);
    mesh.position.set(x, y, z); mesh.castShadow = w * h * d > .004 && !mesh.material.transparent; mesh.receiveShadow = true;
    parent.add(mesh);
    if (solid) colliders.push({ x1: x - w / 2, x2: x + w / 2, z1: z - d / 2, z2: z + d / 2, y1: y - h / 2, y2: y + h / 2 });
    return mesh;
  }
  function cylinder(x, y, z, rt, rb, height, material, parent = scene, segments = 20) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, height, segments), typeof material === 'string' ? mat(material) : material);
    mesh.position.set(x, y, z); mesh.castShadow = height > .1; mesh.receiveShadow = true; parent.add(mesh); return mesh;
  }
  function sphere(x, y, z, radius, material, parent = scene) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), typeof material === 'string' ? mat(material) : material);
    mesh.position.set(x, y, z); mesh.castShadow = radius > .035; parent.add(mesh); return mesh;
  }
  function addGroupCollider(group) {
    // 회전한 가전은 부품까지 포함한 월드 좌표의 경계로 충돌을 계산한다.
    group.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(group);
    colliders.push({ x1: bounds.min.x, x2: bounds.max.x, z1: bounds.min.z, z2: bounds.max.z, y1: bounds.min.y, y2: bounds.max.y });
  }
  const wood = surfaces.woodFloor;
  const tile = mat('#c4d0cd'); const entryTile = mat('#c1beb5');
  for (const f of floors) {
    const w = f.x2 - f.x1, d = f.z2 - f.z1;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), f.type === 'wood' ? wood : f.type === 'tile' ? tile : entryTile);
    const uv = mesh.geometry.attributes.uv;
    // 실내 어느 방에서도 나무판 폭과 타일 표면 크기가 같도록 미터 단위 UV 사용.
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w + f.x1, uv.getY(i) * d - f.z2);
    uv.needsUpdate = true;
    mesh.rotation.x = -Math.PI / 2; mesh.position.set((f.x1 + f.x2) / 2, 0, (f.z1 + f.z2) / 2); mesh.receiveShadow = true; scene.add(mesh);
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat('#f0eee4'));
    ceiling.rotation.x = Math.PI / 2; ceiling.position.set(mesh.position.x, WALL_HEIGHT, mesh.position.z); ceiling.castShadow = true; ceilings.add(ceiling);
    box(mesh.position.x, -.11, mesh.position.z, w, .2, d, '#b3b6a9');
    if (f.type === 'tile' || f.type === 'entry') {
      for (let x = f.x1 + .4; x < f.x2; x += .4) box(x, .003, mesh.position.z, .008, .004, d, '#abb8b4');
      for (let z = f.z1 + .4; z < f.z2; z += .4) box(mesh.position.x, .003, z, w, .004, .008, '#abb8b4');
    }
  }
  const wallMat = mat('#f3f0e7'); const baseMat = mat('#dfd9ca');
  for (const [x1, z1, x2, z2, window] of walls) {
    const horizontal = z1 === z2, length = Math.hypot(x2 - x1, z2 - z1);
    const x = (x1 + x2) / 2, z = (z1 + z2) / 2;
    const w = horizontal ? length + .1 : .12, d = horizontal ? .12 : length + .1;
    colliders.push({ x1: x - w / 2, x2: x + w / 2, z1: z - d / 2, z2: z + d / 2, y1: 0, y2: WALL_HEIGHT });
    if (!window) box(x, WALL_HEIGHT / 2, z, w, WALL_HEIGHT, d, wallMat, structure);
    else {
      box(x, .37, z, w, .74, d, wallMat, structure);
      box(x, 2.48, z, w, .34, d, wallMat, structure);
      const glass = new THREE.MeshStandardMaterial({ color: '#d8e7e3', transparent: true, opacity: .23, roughness: .15, depthWrite: false });
      box(x, 1.52, z, horizontal ? length : .035, 1.56, horizontal ? .035 : length, glass, structure);
      for (const t of [-.5, 0, .5]) box(x + (horizontal ? length * t : 0), 1.52, z + (horizontal ? 0 : length * t), .055, 1.56, .055, '#c1c9be', structure);
      box(x, .77, z, horizontal ? length + .12 : .2, .07, horizontal ? .2 : length + .12, '#e5e7db', structure);
    }
    box(x, .055, z, w + .04, .11, d + .04, baseMat, structure);
  }

  function doorway(x, z, width, rotation = 0) {
    const group = new THREE.Group(); group.position.set(x, 0, z); group.rotation.y = rotation; structure.add(group);
    box(0, 2.4, 0, width + .14, .5, .15, wallMat, group);
    for (const side of [-1, 1]) box(side * width / 2, 1.08, 0, .07, 2.16, .18, '#b5a58b', group);
    box(0, 2.14, 0, width + .08, .07, .18, '#b5a58b', group);
  }
  doorway(...rooms.computer.entrance, .72);
  doorway(3.63, 4.84, .86);
  doorway(7.14, 3.3, .9, Math.PI / 2);
  doorway(...rooms.master.entrance, .9);
  doorway(9.34, 6.16, .84);
  doorway(2, 3.46, .96);

  // 현관문: 경첩을 기준으로 안쪽으로 열림. 열린 문짝도 충돌 대상으로 계산한다.
  const doorHinge = new THREE.Group(); doorHinge.position.set(DOOR.x1, 0, DOOR.z); structure.add(doorHinge);
  const doorWidth = DOOR.x2 - DOOR.x1;
  const doorLeaf = box(doorWidth / 2, 1.04, 0, doorWidth - .04, 2.08, .075, '#657368', doorHinge);
  interactive.push(doorLeaf);
  for (const z of [-.055, .055]) {
    const handlePlate = box(.77, 1.02, z, .085, .23, .018, mat('#b4ad91', .25, .65), doorHinge); interactive.push(handlePlate);
    const handle = box(.7, 1.02, z * 2, .22, .035, .04, mat('#c4bb9d', .22, .7), doorHinge); interactive.push(handle);
    box(.5, 1.78, z, .05, .05, .02, '#a9ac99', doorHinge);
  }
  box(2.02, .012, 2.83, .72, .02, .44, '#a1a28c');
  // 신발장과 현관 벽 부착 명패.
  box(2.38, .51, 4.17, .28, 1.02, 1.05, '#e4dfd1', scene, true);
  for (const z of [3.91, 4.43]) box(2.225, .6, z, .02, .12, .022, '#9e9f89');
  label('WELCOME HOME', 2, 2.33, 3.36, .68, .14, Math.PI);

  // 2인 식탁: 주방 쪽 끝을 줄여 벽 쪽 조리대를 연장할 공간을 확보한다.
  box(5.17, .76, 3.55, .64, .075, 1.8, '#9e7851', scene, true);
  for (const x of [4.94, 5.4]) for (const z of [2.79, 4.31]) box(x, .37, z, .055, .74, .055, '#6e5640');
  // 좌판은 상판 아래로 들어가고 등받이만 식탁 바깥에 남도록 밀어 넣는다.
  for (const z of [3.09, 3.99]) chair(5.35, z, Math.PI / 2);
  // 상단 조리대는 냉장고 옆까지 유지하고, 왼쪽 상·하부장을 식탁 쪽으로 연장한다.
  box(6.18, .44, .34, 2.56, .88, .64, '#ddd9ca', scene, true);
  box(6.18, .91, .34, 2.56, .06, .7, '#eeece1');
  const cabinetLeft = 4.9, cabinetWidth = .64;
  for (let i = 0; i < 4; i++) {
    const x = cabinetLeft + cabinetWidth * (i + .5);
    box(x, .46, .675, cabinetWidth - .012, .74, .018, '#d8d5c6');
    box(x + .2, .7, .696, .15, .025, .025, '#8e9583');
  }
  box(5.17, .44, 1.62, .65, .88, 1.86, '#ddd9ca', scene, true);
  box(5.17, .91, 1.62, .69, .06, 1.86, '#eeece1');
  box(5.005, 1.91, 1.62, .33, .65, 1.86, '#e9e7da');
  for (const z of [1.15, 1.77, 2.39]) {
    box(5.505, .46, z, .012, .72, .012, '#c6c2b4');
    box(5.52, .7, z - .15, .025, .025, .15, '#8e9583');
    box(5.18, 1.91, z, .012, .6, .012, '#c6c2b4');
  }
  // 가스레인지는 기존 수전 쪽인 왼쪽 날개로, 싱크와 수전은 상단으로 교환.
  box(5.17, .955, 1.55, .45, .025, .69, '#38433c');
  for (const x of [5.04, 5.3]) for (const z of [1.36, 1.72]) cylinder(x, .975, z, .075, .075, .008, '#697368');
  // 냉장고(오른쪽)부터 두 번째와 세 번째 하부장의 경계에 싱크·수전을 정렬.
  const sinkX = cabinetLeft + cabinetWidth * 2;
  box(sinkX, .953, .36, .56, .025, .43, '#98a9a3');
  box(sinkX, .967, .36, .46, .012, .33, '#768e88');
  cylinder(sinkX, 1.09, .13, .022, .022, .3, '#a2aaa0');
  box(sinkX, 1.23, .25, .04, .04, .25, '#a2aaa0');
  box(7.84, 1.02, .49, .74, 2.04, .82, '#bac3b8', scene, true);
  box(7.84, 1.05, .91, .7, .025, .02, '#879688'); box(7.55, 1.32, .93, .035, .43, .03, '#647461');
  box(6.19, 1.91, .18, 2.52, .65, .33, '#e9e7da');
  vase(5.12, .805, 4.17); cylinder(5.17, .805, 3.09, .16, .16, .015, '#ede7d9');

  // 도면의 빨간 소파: 컴퓨터방 오른쪽 벽, TV 방향(+x)을 바라본다.
  box(3.26, .22, 7.92, .85, .36, 2.65, '#c9bda6', scene, true);
  box(2.97, .64, 7.92, .22, .68, 2.65, '#d2c7b1');
  for (const z of [7.01, 7.92, 8.83]) box(3.3, .46, z, .66, .2, .82, '#ded3bd');
  for (const z of [6.6, 9.24]) box(3.26, .51, z, .85, .45, .17, '#c9bda6');
  // 공은 좌판·등받이·팔걸이 전체와 부딪히고, 보행용 발자국은 유지한다.
  const sofaCollider = colliders[colliders.length - 1]; sofaCollider.y2 = .98;
  box(4.65, .012, 7.94, 2.1, .02, 2.85, '#d8d4bd');
  // 도면의 분홍 TV: 안방 왼쪽 벽의 거실 쪽에 벽걸이 설치.
  box(6.755, 1.47, 7.85, .09, 1.03, 1.83, '#141715');
  const tvScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.76, .99), new THREE.MeshBasicMaterial({ map: createTVScreenTexture(renderer), color: new THREE.Color(1.5, 1.5, 1.5) }));
  tvScreen.position.set(6.703, 1.47, 7.85); tvScreen.rotation.y = -Math.PI / 2; scene.add(tvScreen);
  sphere(6.703, .965, 8.62, .009, new THREE.MeshBasicMaterial({ color: '#c1e0b3' }));
  box(6.57, .25, 7.88, .42, .5, 2.15, '#b59871', scene, true);
  for (const z of [7.28, 8.5]) box(6.345, .29, z, .012, .18, .015, '#776b50');
  // TV 하단 구석의 스탠드 에어컨과 그 앞의 트리.
  const airConditioner = new THREE.Group();
  airConditioner.position.set(6.46, 0, 9.25); airConditioner.rotation.y = -Math.PI / 4; scene.add(airConditioner);
  box(0, .95, 0, .47, 1.9, .5, '#e5e8df', airConditioner);
  for (let i = 0; i < 7; i++) box(-.25, 1.3 + i * .055, 0, .015, .017, .34, '#9ba99a', airConditioner);
  box(-.255, 1.72, 0, .018, .06, .12, '#64796c', airConditioner);
  addGroupCollider(airConditioner);
  const treeLights = [];
  // 회전한 에어컨과 나뭇가지가 겹치지 않도록 트리 간격만 조금 확보한다.
  const tx = 5.72, tz = 8.84;
  cylinder(tx, .16, tz, .2, .23, .3, '#9a8060');
  for (const [y, r, h] of [[.66,.56,.92],[1.05,.45,.82],[1.43,.33,.72],[1.76,.22,.59]]) cylinder(tx, y, tz, 0, r, h, '#42664b', scene, 40);
  colliders.push({ x1: tx - .48, x2: tx + .48, z1: tz - .48, z2: tz + .48, y1: 0, y2: 2.15 });
  for (let i = 0; i < 55; i++) {
    const y = .4 + i / 55 * 1.53, angle = i * 2.4, r = .59 * (1 - (y - .3) / 2.05);
    const lightMat = new THREE.MeshStandardMaterial({ color: '#f8d496', emissive: '#ffbd58', emissiveIntensity: 1.3, roughness: .3 });
    treeLights.push(sphere(tx + Math.cos(angle) * r, y, tz + Math.sin(angle) * r, .018, lightMat));
    if (i % 4 === 0) sphere(tx + Math.cos(angle + 1) * r, y - .04, tz + Math.sin(angle + 1) * r, .046, i % 8 ? '#b05f47' : '#d2b377');
  }
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 + Math.PI / 2, r = i % 2 ? .065 : .15; const x = Math.cos(a) * r, y = Math.sin(a) * r; if (i === 0) starShape.moveTo(x, y); else starShape.lineTo(x, y); }
  starShape.closePath();
  const star = new THREE.Mesh(new THREE.ExtrudeGeometry(starShape, { depth: .025, bevelEnabled: false }), mat('#dfbd76', .3, .4)); star.position.set(tx, 2.12, tz); scene.add(star);
  box(5.4, .12, 9.25, .29, .24, .3, '#b97960'); box(5.4, .245, 9.25, .06, .015, .31, '#daca9d');
  box(5.65, .1, 9.48, .32, .2, .23, '#7e9575');

  // 프레임 없이 바닥에 놓은 매트리스. 안방 머리는 반대쪽인 왼쪽 벽(-x).
  mattressBed(.86, 7.51, 1.42, 2.02, '-z', '#182d50');
  mattressBed(8.18, 8.91, 2.44, 1.35, '-x');
  // 컴퓨터 책상: 침대와 문에서 이어지는 동선을 비워둔다.
  box(1.96, .75, 9.33, 1.5, .065, .52, '#a8855e', scene, true);
  for (const x of [1.3, 2.63]) box(x, .37, 9.33, .045, .74, .4, '#626c59');
  box(1.94, 1.13, 9.45, .7, .41, .045, '#303c33');
  box(1.94, 1.13, 9.42, .64, .35, .008, new THREE.MeshStandardMaterial({ color: '#7d9a8e', emissive: '#466957', emissiveIntensity: .3 }));
  box(1.94, .89, 9.45, .045, .2, .045, '#303c33'); box(1.94, .8, 9.43, .25, .025, .12, '#303c33');
  box(1.92, .8, 9.18, .42, .023, .14, '#546250');
  // 입구 밖에서 +x 방향으로 볼 때 오른쪽인 +z 벽. 전면(-z)은 행거를 향한다.
  twoTierClothesRack();
  const styler = new THREE.Group(); styler.position.set(9.25, 0, 4.34); scene.add(styler);
  box(0, .98, 0, .64, 1.96, .62, mat('#c4c9c8', .28, .55), styler);
  box(0, 1, -.3225, .6, 1.88, .025, mat('#6f7d83', .14, .65), styler);
  box(0, 1.5, -.343, .3, .11, .015, '#252e31', styler);
  box(-.26, 1.02, -.355, .025, .55, .025, mat('#cdd2d0', .2, .7), styler);
  label('LG Styler', 0, 1.77, -.35, .38, .1, Math.PI, styler);
  addGroupCollider(styler);
  wineFridge();
  livingBathroom();
  compactBathroom(8.2, 4.72, 1.68);
  label('컴퓨터방', 1.1, 2.35, 6.28, .68, .19, Math.PI);
  label('옷방', 7.06, 2.35, 3.3, .44, .19, -Math.PI / 2);
  label('안방', 8.07, 2.35, 6.08, .44, .19, Math.PI);

  const ambient = new THREE.HemisphereLight('#e4edf5', '#b29b7e', .55); scene.add(ambient);
  const sunlight = new THREE.DirectionalLight('#fff0d5', 2.35); sunlight.position.set(2, 8, 16); sunlight.target.position.set(5.2, 0, 4.9); scene.add(sunlight, sunlight.target);
  sunlight.castShadow = true; sunlight.shadow.mapSize.set(2048, 2048);
  Object.assign(sunlight.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: .1, far: 35 });
  sunlight.shadow.camera.updateProjectionMatrix();
  // 음수 깊이 편향으로 평평한 벽이 자기 그림자에 잠기는 현상을 방지한다.
  sunlight.shadow.normalBias = .018; sunlight.shadow.bias = .00005;
  for (const [x, z] of [[5,7],[6.3,1.3],[2,4],[8.3,7.3],[8.3,3.3],[1.5,7]]) {
    const light = new THREE.PointLight('#ffe9ce', z > 6 ? 14 : 11, 4.8, 2); light.position.set(x, 2.45, z); scene.add(light);
  }
  const background = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), mat('#d9dce0')); background.rotation.x = -Math.PI / 2; background.position.y = -.23; background.receiveShadow = true; scene.add(background);

  function chair(x, z, rotation) {
    const group = new THREE.Group(); group.position.set(x, 0, z); group.rotation.y = rotation; scene.add(group);
    box(0, .45, 0, .43, .07, .43, '#8f9d7c', group);
    box(0, .74, .18, .43, .57, .065, '#9ba88b', group);
    for (const a of [-.16, .16]) for (const b of [-.16, .16]) box(a, .22, b, .035, .44, .035, '#7e7156', group);
    colliders.push({ x1: x - .24, x2: x + .24, z1: z - .24, z2: z + .24, y1: 0, y2: 1.025 });
  }
  function mattressBed(x, z, w, d, head, duvetColor) {
    box(x, .13, z, w, .26, d, '#e9e4d5', scene, true);
    box(x, .254, z, w - .035, .018, d - .035, '#f3efe4');
    if (head === '-x') {
      for (const offset of [-.32, .32]) box(x - w / 2 + .25, .31, z + offset, .42, .1, .53, '#f4efdf');
    } else {
      box(x, .31, z - d / 2 + .28, w - .28, .1, .42, '#f4efdf');
      if (duvetColor) box(x, .285, z + .28, w - .04, .05, d - .6, duvetColor);
    }
  }
  function vase(x, y, z) {
    cylinder(x, y + .09, z, .08, .1, .19, '#c7b293');
    for (let i = 0; i < 5; i++) { const a = i * 2.4; cylinder(x + Math.cos(a) * .04, y + .27, z + Math.sin(a) * .04, .006, .006, .3, '#6a7d51'); sphere(x + Math.cos(a) * .08, y + .4, z + Math.sin(a) * .08, .065, '#8d9f71'); }
  }
  function twoTierClothesRack() {
    const railMat = mat('#a8afac', .3, .65);
    for (const x of [7.35, 9.53]) {
      cylinder(x, 1.12, 2.4, .018, .018, 2.24, railMat);
      box(x, .04, 2.4, .12, .08, .48, railMat);
    }
    const garmentShape = new THREE.Shape();
    const outline = [[-.1,0],[-.18,-.06],[-.24,-.24],[-.15,-.28],[-.12,-.18],[-.12,-.73],[.12,-.73],[.12,-.18],[.15,-.28],[.24,-.24],[.18,-.06],[.1,0],[.06,-.04],[-.06,-.04]];
    outline.forEach(([x,y], i) => i ? garmentShape.lineTo(x,y) : garmentShape.moveTo(x,y));
    garmentShape.closePath();
    const garmentGeometry = new THREE.ExtrudeGeometry(garmentShape, { depth: .055, bevelEnabled: false });
    const colors = ['#dfd5bc', '#4f647a', '#b18576', '#7a8b74', '#b3bac3', '#d7c4ad'];
    for (const [tier, y] of [2.12, 1.1].entries()) {
      const rail = cylinder(8.44, y, 2.4, .016, .016, 2.18, railMat); rail.rotation.z = Math.PI / 2;
      for (let i = 0; i < colors.length; i++) {
        const x = 7.56 + i * .34;
        const points = [[0,0],[-.13,-.12],[.13,-.12],[0,0]].map(([dx,dy]) => new THREE.Vector3(x + dx, y + dy, 2.4));
        scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: '#8e9691' })));
        const garment = new THREE.Mesh(garmentGeometry, mat(colors[(i + tier * 2) % colors.length]));
        garment.position.set(x, y - .12, 2.41 + i % 2 * .015); garment.rotation.y = -.15;
        garment.scale.x = .65;
        garment.castShadow = true; garment.receiveShadow = true; scene.add(garment);
      }
    }
    colliders.push({ x1: 7.27, x2: 9.63, z1: 2.12, z2: 2.74, y1: 0, y2: 2.24 });
  }
  function livingBathroom() {
    // 기존 배치를 x=3.66 중심으로 좌우 반전. 문부터의 순서는 유지한다.
    box(4.58, .52, 4.3, .2, .8, .42, '#eeeee7');
    cylinder(4.32, .13, 4.3, .14, .16, .26, '#f5f2e9');
    const bowl = cylinder(4.285, .29, 4.3, .22, .16, .42, '#f5f2e9'); bowl.scale.set(1.18, 1, .88);
    const seat = cylinder(4.26, .51, 4.3, .22, .22, .035, '#fffdf7'); seat.scale.set(1.18, 1, .88);
    colliders.push({ x1: 4, x2: 4.68, z1: 4.03, z2: 4.61, y1: 0, y2: .92 });
    box(4.38, .4, 3.43, .56, .8, .56, '#e5e5dc', scene, true);
    cylinder(4.36, .83, 3.43, .23, .2, .09, '#f9f6ef');
    cylinder(4.58, 1.01, 3.43, .018, .018, .26, '#a2aaa0');
    box(4.49, 1.13, 3.43, .2, .035, .035, '#a2aaa0');
    box(4.685, 1.43, 3.43, .025, .7, .55, mat('#a6c0ba', .05, .6));
    // 파티션과 진입 틈도 반전해 욕실 통로 쪽으로 부스 출입구를 남긴다.
    box(4.18, .018, 2.44, 1, .035, 1, '#dee7e1');
    const glass = new THREE.MeshStandardMaterial({ color: '#c3e0dd', transparent: true, opacity: .22, roughness: .15, depthWrite: false });
    box(3.68, 1.03, 2.44, .025, 2.06, 1, glass, scene, true);
    box(4.46, 1.03, 2.94, .44, 2.06, .025, glass, scene, true);
    for (const [x,z] of [[3.68,1.94],[3.68,2.94],[4.68,2.94],[4.24,2.94]]) cylinder(x, 1.04, z, .012, .012, 2.08, '#9caaa5');
    cylinder(4.6, 1.35, 2.35, .018, .018, .95, '#a2aaa0');
    box(4.46, 2.05, 2.35, .3, .035, .035, '#a2aaa0');
    cylinder(4.33, 2.025, 2.35, .12, .12, .03, '#a2aaa0');
    cylinder(4.12, .04, 2.44, .045, .045, .008, '#788c85');
  }
  function wineFridge() {
    // 약 65 cm 높이: 스타일러 높이(1.96 m)의 1/3. 같은 벽에 나란히 둔다.
    const fridge = new THREE.Group(); fridge.position.set(8.6, 0, 4.42); scene.add(fridge);
    const height = 1.96 / 3, shell = mat('#252d31', .35, .45);
    for (const x of [-.205, .205]) box(x, height / 2, 0, .03, height, .46, shell, fridge);
    for (const y of [.0175, height - .0175]) box(0, y, 0, .44, .035, .46, shell, fridge);
    box(0, height / 2, .215, .4, height - .06, .03, '#182024', fridge);
    for (const y of [.12, .28, .44]) {
      box(0, y, 0, .38, .015, .39, '#8d795b', fridge);
      for (const x of [-.085, .085]) {
        const bottle = cylinder(x, y + .065, 0, .037, .037, .24, '#345039', fridge); bottle.rotation.x = Math.PI / 2;
        const neck = cylinder(x, y + .065, -.15, .016, .016, .07, '#345039', fridge); neck.rotation.x = Math.PI / 2;
        box(x, y + .065, -.19, .028, .028, .018, '#97634d', fridge);
      }
    }
    const glass = new THREE.MeshStandardMaterial({ color: '#8dabb4', transparent: true, opacity: .27, roughness: .15, depthWrite: false });
    box(0, height / 2, -.238, .38, height - .07, .014, glass, fridge);
    box(.17, height / 2, -.26, .018, .24, .02, '#a6b2b3', fridge);
    box(0, height - .045, -.25, .16, .04, .012, '#182e3a', fridge);
    addGroupCollider(fridge);
  }
  function compactBathroom(x, z, w) {
    box(x + w - .32, .36, z + .38, .49, .7, .56, '#f3f1e7', scene, true);
    cylinder(x + w - .32, .74, z + .38, .22, .2, .08, '#f9f6ef');
    box(x + w - .32, 1.33, z + .08, .48, .64, .025, mat('#a6c0ba', .05, .6));
    cylinder(x + .44, .23, z + .48, .22, .18, .46, '#f5f2e9');
    box(x + .44, .55, z + .21, .37, .6, .18, '#eeeee7', scene, true);
  }
  function label(text, x, y, z, w, h, rotation = 0, parent = structure) {
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 128;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#6b7763'; ctx.font = '500 54px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 256, 64);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    mesh.position.set(x, y, z); mesh.rotation.y = rotation; parent.add(mesh);
  }

  // 같은 부모·재질·그림자 설정의 고정 부품만 묶어 행렬을 유지한다.
  // 문과 클릭 대상은 원래 Mesh를 유지하고 투명 물체는 개별 정렬을 보존한다.
  const batches = new Map();
  for (const mesh of boxMeshes) {
    if (mesh.parent === doorHinge || interactive.includes(mesh) || mesh.material.transparent) continue;
    const key = `${mesh.parent.uuid}/${mesh.material.uuid}/${mesh.castShadow}/${mesh.receiveShadow}`;
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(mesh);
  }
  for (const meshes of batches.values()) {
    if (meshes.length < 3) continue;
    const first = meshes[0], parent = first.parent;
    const instances = new THREE.InstancedMesh(boxGeometry, first.material, meshes.length);
    instances.castShadow = first.castShadow; instances.receiveShadow = first.receiveShadow;
    meshes.forEach((mesh, i) => { mesh.updateMatrix(); instances.setMatrixAt(i, mesh.matrix); parent.remove(mesh); });
    instances.instanceMatrix.needsUpdate = true;
    instances.computeBoundingBox(); instances.computeBoundingSphere(); parent.add(instances);
  }
  return { colliders, interactive, doorHinge, structure, ceilings, treeLights, star, sunlight };
}
