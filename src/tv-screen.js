import * as THREE from 'three';

// 외부 이미지나 Apple 기기 전용 글리프 없이 그리는 tvOS 홈 화면 표현.
// 실제 Apple TV 앱 실행/스트리밍 기능은 포함하지 않는다.
export function createTVScreenTexture(renderer) {
  const canvas = document.createElement('canvas');
  canvas.width = 1536; canvas.height = 864;
  const ctx = canvas.getContext('2d');
  const background = ctx.createLinearGradient(0, 0, 1536, 864);
  background.addColorStop(0, '#243653'); background.addColorStop(.5, '#11192c'); background.addColorStop(1, '#221c36');
  ctx.fillStyle = background; ctx.fillRect(0, 0, 1536, 864);
  const glow = ctx.createRadialGradient(1160, 190, 0, 1160, 190, 700);
  glow.addColorStop(0, '#55739b88'); glow.addColorStop(1, '#55739b00');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, 1536, 864);

  // roundRect, filter 등 브라우저별 차이가 있는 최신 Canvas API를 사용하지 않는다.
  function roundedRect(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function text(value, x, y, size, weight = 500, color = '#ffffff', align = 'left') {
    ctx.font = `${weight} ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(value, x, y);
  }
  text('홈', 108, 68, 30, 600);
  text('Apple TV', 108, 187, 86, 600);
  text('지금 시청하기', 112, 267, 32, 400, '#c2ccdf');
  roundedRect(108, 322, 180, 48, 24); ctx.fillStyle = '#ffffff22'; ctx.fill();
  text('Apple TV', 198, 346, 24, 500, '#ffffff', 'center');

  const apps = [
    { name: 'Apple TV', symbol: 'tv', color: '#111115' },
    { name: '음악', symbol: '♫', color: '#ed426b' },
    { name: '사진', color: '#f5f5f7' },
    { name: 'App Store', symbol: 'A', color: '#188be5' },
    { name: '팟캐스트', symbol: '◉', color: '#9756d8' },
    { name: '설정', symbol: '⚙', color: '#657080' },
  ];
  for (let i = 0; i < apps.length; i++) {
    const app = apps[i], x = 108 + i % 3 * 452, y = 425 + Math.floor(i / 3) * 211;
    ctx.save();
    if (i === 0) {
      ctx.shadowColor = '#00000080'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 10;
      roundedRect(x - 6, y - 6, 384, 157, 23); ctx.fillStyle = '#ffffff'; ctx.fill();
      ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    }
    roundedRect(x, y, 372, 145, 18); ctx.fillStyle = app.color; ctx.fill();
    if (app.name === '사진') {
      const colors = ['#f4be44', '#ed8e46', '#e76277', '#cd70a9', '#8790c7', '#66b4d0', '#71bd89', '#a9c76e'];
      for (let petal = 0; petal < 8; petal++) {
        ctx.save(); ctx.translate(x + 186, y + 72); ctx.rotate(petal * Math.PI / 4);
        ctx.globalAlpha = .85; ctx.fillStyle = colors[petal]; ctx.beginPath(); ctx.ellipse(0, -28, 19, 34, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
    } else text(app.symbol, x + 186, y + 74, 94, 600, '#ffffff', 'center');
    text(app.name, x + 186, y + 178, 25, 500, i === 0 ? '#ffffff' : '#c5cee0', 'center');
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return texture;
}
