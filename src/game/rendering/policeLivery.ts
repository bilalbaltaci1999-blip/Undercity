import * as THREE from 'three';

/**
 * Creates a crisp Turkish police ("POLİS") door livery CanvasTexture with
 * reflective navy, white door panel, red/blue diagonal safety chevrons & badge.
 */
export function createPoliceDoorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext('2d')!;

  // White upper door body
  ctx.fillStyle = '#f2f4f8';
  ctx.fillRect(0, 0, c.width, c.height);

  // Deep Turkish police navy lower sill
  ctx.fillStyle = '#0f2547';
  ctx.fillRect(0, 128, c.width, 64);

  // Reflective blue & crimson racing safety stripes
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 108, c.width, 16);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, 124, c.width, 8);

  // Diagonal chevron accent on rear edge
  ctx.fillStyle = '#1d4ed8';
  ctx.beginPath();
  ctx.moveTo(410, 0);
  ctx.lineTo(455, 0);
  ctx.lineTo(420, 112);
  ctx.lineTo(375, 112);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.moveTo(458, 0);
  ctx.lineTo(486, 0);
  ctx.lineTo(451, 112);
  ctx.lineTo(423, 112);
  ctx.closePath();
  ctx.fill();

  // Crisp gold shield emblem + bold POLİS typography
  ctx.fillStyle = '#eab308';
  ctx.beginPath();
  ctx.moveTo(54, 34);
  ctx.lineTo(86, 34);
  ctx.lineTo(86, 72);
  ctx.lineTo(70, 92);
  ctx.lineTo(54, 72);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#0f2547';
  ctx.beginPath();
  ctx.arc(70, 60, 8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#0c1f3f';
  ctx.font = '800 66px "Oxanium", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('POLİS', 102, 62);

  // Subtle 112 call sign
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 24px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('112 · TRAFİK', 30, 160);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Creates a soft radial glow sprite texture for realistic emergency lightbar
 * halos and ground light pools.
 */
export function createLightHaloTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.28, 'rgba(255,255,255,0.45)');
  grad.addColorStop(0.65, 'rgba(255,255,255,0.09)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a sleek roof unit badge texture ("POLİS 01" / unit number).
 */
export function createPoliceRoofTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f2f4f8';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#0f2547';
  ctx.fillRect(0, 0, 256, 22);
  ctx.fillRect(0, 234, 256, 22);
  ctx.fillStyle = '#0f2547';
  ctx.font = '800 58px "Oxanium", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('POLİS', 128, 110);
  ctx.fillStyle = '#dc2626';
  ctx.font = '700 42px "JetBrains Mono", monospace';
  ctx.fillText('112', 128, 172);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
