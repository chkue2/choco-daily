import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createWorld } from './world.js';
import { createNavigation } from './navigation.js';
import { rooms, ENTRY, EYE_HEIGHT, DOOR, getRoomAt } from './layout.js';
import { createChoco, COMMANDS } from './choco.js';
import { OUTFITS } from './choco-model.js';
import { createGraphics } from './graphics.js';
import { createPettingInteraction } from './choco-petting.js';

const $ = selector => document.querySelector(selector);
const canvas = $('#scene');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#d9dfe3');
scene.fog = new THREE.Fog('#d9dfe3', 40, 90);
const camera = new THREE.PerspectiveCamera(65, 1, .05, 100);
scene.add(camera);
camera.rotation.order = 'YXZ';
// 후처리 뒤 FXAA를 적용하므로 기본 캔버스의 중복 MSAA는 사용하지 않는다.
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.08;
const world = createWorld(scene, renderer);
const navigation = createNavigation(world.colliders, () => world.doorHinge.rotation.y);
const orbit = new OrbitControls(camera, canvas);
orbit.enabled = false; orbit.enableDamping = true; orbit.dampingFactor = .08;
orbit.minDistance = 7; orbit.maxDistance = 25; orbit.maxPolarAngle = Math.PI / 2.16;
orbit.minPolarAngle = .15; orbit.enablePan = false;
const player = { x: ENTRY.x, z: ENTRY.z, yaw: Math.PI, pitch: -.08 };
let mode = 'walk', doorOpen = false, tour = null, destination = null;
let viewTransition = null, pendingTour = null, currentRoom = undefined, toastTimer, running = true;
let petFollow = false, petFollowPath = null, petFollowTimer = 0, pendingPetCommand = null;
let greetingSeen = false, greetingLook = false;
let lastTime = performance.now(), stepTime = 0, drag = null;
const keys = new Set();
const joystick = { x: 0, y: 0, pointer: null };
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const touchDevice = matchMedia('(pointer: coarse)').matches;
const loadingMessage = $('#loading p');
loadingMessage.textContent = '초코의 모델과 동작을 불러오고 있어요.';
const choco = await createChoco({ scene, camera, renderer, world, player, notify,
  onStatus: text => { $('#choco-status').textContent = text; },
  onModelProgress: (event, fallback) => {
    const label = fallback ? '기존 초코 모델을 내려받고 있어요.' : '초코 모델을 내려받고 있어요.';
    if (event.lengthComputable && event.total > 0) {
      const percent = Math.min(100, Math.floor(event.loaded / event.total * 100));
      loadingMessage.textContent = percent < 100 ? `${label} ${percent}%` : '초코의 모델과 동작을 준비하고 있어요.';
    } else {
      loadingMessage.textContent = `${label} ${(event.loaded / 1000000).toFixed(1)} MB`;
    }
  },
  onModelStage: stage => {
    if (stage === 'fallback') loadingMessage.textContent = '기존 초코 모델로 전환하고 있어요.';
    else if (stage === 'fur-binary') loadingMessage.textContent = '초코의 털 가닥을 내려받고 있어요.';
    else loadingMessage.textContent = '초코의 털 가닥과 동작을 준비하고 있어요.';
  },
});
const graphics = createGraphics({ renderer, scene, camera, sunlight: world.sunlight,
  onStats: ({fps,profile,ratio,automatic,post}) => {
    $('#render-stats').textContent = `${Math.round(fps)} FPS · ${automatic ? '자동 / ' : ''}${profile} · ${ratio.toFixed(2)}×${post ? '' : ' · 후처리 꺼짐'}`;
  },
  onFallback: () => {
    $('#postprocessing-enabled').checked = false; $('#postprocessing-enabled').disabled = true;
    notify('이 기기에서 후처리를 사용할 수 없어 기본 렌더링으로 전환했어요.');
  },
});
$('#graphics-quality').value = graphics.preference;
$('#graphics-quality').addEventListener('change', event => graphics.setPreference(event.target.value));
$('#postprocessing-enabled').addEventListener('change', event => graphics.setEnabled(event.target.checked));
$('#show-fps').addEventListener('change', event => { $('#render-stats').hidden = !event.target.checked; });

