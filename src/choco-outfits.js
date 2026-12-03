import * as THREE from 'three';

export const DEFAULT_OUTFIT = 'dots';
// GLB에는 나시 한 벌만 있다. 다른 선택은 이 메시의 표면 무늬를 바꾼다.
export const OUTFITS = [
  { id: 'dots', name: '흰색 땡땡이 나시', note: 'GLB 기본 의상', color: '#faf7ee' },
  { id: 'stripes', name: '기존 줄무늬옷', note: '나시에 줄무늬 적용', color: '#ddd9c9' },
  { id: 'pink', name: '분홍색 전신 패딩', note: '현재는 나시에 분홍 패딩 무늬 적용', color: '#e59bb2' },
  { id: 'donald', name: '베이지 도날드덕 나시', note: '나시에 오리 무늬 적용', color: '#dfcfae' },
  { id: 'leopard', name: '호피무늬 후리스', note: '현재는 나시에 호피 무늬 적용', color: '#b78c54' },
];

export function createOutfitMaterials(baseMaterial) {
  const cache = new Map([[DEFAULT_OUTFIT, baseMaterial]]);
  function get(id) {
    if (cache.has(id)) return cache.get(id);
    const outfit = OUTFITS.find(item => item.id === id);
    if (!outfit) return null;
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1024;
    const ctx = canvas.getContext('2d'), tau = Math.PI * 2;
    ctx.fillStyle = outfit.color; ctx.fillRect(0, 0, 1024, 1024);
    if (id === 'stripes') {
      ctx.fillStyle = '#34455a'; for (let y = 0; y < 1024; y += 72) ctx.fillRect(0, y, 1024, 20);
    } else if (id === 'pink') {
      for (let y = 0; y < 1024; y += 104) {
        ctx.fillStyle = '#d784a0'; ctx.fillRect(0, y, 1024, 4);
        ctx.fillStyle = '#f1bbcd'; ctx.fillRect(0, y + 8, 1024, 3);
      }
    } else if (id === 'leopard') {
      for (let i = 0; i < 180; i++) {
        const x = i * 137.5 % 1024, y = i * 83.3 % 1024;
        ctx.strokeStyle = '#49301f'; ctx.lineWidth = 8; ctx.beginPath();
        ctx.ellipse(x, y, 15 + i % 5, 11 + i % 4, i, 0, Math.PI * 1.75);
        ctx.fillStyle = '#9a683b'; ctx.fill(); ctx.stroke();
      }
    } else if (id === 'donald') {
      for (const x of [256, 768]) {
        ctx.save(); ctx.translate(x, 512); ctx.scale(1.5, 1.5);
        ctx.fillStyle = '#fffdf3'; ctx.beginPath(); ctx.ellipse(0, 0, 65, 72, 0, 0, tau); ctx.fill();
        ctx.fillStyle = '#376a9d'; ctx.fillRect(-56, -81, 112, 24);
        ctx.beginPath(); ctx.ellipse(0, -87, 49, 25, 0, 0, tau); ctx.fill();
        ctx.fillStyle = '#302b23'; for (const dx of [-18, 18]) { ctx.beginPath(); ctx.ellipse(dx, -13, 6, 15, 0, 0, tau); ctx.fill(); }
        ctx.fillStyle = '#e7ae38'; ctx.beginPath(); ctx.ellipse(0, 28, 52, 20, 0, 0, tau); ctx.fill();
        ctx.fillStyle = '#c94c48'; ctx.beginPath(); ctx.moveTo(-35, 74); ctx.lineTo(35, 103); ctx.lineTo(35, 74); ctx.lineTo(-35, 103); ctx.fill(); ctx.restore();
      }
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace; map.flipY = false;
    // GLTFLoader가 설정한 UV 채널·샘플링을 유지한다. 기본 도트는 원본 텍스처 사용.
    if (baseMaterial.map) {
      map.channel = baseMaterial.map.channel;
      map.magFilter = baseMaterial.map.magFilter; map.minFilter = baseMaterial.map.minFilter;
      map.anisotropy = baseMaterial.map.anisotropy;
      map.wrapS = baseMaterial.map.wrapS; map.wrapT = baseMaterial.map.wrapT;
      map.repeat.copy(baseMaterial.map.repeat); map.offset.copy(baseMaterial.map.offset);
      map.center.copy(baseMaterial.map.center); map.rotation = baseMaterial.map.rotation;
    }
    const material = baseMaterial.clone(); material.map = map;
    cache.set(id, material); return material;
  }
  function dispose() {
    for (const [id, material] of cache) {
      if (id === DEFAULT_OUTFIT) continue;
      material.map.dispose();
      material.dispose();
    }
    cache.clear();
  }
  return { get, dispose };
}
