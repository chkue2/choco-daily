import * as THREE from 'three';

// 외부 다운로드 없이 만드는 작은 반복 텍스처. 색과 표면 높이는 별도로 사용한다.
export function createSurfaces(renderer) {
  const anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const cache = new Map();
  let seed = 20261201;
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  function canvas(size) { const c = document.createElement('canvas'); c.width = c.height = size; return c; }
  function texture(source, color = false, repeat = 1) {
    const map = new THREE.CanvasTexture(source);
    map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(repeat, repeat);
    map.anisotropy = anisotropy;
    if (color) map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }
  const woodColor = canvas(1024), woodHeight = canvas(1024), woodRough = canvas(1024);
  const wc = woodColor.getContext('2d'), wh = woodHeight.getContext('2d'), wr = woodRough.getContext('2d');
  wc.fillStyle = '#c8ae89'; wc.fillRect(0, 0, 1024, 1024);
  wh.fillStyle = '#b8b8b8'; wh.fillRect(0, 0, 1024, 1024);
  wr.fillStyle = '#a9a9a9'; wr.fillRect(0, 0, 1024, 1024);
  for (let row = 0; row < 8; row++) {
    const y = row * 128, shade = random();
    wc.fillStyle = `rgba(${shade > .5 ? '255,230,184' : '100,65,35'},.10)`; wc.fillRect(0, y, 1024, 128);
    wc.fillStyle = '#7b604b60'; wc.fillRect(0, y, 1024, 2);
    wh.fillStyle = '#494949'; wh.fillRect(0, y, 1024, 2);
    wr.fillStyle = '#dddddd'; wr.fillRect(0, y, 1024, 2);
    const seam = row % 2 ? 310 : 720;
    wc.fillRect(seam, y, 2, 128); wh.fillRect(seam, y, 2, 128);
    for (let i = 0; i < 85; i++) {
      const gy = y + random() * 128, bend = (random() - .5) * 7;
      wc.strokeStyle = `rgba(95,62,35,${.025 + random() * .065})`; wc.lineWidth = .4 + random();
      wc.beginPath(); wc.moveTo(0, gy); wc.bezierCurveTo(240, gy + bend, 760, gy - bend, 1024, gy); wc.stroke();
      wh.strokeStyle = i % 2 ? '#afafaf' : '#c0c0c0'; wh.lineWidth = .6;
      wh.beginPath(); wh.moveTo(0, gy); wh.bezierCurveTo(240, gy + bend, 760, gy - bend, 1024, gy); wh.stroke();
    }
  }
  const weave = canvas(256), plaster = canvas(256), stone = canvas(256);
  const f = weave.getContext('2d'), p = plaster.getContext('2d'), s = stone.getContext('2d');
  f.fillStyle = '#cccccc'; f.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 4) for (let x = 0; x < 256; x += 4) {
    f.fillStyle = (x + y) % 8 ? '#b0b0b0' : '#ededed'; f.fillRect(x, y, 3, 1); f.fillRect(x + 1, y + 1, 1, 3);
  }
  p.fillStyle = '#f7f7f7'; p.fillRect(0, 0, 256, 256);
  s.fillStyle = '#d4d4d4'; s.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 18000; i++) {
    const x = random() * 256, y = random() * 256, shade = Math.floor(240 + random() * 15);
    p.fillStyle = `rgb(${shade},${shade},${shade})`; p.fillRect(x, y, 1, 1);
    s.fillStyle = i % 2 ? '#c9c9c9' : '#dfdfdf'; s.fillRect(x, y, 1, 1);
  }
  const woodMap = texture(woodColor, true), woodBump = texture(woodHeight), woodRoughness = texture(woodRough);
  const fabricBump = texture(weave, false, 5), plasterRoughness = texture(plaster, false, 8), stoneBump = texture(stone, false, 3);
  const fabricColors = new Set(['#c9bda6','#d2c7b1','#ded3bd','#e9e4d5','#f3efe4','#f4efdf','#182d50','#d8d4bd','#8f9d7c','#9ba88b']);
  const woodColors = new Set(['#9e7851','#6e5640','#b59871','#a8855e','#9f8463','#8d795b']);
  const plasterColors = new Set(['#f3f0e7','#f0eee4','#dfd9ca']);
  function material(color, roughness = .85, metalness = 0) {
    const key = `${color}/${roughness}/${metalness}`;
    if (cache.has(key)) return cache.get(key);
    const mat = new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: metalness > 0 ? .9 : .45 });
    if (metalness === 0 && fabricColors.has(color)) {
      mat.bumpMap = fabricBump; mat.bumpScale = .0018; mat.roughness = .95;
    } else if (metalness === 0 && woodColors.has(color)) {
      mat.bumpMap = woodBump; mat.bumpScale = .003; mat.roughnessMap = woodRoughness; mat.roughness = .82;
    } else if (plasterColors.has(color)) {
      // 평평한 벽의 법선을 요철로 흔들지 않고 거칠기 변화로만 벽지 질감을 표현한다.
      mat.roughnessMap = plasterRoughness; mat.roughness = 1;
    } else if (color === '#c4d0cd' || color === '#c1beb5') {
      mat.bumpMap = stoneBump; mat.bumpScale = .0008; mat.roughness = .43;
    }
    cache.set(key, mat); return mat;
  }
  const floorMaps = [woodMap, woodBump, woodRoughness].map(map => { const result = map.clone(); result.repeat.set(1 / 1.28, 1 / 1.28); return result; });
  const woodFloor = new THREE.MeshStandardMaterial({ map: floorMaps[0], bumpMap: floorMaps[1], bumpScale: .006, roughnessMap: floorMaps[2], roughness: .85, envMapIntensity: .55 });
  return { material, woodFloor };
}