function isGroundView() { return mode === 'walk'; }
const petting = createPettingInteraction({ canvas, camera, world, choco, feedback: $('#petting-feedback'), hearts: $('#petting-hearts'),
  canInteract: () => isGroundView() && !viewTransition && $('#command-panel').hidden && $('#help').hidden,
  onStart: () => { stopTour(); keys.clear(); resetJoystick(); },
});
function syncAutonomyButton() {
  $('#autonomy-toggle').setAttribute('aria-pressed', String(choco.autonomyEnabled));
  $('#autonomy-toggle').textContent = choco.autonomyEnabled ? '자율 행동 켜짐' : '자율 행동 꺼짐';
}
syncAutonomyButton();
$('#autonomy-toggle').addEventListener('click', () => { petting.cancel(); choco.setAutonomy(!choco.autonomyEnabled); syncAutonomyButton(); });

function setPetFollow(enabled) {
  petFollow = enabled; petFollowPath = null; petFollowTimer = 0;
  $('#follow-choco').setAttribute('aria-pressed', String(enabled));
}
$('#follow-choco').addEventListener('click', () => {
  if (!isGroundView() || viewTransition) { notify('산책 화면에서 따라가기를 켜 주세요.'); return; }
  if (choco.holdingBall) { notify('공을 던진 뒤 초코를 따라가요.'); return; }
  petting.cancel(); const enabled = !petFollow; stopTour(); setPetFollow(enabled);
});
for (const outfit of OUTFITS) {
  const button = document.createElement('button'); button.type = 'button'; button.dataset.outfit = outfit.id;
  button.setAttribute('aria-pressed', String(choco.outfit === outfit.id));
  const swatch = document.createElement('span'); swatch.className = `outfit-swatch swatch-${outfit.id}`; swatch.style.setProperty('--outfit-color', outfit.color); swatch.setAttribute('aria-hidden','true');
  const label = document.createElement('span'); label.textContent = outfit.name;
  const note = document.createElement('small'); note.textContent = outfit.note; label.append(note); button.append(swatch,label); $('#outfit-commands').append(button);
}
$('#outfit-commands').addEventListener('click', event => {
  const button = event.target.closest('button[data-outfit]'); if (!button) return;
  choco.setOutfit(button.dataset.outfit);
  for (const item of $('#outfit-commands').querySelectorAll('button')) item.setAttribute('aria-pressed', String(item.dataset.outfit === choco.outfit));
});
$('.menu-tabs').addEventListener('click', event => {
  const button = event.target.closest('button[data-panel]'); if (!button) return;
  for (const tab of $('.menu-tabs').querySelectorAll('button')) tab.setAttribute('aria-pressed',String(tab === button));
  for (const panel of document.querySelectorAll('.menu-section')) panel.hidden = panel.id !== `${button.dataset.panel}-panel`;
});
function startPetCommand(id) {
  if (!COMMANDS[id]) return;
  if (viewTransition) { notify('화면 전환이 끝난 뒤 다시 불러 주세요.'); return; }
  if (mode === 'overview') { pendingPetCommand = id; setView('walk'); setMenu(false); return; }
  if (getRoomAt(player.x, player.z) === null) { notify('현관문을 열고 집 안에 들어온 뒤 초코를 불러 주세요.'); return; }
  petting.cancel(); stopTour(); keys.clear(); resetJoystick(); setMenu(false);
  choco.command(id); setPetFollow(id !== 'come' && id !== 'ball');
  canvas.focus({ preventScroll: true });
}
$('#pet-commands').addEventListener('click', event => { const button = event.target.closest('button[data-command]'); if(button) startPetCommand(button.dataset.command); });
function throwChocoBall() {
  if (mode !== 'walk' || viewTransition) return;
  if (tour) { notify('공간 이동이 끝난 뒤 공을 던져 주세요.'); return; }
  if (choco.throwBall()) { stopTour(); setPetFollow(true); }
}
$('#throw-ball').addEventListener('click', throwChocoBall);

