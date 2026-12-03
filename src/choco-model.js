import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createOutfitMaterials, DEFAULT_OUTFIT, OUTFITS } from './choco-outfits.js';

export { DEFAULT_OUTFIT, OUTFITS } from './choco-outfits.js';

const STRAND_MODEL_PATH = './assets/choco/strands/choco-strand-base.glb';
const FALLBACK_MODEL_PATH = './assets/choco/choco-v2.glb';
const FUR_PROFILE = 'detail';
const POSES = { stand: 'Idle', sit: 'Sit', curl: 'SleepCurl', side: 'SleepSide', prone: 'Prone', pickup: 'Pickup' };
// 이 GLB의 제작 메타데이터 값. 보폭은 실측이 아닌 제작상의 가정이다.
const STRIDES = { Walk: .12, Trot: .18 };
const PICKUP_ATTACH_TIME = 1.44;
const JUMP_LIFT = .115;
const clamp = THREE.MathUtils.clamp;

export async function createChocoModel(options) {
  try {
    return await loadChocoModel(STRAND_MODEL_PATH, options, true);
  } catch (error) {
    console.warn(`초코 가닥 모델(${FUR_PROFILE})을 준비하지 못해 기존 모델로 전환합니다.`, error);
    options.onStage?.('fallback');
    return loadChocoModel(FALLBACK_MODEL_PATH, options, false);
  }
}

async function loadChocoModel(path, { renderer, camera, sunlight, onProgress, onStage }, withFur) {
  let gltf;
  let model;
  let fur;
  let stage = 'glb';
  try {
    const url = new URL(path, import.meta.url).href;
    gltf = await new GLTFLoader().loadAsync(url, event => onProgress?.(event, !withFur));
    stage = 'rig';
    model = buildChocoModel(gltf);
    if (withFur) {
      stage = 'fur-module';
      onStage?.(stage);
      // 모듈 자체를 불러오지 못해도 기존 GLB로 시작할 수 있어야 한다.
      const { attachChocoFur } = await import('./assets/choco/strands/choco-fur.mjs');
      const visual = gltf.scene;
      fur = await attachChocoFur(renderer, visual, {
        profile: FUR_PROFILE,
        onStage(nextStage) { stage = nextStage; onStage?.(stage); },
      });
      stage = 'fur-gpu';
      onStage?.(stage);
      const direction = sunlight.getWorldPosition(new THREE.Vector3())
        .sub(sunlight.target.getWorldPosition(new THREE.Vector3()));
      const key = new THREE.Color(1, 1, 1).lerp(sunlight.color, 0.55)
        .multiplyScalar(sunlight.intensity * 0.45);
      fur.setLighting({ direction, key });
      prepareFurShaders(renderer, camera, fur.mesh);
    } else if (renderer.getContext().isContextLost()) {
      stage = 'gpu-context';
      throw new Error('그래픽 연결이 중단되었어요. 다시 불러와 주세요.');
    }
    const scenes = gltf.scenes;
    const disposeRuntime = model.dispose;
    let disposed = false;
    model.dispose = () => {
      if (disposed) return;
      disposed = true;
      fur?.dispose();
      fur = null;
      disposeRuntime();
      disposeScenes(scenes);
    };
    gltf = null;
    return model;
  } catch (error) {
    fur?.dispose();
    model?.dispose();
    if (gltf) disposeScenes(gltf.scenes);
    throw new Error(`[${stage}] ${path} (${error?.message ?? error})`, { cause: error });
  }
}

