import * as THREE from 'three';
import { DOOR, WALL_HEIGHT } from './layout.js';

// 고밀도 스킨 메시 대신 작은 머리 구와 가구 경계 상자로 접촉을 판단한다.
export function createPettingInteraction({ canvas, camera, world, choco, feedback, hearts, canInteract, onStart }) {
  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
  const sphere = new THREE.Sphere(new THREE.Vector3(), .12);
  const hit = new THREE.Vector3(), obstruction = new THREE.Vector3(), box = new THREE.Box3();
  const localRay = new THREE.Ray(), inverseDoor = new THREE.Matrix4();
  const projectedHead = new THREE.Vector3();
  let gesture = null;
  function cancel() {
    const previous = gesture; gesture = null;
    choco.endPetting(); feedback.hidden = true; hearts.hidden = true; hearts.replaceChildren(); canvas.classList.remove('is-petting');
    if (previous && canvas.hasPointerCapture(previous.id)) canvas.releasePointerCapture(previous.id);
  }
  function show(event) {
    const rect = canvas.getBoundingClientRect();
    feedback.style.left = `${Math.max(8, Math.min(rect.width - 158, event.clientX - rect.left + 14))}px`;
    feedback.style.top = `${Math.max(8, Math.min(rect.height - 50, event.clientY - rect.top - 45))}px`;
    feedback.hidden = false;
  }
  function emitHeart() {
    if (hearts.childElementCount >= 12) return;
    const heart = document.createElement('span'); heart.className = 'pet-heart'; heart.textContent = '🤎';
    heart.style.setProperty('--heart-x', `${Math.round(Math.random() * 80 - 40)}px`);
    heart.style.setProperty('--heart-drift', `${Math.round(Math.random() * 36 - 18)}px`);
    heart.style.setProperty('--heart-rise', `${Math.round(65 + Math.random() * 55)}px`);
    heart.style.fontSize = `${Math.round(21 + Math.random() * 8)}px`;
    heart.addEventListener('animationend', () => heart.remove(), { once: true }); hearts.append(heart);
  }
  return {
    get active() { return !!gesture; },
    begin(event) {
      if (gesture || !canInteract() || event.button !== 0 || !event.isPrimary) return false;
      const rect = canvas.getBoundingClientRect();
      pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
      camera.updateWorldMatrix(true, false); choco.model.root.updateWorldMatrix(true, true);
      raycaster.setFromCamera(pointer, camera);
      choco.model.head.getWorldPosition(sphere.center); sphere.center.y += .025;
      if (!raycaster.ray.intersectSphere(sphere, hit)) return false;
      const distance = raycaster.ray.origin.distanceTo(hit);
      if (distance > 2) return false;
      for (const collider of world.colliders) {
        box.min.set(collider.x1, collider.y1 ?? 0, collider.z1);
        box.max.set(collider.x2, collider.y2 ?? WALL_HEIGHT, collider.z2);
        if (raycaster.ray.intersectBox(box, obstruction) && raycaster.ray.origin.distanceTo(obstruction) < distance - .015) return false;
      }
      world.doorHinge.updateWorldMatrix(true, false);
      inverseDoor.copy(world.doorHinge.matrixWorld).invert(); localRay.copy(raycaster.ray).applyMatrix4(inverseDoor);
      box.min.set(.02, 0, -.04); box.max.set(DOOR.x2 - DOOR.x1 - .02, 2.08, .04);
      if (localRay.intersectBox(box, obstruction)) {
        obstruction.applyMatrix4(world.doorHinge.matrixWorld);
        if (raycaster.ray.origin.distanceTo(obstruction) < distance - .015) return false;
      }
      if (!choco.beginPetting()) return false;
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, startedAt: performance.now(), emitted: 0 };
      onStart(); canvas.classList.add('is-petting'); canvas.focus({ preventScroll: true }); canvas.setPointerCapture(event.pointerId); show(event); return true;
    },
    move(event) {
      if (!gesture || gesture.id !== event.pointerId) return false;
      if (!canInteract() || !choco.isPetting) { cancel(); return true; }
      choco.stroke((event.clientX - gesture.x) / 80, (event.clientY - gesture.y) / 80); show(event); return true;
    },
    end(event) {
      if (!gesture || gesture.id !== event.pointerId) return false;
      cancel(); return true;
    },
    update(now) {
      if (!gesture) return;
      if (!canInteract() || !choco.isPetting) { cancel(); return; }
      const elapsed = (now - gesture.startedAt) / 1000;
      if (elapsed < 3) return;
      camera.updateWorldMatrix(true, false);
      choco.model.head.getWorldPosition(projectedHead); projectedHead.y += .09; projectedHead.project(camera);
      if (projectedHead.z < -1 || projectedHead.z > 1 || Math.abs(projectedHead.x) > 1.1 || Math.abs(projectedHead.y) > 1.1) {
        hearts.hidden = true; return;
      }
      const rect = canvas.getBoundingClientRect();
      hearts.style.left = `${(projectedHead.x * .5 + .5) * rect.width}px`;
      hearts.style.top = `${(-projectedHead.y * .5 + .5) * rect.height}px`; hearts.hidden = false;
      // 프레임이 늦어져도 밀린 하트를 한꺼번에 대량 생성하지 않는다.
      const count = Math.floor((elapsed - 3) / .24) + 1;
      if (gesture.emitted < count) { emitHeart(); gesture.emitted = count; }
    },
    cancel,
  };
}