function notify(message) {
  $('#toast').textContent = message; $('#toast').classList.add('visible');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 3500);
}
function setMenu(open) {
  if (open) petting.cancel();
  $('#command-panel').hidden = !open;
  $('#command-toggle').setAttribute('aria-expanded', String(open));
  $('#command-toggle').setAttribute('aria-label', open ? '초코 메뉴 닫기' : '초코 메뉴 열기');
}
$('#command-toggle').addEventListener('click', () => setMenu($('#command-panel').hidden));
$('#help-toggle').addEventListener('click', () => {
  petting.cancel();
  const open = $('#help').hidden;
  $('#help').hidden = !open; $('#help-toggle').setAttribute('aria-expanded', String(open));
});
$('#help-close').addEventListener('click', () => { $('#help').hidden = true; $('#help-toggle').setAttribute('aria-expanded', 'false'); });
$('#map-toggle').addEventListener('click', () => {
  const open = $('#map-content').hidden;
  $('#map-content').hidden = !open;
  $('#map-toggle').textContent = open ? '−' : '+';
  $('#map-toggle').setAttribute('aria-expanded', String(open));
  $('#map-toggle').setAttribute('aria-label', open ? '미니맵 접기' : '미니맵 펼치기');
});

function stopTour(message = false) {
  greetingLook = false;
  setPetFollow(false);
  const wasMoving = !!tour;
  tour = null; destination = null; $('#movement-status').hidden = true;
  if (message && wasMoving) notify('산책을 멈췄어요. 자유롭게 둘러보세요.');
}
$('#stop-tour').addEventListener('click', () => stopTour(true));
function nearDoor() { return Math.hypot(player.x - 2, player.z - DOOR.z) < 1.65; }
function toggleDoor(forceOpen = false) {
  if (!isGroundView() || viewTransition || (!nearDoor() && !forceOpen)) return;
  petting.cancel();
  if (tour && !forceOpen) { notify('이동을 멈춘 뒤 문을 닫아 주세요.'); return; }
  if (forceOpen && doorOpen) return true;
  // 여닫는 도중 문에 몸이 끼지 않도록 전체 회전 범위를 미리 검사한다.
  for (let i = 0; i <= 40; i++) {
    if (!choco.canDoorMove(-Math.PI / 2 * i / 40)) { notify('문 주변에 초코가 있어요. 다른 곳으로 불러 주세요.'); return false; }
    if (!navigation.canStand(player.x, player.z, -Math.PI / 2 * i / 40)) {
      notify('문에서 조금 떨어진 뒤 다시 눌러 주세요.'); return false;
    }
  }
  doorOpen = forceOpen || !doorOpen;
  $('#door-label').textContent = doorOpen ? '현관문 닫기' : '문고리 눌러 열기';
  if (doorOpen) notify('어서 오세요. 문 안으로 걸어 들어가 보세요.');
  return true;
}
$('#door-action').addEventListener('click', () => toggleDoor());

function targetYaw(x, z) { return Math.atan2(-(x - player.x), -(z - player.z)); }
function lerpAngle(from, to, amount) { const diff = Math.atan2(Math.sin(to - from), Math.cos(to - from)); return from + diff * amount; }
function applyWalkCamera(bob = 0) {
  camera.position.set(player.x, EYE_HEIGHT + bob, player.z);
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
}
applyWalkCamera();