function prepareFurShaders(renderer, camera, mesh) {
  const parent = mesh.parent;
  const probe = new THREE.Scene();
  const linearTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const savedTarget = renderer.getRenderTarget();
  const savedAutoClear = renderer.autoClear;
  const savedDebug = { ...renderer.debug };
  const instanceCount = mesh.geometry.instanceCount;
  const gl = renderer.getContext();
  let shaderError;
  try {
    probe.add(mesh);
    // 가닥을 그리지 않고 프로그램의 첫 사용과 텍스처 업로드를 시작한다.
    mesh.geometry.instanceCount = 0;
    renderer.autoClear = false;
    renderer.debug.checkShaderErrors = true;
    renderer.debug.onShaderError = (context, program, vertex, fragment) => {
      const logs = [context.getProgramInfoLog(program), context.getShaderInfoLog(vertex), context.getShaderInfoLog(fragment)];
      shaderError = logs.filter(Boolean).join('\n') || '털 셰이더를 링크할 수 없어요.';
    };
    // 후처리의 선형 타깃과 후처리를 끈 AgX 캔버스는 다른 프로그램을 쓴다.
    for (const target of [linearTarget, null]) {
      renderer.setRenderTarget(target);
      renderer.render(probe, camera);
      if (shaderError) throw new Error(shaderError);
      const error = gl.getError();
      if (error !== gl.NO_ERROR || gl.isContextLost()) {
        throw new Error(`털 GPU 초기화 오류 (WebGL 0x${error.toString(16)})`);
      }
    }
  } finally {
    parent.add(mesh);
    mesh.geometry.instanceCount = instanceCount;
    Object.assign(renderer.debug, savedDebug);
    renderer.autoClear = savedAutoClear;
    renderer.setRenderTarget(savedTarget);
    linearTarget.dispose();
  }
}

function disposeScenes(scenes) {
  const geometries = new Set(), materials = new Set(), textures = new Set(), skeletons = new Set(), images = new Set();
  for (const scene of scenes) {
    scene.removeFromParent();
    scene.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      if (object.material) for (const material of [].concat(object.material)) materials.add(material);
      if (object.skeleton) skeletons.add(object.skeleton);
    });
  }
  for (const material of materials) {
    for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    material.dispose();
  }
  for (const texture of textures) {
    images.add(texture.source.data);
    texture.dispose();
  }
  for (const geometry of geometries) geometry.dispose();
  for (const skeleton of skeletons) skeleton.dispose();
  for (const image of images) image?.close?.();
}