function setView(next) {
  if (mode === next || viewTransition) return;
  petting.cancel(); stopTour(); keys.clear(); resetJoystick(); drag = null;
  const start = camera.position.clone(); const startQuaternion = camera.quaternion.clone();
  orbit.enabled = false; mode = next;
  const end = new THREE.Vector3(); const endQuaternion = new THREE.Quaternion();
  if (next === 'overview') {
    world.structure.scale.y = .28;
    world.ceilings.visible = false;
    end.set(15.2, 15.5, 18); orbit.target.set(5.2, 0, 4.9);
    const temp = camera.clone(); temp.position.copy(end); temp.lookAt(orbit.target); endQuaternion.copy(temp.quaternion);
    $('#place-title').textContent = '한눈에 담는 우리 집.';
    $('#place-description').textContent = '도면을 따라 만든 공간. 드래그해 다른 각도로 살펴보세요.';
    $('#room-label').textContent = '전체 조감도'; $('#view-label').textContent = 'FLOOR PLAN · 3D';
    $('#crosshair').hidden = true; $('#door-action').hidden = true;
    $('#joystick').style.visibility = 'hidden';
  } else {
    world.structure.scale.y = 1;
    world.ceilings.visible = true;
    end.set(player.x, EYE_HEIGHT, player.z);
    endQuaternion.setFromEuler(new THREE.Euler(player.pitch, player.yaw, 0, 'YXZ'));
    currentRoom = undefined; updatePlace();
    $('#crosshair').hidden = false; $('#joystick').style.visibility = '';
  }
  $('#walk-view').classList.toggle('selected', next === 'walk');
  $('#overview').classList.toggle('selected', next === 'overview');
  $('#walk-view').setAttribute('aria-pressed', String(next === 'walk'));
  $('#overview').setAttribute('aria-pressed', String(next === 'overview'));
  viewTransition = { start, end, startQuaternion, endQuaternion, elapsed: 0, duration: reducedMotion.matches ? .001 : .9 };
}
$('#overview').addEventListener('click', () => setView('overview'));
$('#walk-view').addEventListener('click', () => setView('walk'));

function startTour(id) {
  if (viewTransition) { notify('화면 전환이 끝난 뒤 공간을 선택해 주세요.'); return; }
  const room = rooms[id]; if (!room) return;
  if (mode === 'overview') { pendingTour = id; setView('walk'); setMenu(false); return; }
  petting.cancel(); stopTour();
  const target = { x: room.target[0], z: room.target[1] };
  // 문이 닫혀 있어도 열린 각도로 먼저 경로를 구한 뒤 안전하게 문을 연다.
  const path = navigation.findPath({ x: player.x, z: player.z }, target);
  if (!path) { notify('이 위치에서는 길을 찾지 못했어요. 조금 이동한 뒤 다시 선택해 주세요.'); return; }
  if (!doorOpen && !toggleDoor(true)) return;
  setMenu(false); keys.clear(); resetJoystick(); destination = id;
  if (reducedMotion.matches) {
    player.x = target.x; player.z = target.z; player.yaw = targetYaw(...room.look); player.pitch = -.03;
    destination = null; updatePlace(); notify(`${room.name}에 도착했어요.`); return;
  }
  tour = path;
  $('#destination-status').textContent = `${room.name}(으)로 걸어가는 중`;
  $('#movement-status').hidden = false;
  canvas.focus({ preventScroll: true });
}
$('#room-commands').addEventListener('click', event => {
  const button = event.target.closest('button[data-room]'); if (button) startTour(button.dataset.room);
});

function updatePlace() {
  if (!isGroundView()) return;
  const id = getRoomAt(player.x, player.z);
  if (id === currentRoom) return;
  currentRoom = id;
  const room = rooms[id];
  $('#place-title').textContent = room ? room.title : '집에 오신 걸 환영해요.';
  $('#place-description').textContent = room ? room.description : '문고리를 눌러, 집 안으로 들어가 보세요.';
  $('#room-label').textContent = room ? room.name : '현관 앞';
  $('#view-label').textContent = 'EYE LEVEL · 1.62 m';
}

const movementKeys = ['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];
document.addEventListener('keydown', event => {
  if (event.target instanceof HTMLElement && event.target.matches('input,textarea,select,[contenteditable=true]')) return;
  if (event.code === 'Escape') {
    petting.cancel(); pendingTour = null; pendingPetCommand = null;
    setMenu(false); $('#help-close').click(); stopTour(true);
    return;
  }
  if (event.code === 'Space' && choco.holdingBall && event.target === canvas) { event.preventDefault(); if (!event.repeat) throwChocoBall(); return; }
  if (event.code === 'KeyE' && !event.repeat) { toggleDoor(); return; }
  if (!isGroundView() || viewTransition || !movementKeys.includes(event.code)) return;
  event.preventDefault(); petting.cancel(); keys.add(event.code); stopTour();
});
document.addEventListener('keyup', event => keys.delete(event.code));
window.addEventListener('blur', () => { petting.cancel(); keys.clear(); drag = null; resetJoystick(); });
document.addEventListener('visibilitychange', () => {
  petting.cancel();
  keys.clear(); resetJoystick(); drag = null; lastTime = performance.now();
  cadenceTime = null; graphics.resetMetrics();
  if (!document.hidden && running && !frameId) frameId = requestAnimationFrame(frame);
});

canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0 || !isGroundView() || viewTransition || drag || petting.active) return;
  if (petting.begin(event)) return;
  canvas.focus({ preventScroll: true }); canvas.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0, startX: event.clientX, startY: event.clientY };
});
canvas.addEventListener('pointermove', event => {
  if (petting.move(event)) return;
  if (!drag || event.pointerId !== drag.id || !isGroundView()) return;
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  drag.distance += Math.abs(dx) + Math.abs(dy);
  if (drag.distance > 5) stopTour();
  player.yaw -= dx * .0035; player.pitch = THREE.MathUtils.clamp(player.pitch - dy * .0035, -1.15, 1.15);
  drag.x = event.clientX; drag.y = event.clientY;
});
function endDrag(event) {
  if (petting.end(event)) return;
  if (!drag || drag.id !== event.pointerId) return;
  const click = drag.distance < 8 && event.type === 'pointerup';
  drag = null;
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  if (!click || !nearDoor() || !isGroundView()) return;
  const rect = canvas.getBoundingClientRect();
  pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  if (raycaster.intersectObjects(world.interactive).length) toggleDoor();
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('lostpointercapture', event => { petting.end(event); drag = null; });

function resetJoystick() {
  joystick.x = 0; joystick.y = 0; joystick.pointer = null;
  $('#joystick-knob').style.transform = '';
}
function moveJoystick(event) {
  if (joystick.pointer !== event.pointerId) return;
  const rect = $('#joystick').getBoundingClientRect();
  let x = event.clientX - rect.left - rect.width / 2, y = event.clientY - rect.top - rect.height / 2;
  const length = Math.hypot(x, y), limit = 31;
  if (length > limit) { x *= limit / length; y *= limit / length; }
  joystick.x = x / limit; joystick.y = y / limit;
  $('#joystick-knob').style.transform = `translate(${x}px,${y}px)`;
}
$('#joystick').addEventListener('pointerdown', event => {
  if (!isGroundView() || viewTransition || joystick.pointer !== null) return;
  petting.cancel();
  joystick.pointer = event.pointerId; $('#joystick').setPointerCapture(event.pointerId); stopTour(); moveJoystick(event);
});
$('#joystick').addEventListener('pointermove', moveJoystick);
for (const type of ['pointerup','pointercancel','lostpointercapture']) $('#joystick').addEventListener(type, event => { if (joystick.pointer === event.pointerId) resetJoystick(); });

function movePlayer(dx, dz) {
  // 낮은 FPS에서도 얇은 벽을 건너뛰지 않도록 짧은 구간으로 나눠 이동한다.
  const count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / .045));
  let moved = false;
  for (let i = 0; i < count; i++) {
    if (navigation.canStand(player.x + dx / count, player.z + dz / count)) {
      player.x += dx / count; player.z += dz / count;
      moved ||= Math.hypot(dx, dz) > .0001;
      continue;
    }
    if (navigation.canStand(player.x + dx / count, player.z)) { player.x += dx / count; moved ||= Math.abs(dx) > .0001; }
    if (navigation.canStand(player.x, player.z + dz / count)) { player.z += dz / count; moved ||= Math.abs(dz) > .0001; }
  }
  return moved;
}
function advanceWalk(dt) {
  let moving = false;
  if (tour && world.doorHinge.rotation.y < -1.54) {
    const point = tour[0], dx = point.x - player.x, dz = point.z - player.z, distance = Math.hypot(dx, dz);
    if (distance < .025) {
      // 다음 선분도 탐색 시의 시작점에서 출발하도록 오차를 누적하지 않는다.
      if (!navigation.lineClear(player, point)) { stopTour(); notify('앞이 막혀 이동을 멈췄어요.'); return; }
      player.x = point.x; player.z = point.z;
      tour.shift();
      if (!tour.length) {
        const room = rooms[destination];
        player.yaw = targetYaw(...room.look); player.pitch = -.03;
        notify(`${room.name}에 도착했어요.`); stopTour();
      }
    } else {
      player.yaw = lerpAngle(player.yaw, targetYaw(point.x, point.z), 1 - Math.exp(-dt * 5));
      player.pitch = THREE.MathUtils.lerp(player.pitch, -.035, 1 - Math.exp(-dt * 4));
      const step = Math.min(distance, 1.3 * dt);
      moving = movePlayer(dx / distance * step, dz / distance * step);
      if (!moving) { stopTour(); notify('앞이 막혀 이동을 멈췄어요. 공간을 다시 선택해 주세요.'); }
    }
  } else if (petFollow) {
    moving = advancePetFollow(dt);
  } else if (!tour) {
    let forward = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown')) - joystick.y;
    let right = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft')) + joystick.x;
    const length = Math.hypot(forward, right);
    if (length > 0) {
      forward /= Math.max(1, length); right /= Math.max(1, length);
      const speed = 1.65 * dt;
      moving = movePlayer((-Math.sin(player.yaw) * forward + Math.cos(player.yaw) * right) * speed, (-Math.cos(player.yaw) * forward - Math.sin(player.yaw) * right) * speed);
    }
  }
  if (moving) stepTime += dt * 7;
  applyWalkCamera(moving && !reducedMotion.matches ? Math.sin(stepTime) * .012 : 0);
  updatePlace();
  $('#door-action').hidden = !nearDoor() || !!tour;
}