function buildChocoModel(gltf) {
  const root = new THREE.Group(), visual = gltf.scene; root.name = 'ChocoRuntime'; root.add(visual);
  const head = visual.getObjectByName('Head');
  const tailBase = visual.getObjectByName('TailBase');
  const blinkMeshes = [];
  const mouth = visual.getObjectByName('MouthSocket'), paws = visual.getObjectByName('PawsSocket');
  const clothing = visual.getObjectByName('Choco_Web_Clothing_WhiteDotTank');
  const clips = new Map(gltf.animations.map(clip => [clip.name, clip]));
  for (const name of [...new Set([...Object.values(POSES), 'Walk', 'Trot', 'Jump'])]) {
    if (!clips.has(name)) throw new Error(`초코 GLB에 ${name} 애니메이션이 없어요.`);
  }
  if (!head || !mouth || !paws || !clothing?.isMesh) throw new Error('초코 GLB의 머리·공 부착점·의상 구조가 예상과 달라요.');
  visual.traverse(object => {
    if (!object.isMesh) return;
    object.receiveShadow = true;
    object.castShadow = ['Choco_Web_Body', 'Choco_Web_Head', 'Choco_Web_Tail', 'Choco_Web_Clothing_WhiteDotTank'].includes(object.name);
    // 정적인 바인드 포즈 경계로 누운 모델이나 움직이는 얼굴이 잘리지 않도록 한다.
    object.frustumCulled = false;
    if (object.morphTargetDictionary?.Blink !== undefined) blinkMeshes.push(object);
  });
  if (Array.isArray(clothing.material)) throw new Error('초코 의상 재질 구조가 예상과 달라요.');
  const baseClothingMaterial = clothing.material;
  const outfitMaterials = createOutfitMaterials(baseClothingMaterial);
  let outfit = DEFAULT_OUTFIT;
  function setOutfit(id) {
    if (!OUTFITS.some(item => item.id === id)) return;
    clothing.material = outfitMaterials.get(id); outfit = id;
  }

  const mixer = new THREE.AnimationMixer(visual);
  // 꼬리 회전만 별도 액션으로 분리해 보행 배속과 독립적으로 재생한다.
  const tailTargets = new Set();
  for (const name of ['TailBase', 'TailMid', 'TailTip']) {
    const bone = visual.getObjectByName(name);
    if (bone) { tailTargets.add(bone.name); tailTargets.add(bone.uuid); }
  }
  const actions = new Map(), tailActions = new Map();
  const isTailRotation = track => {
    const binding = THREE.PropertyBinding.parseTrackName(track.name);
    return binding.propertyName === 'quaternion' && tailTargets.has(binding.nodeName);
  };
  for (const [name, clip] of clips) {
    const rotations = clip.tracks.filter(isTailRotation);
    const body = clip.tracks.filter(track => !isTailRotation(track));
    actions.set(name, mixer.clipAction(new THREE.AnimationClip(name, clip.duration, body)));
    if (rotations.length) tailActions.set(name, mixer.clipAction(new THREE.AnimationClip(`${name}:Tail`, clip.duration, rotations)));
  }
  // 수면 방향은 예전 도형의 각도가 아니라 실제 클립의 머리·입 위치로 계산한다.
  const restReferences = new Map();
  const point = new THREE.Vector3();
  for (const [pose, name] of [['curl', 'SleepCurl'], ['side', 'SleepSide']]) {
    mixer.stopAllAction();
    actions.get(name).reset().play(); tailActions.get(name)?.reset().play(); mixer.update(0); root.updateWorldMatrix(true, true);
    const offset = root.worldToLocal(head.getWorldPosition(new THREE.Vector3()));
    const tip = root.worldToLocal(mouth.getWorldPosition(new THREE.Vector3()));
    const facing = tip.sub(offset); facing.y = 0; facing.normalize();
    restReferences.set(pose, { offset, facing });
  }
  mixer.stopAllAction();
  let activeName = 'Idle', active = actions.get(activeName);
  let activeTail = tailActions.get(activeName);
  active.reset().play(); activeTail?.reset().play(); mixer.update(0); root.updateWorldMatrix(true, true);
  const focusHeight = clamp(root.worldToLocal(head.getWorldPosition(point)).y, .22, .38);
  const oldPosition = root.position.clone(), baseHead = head.quaternion.clone();
  const baseTail = tailBase?.quaternion.clone();
  const parentRotation = new THREE.Quaternion(), rootRotation = new THREE.Quaternion(), extraRotation = new THREE.Quaternion();
  const axis = new THREE.Vector3(), headPosition = new THREE.Vector3();
  let lookYaw = 0, lookPitch = 0, petWeight = 0, petYaw = 0, petPitch = 0;

  function select(name, blend = .2) {
    if (name === activeName) return;
    const previous = active, next = actions.get(name);
    const previousTail = activeTail, nextTail = tailActions.get(name);
    // 명령을 연속 선택해도 전환 중인 클립이 무제한으로 누적되지 않게 한다.
    for (const action of actions.values()) if (action !== previous && action !== next) action.stop();
    next.reset().setEffectiveWeight(1).setEffectiveTimeScale(1);
    if (STRIDES[name] && STRIDES[activeName]) next.time = previous.time / previous.getClip().duration * next.getClip().duration;
    if (name === 'Jump' || name === 'Pickup') { next.setLoop(THREE.LoopOnce, 1); next.clampWhenFinished = true; }
    else { next.setLoop(THREE.LoopRepeat, Infinity); next.clampWhenFinished = false; }
    next.play(); previous.crossFadeTo(next, blend, false);
    for (const action of tailActions.values()) if (action !== previousTail && action !== nextTail) action.stop();
    if (nextTail) {
      nextTail.reset().setEffectiveWeight(1).setEffectiveTimeScale(1);
      if (previousTail && STRIDES[name] && STRIDES[activeName]) nextTail.time = previousTail.time / previousTail.getClip().duration * nextTail.getClip().duration;
      if (name === 'Jump' || name === 'Pickup') { nextTail.setLoop(THREE.LoopOnce, 1); nextTail.clampWhenFinished = true; }
      else { nextTail.setLoop(THREE.LoopRepeat, Infinity); nextTail.clampWhenFinished = false; }
      nextTail.play();
      if (previousTail) previousTail.crossFadeTo(nextTail, blend, false);
    } else if (previousTail) previousTail.fadeOut(blend);
    activeName = name; active = next; activeTail = nextTail;
  }

  function getRestYaw(pose, target) {
    const reference = restReferences.get(pose);
    if (!reference) return root.rotation.y;
    const offset = reference.offset.clone().multiply(root.scale), facing = reference.facing;
    const dx = target.x - root.position.x, dz = target.z - root.position.z;
    const projection = offset.x * facing.x + offset.z * facing.z;
    const along = -projection + Math.sqrt(Math.max(0, projection ** 2 + dx ** 2 + dz ** 2 - offset.x ** 2 - offset.z ** 2));
    return Math.atan2(dx, dz) - Math.atan2(offset.x + along * facing.x, offset.z + along * facing.z);
  }

  function animate(dt, time, { pose = 'stand', moving = false, yaw = 0, lookAt = null, jumpPhase = null, pickupTime = 0, petting = null } = {}) {
    const distance = Math.hypot(root.position.x - oldPosition.x, root.position.z - oldPosition.z);
    oldPosition.copy(root.position); root.rotation.y = yaw;
    const speed = distance / Math.max(dt, .001);
    const walking = pose === 'stand' && moving && jumpPhase === null && distance < .2;
    let name = POSES[pose] ?? 'Idle';
    if (jumpPhase !== null) name = 'Jump';
    else if (walking) name = speed > .24 ? 'Trot' : 'Walk';
    select(name, jumpPhase !== null ? .1 : .2);
    // additive 시선 회전을 복구한 뒤 베이크된 본·Blink·의상 보정 모프를 적용한다.
    head.quaternion.copy(baseHead);
    if (tailBase) tailBase.quaternion.copy(baseTail);
    visual.position.y = 0;
    active.paused = name === 'Jump' || name === 'Pickup';
    if (name === 'Jump') {
      const p = clamp(jumpPhase, 0, 1);
      // 컨트롤러의 준비/비행/착지를 GLB의 .20/.72 구간에 맞춘다.
      const phase = p < .15 ? p / .15 * .2 : p < .8 ? .2 + (p - .15) / .65 * .52 : .72 + (p - .8) / .2 * .28;
      active.time = Math.min(phase * active.getClip().duration, active.getClip().duration - 1e-6);
      const flight = clamp((phase - .2) / .52, 0, 1);
      // GLB에도 포함된 수직 도약을 빼서 게임의 포물선 높이와 중복되지 않게 한다.
      visual.position.y = -JUMP_LIFT * Math.sin(Math.PI * flight);
    } else if (name === 'Pickup') {
      active.time = clamp(pickupTime, 0, active.getClip().duration - 1e-6);
    } else if (STRIDES[name]) {
      active.setEffectiveTimeScale(speed * active.getClip().duration / (STRIDES[name] * root.scale.x));
    } else active.setEffectiveTimeScale(1);
    if (activeTail) {
      activeTail.paused = active.paused;
      if (active.paused) activeTail.time = active.time;
      // 다리는 실제 보폭에 맞추되 꼬리는 속보 .45배·보행 .6배로 천천히 흔든다.
      activeTail.setEffectiveTimeScale(name === 'Trot' ? .45 : name === 'Walk' ? .6 : 1);
    }
    mixer.update(dt); baseHead.copy(head.quaternion);
    if (tailBase) baseTail.copy(tailBase.quaternion);
    // 웅크림·옆으로 눕기와 공 줍기에는 추가 시선 회전을 적용하지 않는다.
    const tracking = lookAt && pose !== 'curl' && pose !== 'side' && pose !== 'pickup' && jumpPhase === null;
    let targetYaw = 0, targetPitch = 0;
    if (tracking) {
      root.updateWorldMatrix(true, true); head.getWorldPosition(headPosition);
      const dx = lookAt.x - headPosition.x, dz = lookAt.z - headPosition.z;
      targetYaw = clamp(Math.atan2(Math.sin(Math.atan2(dx, dz) - yaw), Math.cos(Math.atan2(dx, dz) - yaw)), -.45, .45);
      targetPitch = clamp(-Math.atan2(lookAt.y - headPosition.y, Math.max(.2, Math.hypot(dx, dz))) * .4, -.35, .18);
    }
    const damping = 1 - Math.exp(-dt * 8);
    lookYaw = THREE.MathUtils.lerp(lookYaw, targetYaw, damping); lookPitch = THREE.MathUtils.lerp(lookPitch, targetPitch, damping);
    petWeight = THREE.MathUtils.lerp(petWeight, petting ? 1 : 0, damping);
    petYaw = THREE.MathUtils.lerp(petYaw, petting?.x ?? 0, damping);
    petPitch = THREE.MathUtils.lerp(petPitch, petting?.y ?? 0, damping);
    const asleep = pose === 'curl' || pose === 'side';
    const extraYaw = clamp(lookYaw + (asleep ? 0 : petYaw * .12 * petWeight), -.5, .5);
    const extraPitch = clamp(lookPitch + (asleep ? 0 : (petPitch * .06 + .025 * Math.sin(time * 3)) * petWeight), -.38, .22);
    if (Math.abs(extraYaw) + Math.abs(extraPitch) > 1e-5) {
      head.parent.getWorldQuaternion(parentRotation).invert(); root.getWorldQuaternion(rootRotation);
      axis.set(0, 1, 0).applyQuaternion(parentRotation);
      head.quaternion.premultiply(extraRotation.setFromAxisAngle(axis, extraYaw));
      axis.set(1, 0, 0).applyQuaternion(rootRotation).applyQuaternion(parentRotation);
      head.quaternion.premultiply(extraRotation.setFromAxisAngle(axis, extraPitch));
    }
    if (petWeight > .001) {
      for (const mesh of blinkMeshes) {
        const index = mesh.morphTargetDictionary.Blink;
        mesh.morphTargetInfluences[index] = Math.max(mesh.morphTargetInfluences[index], .82 * petWeight);
      }
      if (tailBase) {
        tailBase.parent.getWorldQuaternion(parentRotation).invert();
        axis.set(0, 1, 0).applyQuaternion(parentRotation);
        tailBase.quaternion.premultiply(extraRotation.setFromAxisAngle(axis, Math.sin(time * 12) * (asleep ? .05 : .18) * petWeight));
      }
    }
  }
  return {
    root, head, mouth, paws, focusHeight, animate, setOutfit, getRestYaw,
    dispose() {
      root.removeFromParent();
      mixer.stopAllAction();
      mixer.uncacheRoot(visual);
      clothing.material = baseClothingMaterial;
      outfitMaterials.dispose();
    },
    pickupAttachTime: PICKUP_ATTACH_TIME, jumpDuration: clips.get('Jump').duration,
    getMouthPosition: target => mouth.getWorldPosition(target),
    getPawsPosition: target => paws.getWorldPosition(target),
    get outfit() { return outfit; },
  };
}