function advancePetFollow(dt) {
  const position = choco.position;
  petFollowTimer -= dt;
  if (petFollowTimer <= 0) {
    petFollowTimer = .8; petFollowPath = null;
    if (Math.hypot(position.x - player.x, position.z - player.z) > 1.35) {
      search: for (const distance of [1.25,1.6,.95]) for (const offset of [0,.7,-.7,1.4,-1.4,Math.PI]) {
        const angle = choco.model.root.rotation.y + Math.PI + offset;
        const target = {x: position.x + Math.sin(angle) * distance,z: position.z + Math.cos(angle) * distance};
        if (!navigation.canStand(target.x,target.z)) continue;
        const path = navigation.findPath({x:player.x,z:player.z}, target, world.doorHinge.rotation.y);
        if (path) { petFollowPath = path; break search; }
      }
    }
  }
  let moving = false;
  if (petFollowPath?.length && Math.hypot(position.x-player.x,position.z-player.z) > 1.05) {
    const target=petFollowPath[0],dx=target.x-player.x,dz=target.z-player.z,distance=Math.hypot(dx,dz);
    if(distance<.04)petFollowPath.shift();
    else{const step=Math.min(distance,dt*1.5);moving=movePlayer(dx/distance*step,dz/distance*step);}
  }
  player.yaw=lerpAngle(player.yaw,targetYaw(position.x,position.z),1-Math.exp(-dt*5));
  const distance=Math.max(.35,Math.hypot(position.x-player.x,position.z-player.z));
  const pitch=-Math.atan2(EYE_HEIGHT-(position.y+choco.focusHeight),distance);
  player.pitch=THREE.MathUtils.lerp(player.pitch,THREE.MathUtils.clamp(pitch,-1.15,.6),1-Math.exp(-dt*5));
  return moving;
}

function resize() {
  petting.cancel();
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return;
  camera.aspect = width / height; camera.updateProjectionMatrix();
  graphics.resize(width, height);
}
window.addEventListener('resize', resize);
resize(); updatePlace();
canvas.addEventListener('webglcontextlost', event => {
  event.preventDefault(); petting.cancel(); running = false; stopTour();
  choco.model.dispose();
  $('#error').hidden = false;
  $('#error-message').textContent = '그래픽 연결이 중단되었어요. 다른 그래픽 앱을 닫은 뒤 다시 불러와 주세요.';
});
let frameId = null, cadenceTime = null;
function frame(time) {
  frameId = null;
  if (!running || document.hidden) return;
  // 90/120 Hz 디스플레이에서도 목표는 초당 60회. 시뮬레이션은 실제 경과 시간 사용.
  const interval = 1000 / 60;
  if (cadenceTime !== null) {
    const elapsed = time - cadenceTime;
    if (elapsed < interval - .75) { frameId = requestAnimationFrame(frame); return; }
    cadenceTime += interval * Math.max(1, Math.floor((elapsed + .75) / interval));
  } else cadenceTime = time;
  const dt = Math.min((time - lastTime) / 1000, .045); lastTime = time;
  const desiredAngle = doorOpen ? -Math.PI / 2 : 0;
  const nextAngle = THREE.MathUtils.lerp(world.doorHinge.rotation.y, desiredAngle, reducedMotion.matches ? 1 : 1 - Math.exp(-dt * 4.5));
  // 애니메이션 중 문에 접근하더라도 문짝이 몸을 뚫고 지나가지 않는다.
  if ((!isGroundView() || navigation.canStand(player.x, player.z, nextAngle)) && choco.canDoorMove(nextAngle)) world.doorHinge.rotation.y = nextAngle;
  choco.update(dt);
  if (choco.greeting && !greetingSeen) { greetingSeen = true; greetingLook = true; }
  if (greetingLook && isGroundView() && !viewTransition && !drag && !keys.size) {
    const position = choco.position, distance = Math.max(.4,Math.hypot(position.x-player.x,position.z-player.z));
    player.yaw = lerpAngle(player.yaw,targetYaw(position.x,position.z),1-Math.exp(-dt*3));
    player.pitch = THREE.MathUtils.lerp(player.pitch,-Math.atan2(EYE_HEIGHT-(position.y+choco.focusHeight),distance),1-Math.exp(-dt*3));
    if (!choco.greeting) greetingLook = false;
  }
  if (viewTransition) {
    viewTransition.elapsed += dt;
    const t = Math.min(1, viewTransition.elapsed / viewTransition.duration), ease = t * t * (3 - 2 * t);
    camera.position.lerpVectors(viewTransition.start, viewTransition.end, ease);
    camera.quaternion.slerpQuaternions(viewTransition.startQuaternion, viewTransition.endQuaternion, ease);
    if (t === 1) {
      viewTransition = null; orbit.enabled = mode === 'overview';
      if (pendingTour) { const id = pendingTour; pendingTour = null; startTour(id); }
      if (pendingPetCommand) { const id = pendingPetCommand; pendingPetCommand = null; startPetCommand(id); }
    }
  } else if (mode === 'overview') orbit.update();
  else advanceWalk(dt);
  choco.syncHand(mode === 'walk' && !viewTransition);
  $('#throw-ball').hidden = !choco.holdingBall || mode !== 'walk' || !!viewTransition || !!tour;
  $('#map-choco').setAttribute('transform', `translate(${choco.position.x * 50} ${choco.position.z * 50})`);
  $('#map-player').setAttribute('transform', `translate(${player.x * 50} ${player.z * 50}) rotate(${-player.yaw * 180 / Math.PI})`);
  if (!reducedMotion.matches) {
    for (let i = 0; i < world.treeLights.length; i++) world.treeLights[i].material.emissiveIntensity = 1.1 + Math.sin(time * .0018 + i) * .25;
  }
  petting.update(time);
  graphics.render(time);
  graphics.recordFrame(time);
  frameId = requestAnimationFrame(frame);
}
frameId = requestAnimationFrame(frame);
$('#loading').hidden = true;
if (touchDevice) $('#door-label').textContent = '문고리를 눌러 열기';
