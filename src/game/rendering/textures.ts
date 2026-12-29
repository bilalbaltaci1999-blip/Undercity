import * as THREE from 'three';

export interface FacadeTextureSet {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(anisotropy, 8);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createGlassTowerTextures(anisotropy: number, seed: number): FacadeTextureSet {
  const [albedoC, aCtx] = makeCanvas(256, 256);
  const [emissC, eCtx] = makeCanvas(256, 256);

  // Dark architectural mullion background
  const baseTints = ['#1b2330', '#1f262f', '#1c242b', '#222832'];
  aCtx.fillStyle = baseTints[seed % baseTints.length];
  aCtx.fillRect(0, 0, 256, 256);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, 256, 256);

  const cols = 8;
  const rows = 16;
  const cw = 256 / cols;
  const ch = 256 / rows;

  for (let r = 0; r < rows; r++) {
    // Structural spandrel slab
    aCtx.fillStyle = '#0f131a';
    aCtx.fillRect(0, r * ch, 256, 3);
    for (let c = 0; c < cols; c++) {
      const h = ((r * 31 + c * 17 + seed * 53) % 97) / 97;
      const shade = 48 + Math.floor(h * 34);
      const blue = 68 + Math.floor(h * 45);
      aCtx.fillStyle = `rgb(${shade}, ${shade + 12}, ${blue})`;
      aCtx.fillRect(c * cw + 2, r * ch + 4, cw - 4, ch - 5);

      // Subtle vertical curtain highlight
      aCtx.fillStyle = `rgba(180,210,240,${0.05 + h * 0.08})`;
      aCtx.fillRect(c * cw + 2, r * ch + 4, 4, ch - 5);

      // Night window illumination
      if (h > 0.62) {
        const warm = h > 0.8 ? '#ffcf86' : h > 0.72 ? '#ffe5b8' : '#b7d5f0';
        eCtx.fillStyle = warm;
        eCtx.globalAlpha = 0.55 + (h - 0.62) * 1.1;
        eCtx.fillRect(c * cw + 3, r * ch + 5, cw - 6, ch - 7);
        eCtx.globalAlpha = 1;
      }
    }
  }

  return {
    map: finalizeTexture(albedoC, true, anisotropy, 1, 2),
    emissiveMap: finalizeTexture(emissC, true, anisotropy, 1, 2),
  };
}

export function createCommercialTextures(anisotropy: number, variant: number): FacadeTextureSet {
  const [albedoC, aCtx] = makeCanvas(256, 256);
  const [emissC, eCtx] = makeCanvas(256, 256);

  const wallColors = ['#5f646d', '#6e6a63', '#4e545e', '#767067'];
  aCtx.fillStyle = wallColors[variant % wallColors.length];
  aCtx.fillRect(0, 0, 256, 256);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, 256, 256);

  // Subtle concrete grain
  for (let i = 0; i < 600; i++) {
    const gx = (i * 73 + variant * 19) % 256;
    const gy = (i * 137 + variant * 43) % 256;
    aCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
    aCtx.fillRect(gx, gy, 3, 2);
  }

  const rows = 8;
  const cols = 4;
  const rh = 256 / rows;
  const cw = 256 / cols;

  for (let r = 0; r < rows; r++) {
    // Horizontal concrete cornice line
    aCtx.fillStyle = 'rgba(0,0,0,0.22)';
    aCtx.fillRect(0, r * rh, 256, 3);
    for (let c = 0; c < cols; c++) {
      const h = ((r * 41 + c * 29 + variant * 13) % 83) / 83;
      aCtx.fillStyle = '#1b2430';
      aCtx.fillRect(c * cw + 6, r * rh + 8, cw - 12, rh - 14);
      // Window divider
      aCtx.fillStyle = '#404754';
      aCtx.fillRect(c * cw + cw * 0.5 - 1, r * rh + 8, 2, rh - 14);

      if (h > 0.58) {
        eCtx.fillStyle = h > 0.78 ? '#ffd494' : '#d2e2f2';
        eCtx.globalAlpha = 0.72;
        eCtx.fillRect(c * cw + 7, r * rh + 9, cw - 14, rh - 16);
        eCtx.globalAlpha = 1;
      }
    }
  }

  return {
    map: finalizeTexture(albedoC, true, anisotropy, 1, 1.5),
    emissiveMap: finalizeTexture(emissC, true, anisotropy, 1, 1.5),
  };
}

export function createResidentialTextures(anisotropy: number, variant: number): FacadeTextureSet {
  const [albedoC, aCtx] = makeCanvas(256, 256);
  const [emissC, eCtx] = makeCanvas(256, 256);

  const stucco = ['#8c8378', '#7d7f82', '#917f6e', '#766b64', '#868b86'];
  aCtx.fillStyle = stucco[variant % stucco.length];
  aCtx.fillRect(0, 0, 256, 256);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, 256, 256);

  const rows = 6;
  const cols = 4;
  const rh = 256 / rows;
  const cw = 256 / cols;

  for (let r = 0; r < rows; r++) {
    // Floor balcony slab shadow
    aCtx.fillStyle = 'rgba(0,0,0,0.22)';
    aCtx.fillRect(0, r * rh + rh - 5, 256, 5);
    for (let c = 0; c < cols; c++) {
      const h = ((r * 23 + c * 37 + variant * 61) % 79) / 79;
      aCtx.fillStyle = '#20262f';
      aCtx.fillRect(c * cw + 12, r * rh + 10, cw - 24, rh - 20);
      // Warm sill
      aCtx.fillStyle = '#b4aba0';
      aCtx.fillRect(c * cw + 10, r * rh + rh - 10, cw - 20, 3);

      // Nighttime apartment glow
      if (h > 0.52) {
        eCtx.fillStyle = h > 0.72 ? '#ffca7a' : '#ffe2b0';
        eCtx.globalAlpha = 0.78;
        eCtx.fillRect(c * cw + 13, r * rh + 11, cw - 26, rh - 22);
        eCtx.globalAlpha = 1;
      }
    }
  }

  return {
    map: finalizeTexture(albedoC, true, anisotropy, 1, 1),
    emissiveMap: finalizeTexture(emissC, true, anisotropy, 1, 1),
  };
}

export function createIndustrialTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#474c54';
  ctx.fillRect(0, 0, 256, 256);

  // Corrugated vertical ribs
  for (let x = 0; x < 256; x += 8) {
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(x, 0, 3, 256);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(x + 4, 0, 2, 256);
  }
  // Rust / weathering band at base
  const grad = ctx.createLinearGradient(0, 190, 0, 256);
  grad.addColorStop(0, 'rgba(92,58,38,0)');
  grad.addColorStop(1, 'rgba(92,58,38,0.45)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 190, 256, 66);

  // Loading bay rolling door motif
  ctx.fillStyle = '#2d3238';
  ctx.fillRect(28, 130, 80, 124);
  ctx.fillStyle = '#3a4048';
  for (let y = 136; y < 250; y += 10) {
    ctx.fillRect(30, y, 76, 4);
  }
  // Safety yellow/black trim
  ctx.fillStyle = '#b45309';
  ctx.fillRect(24, 126, 88, 6);

  return finalizeTexture(c, true, anisotropy, 1, 1);
}

export function createAsphaltTexture(
  anisotropy: number,
  lanes: number,
  isHighway: boolean
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  // Base dark asphalt
  ctx.fillStyle = isHighway ? '#1f2228' : '#24272e';
  ctx.fillRect(0, 0, 256, 256);

  // Fine mineral aggregate noise
  for (let i = 0; i < 2200; i++) {
    const x = (i * 97) % 256;
    const y = (i * 151) % 256;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle darker tire wear tracks
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(42, 0, 32, 256);
  ctx.fillRect(182, 0, 32, 256);

  // Outer shoulder solid white lines
  ctx.fillStyle = 'rgba(235,238,242,0.75)';
  ctx.fillRect(8, 0, 5, 256);
  ctx.fillRect(243, 0, 5, 256);

  // Center line (double amber for arterial/highway, dashed white for small streets)
  if (lanes >= 4 || isHighway) {
    ctx.fillStyle = 'rgba(222,175,65,0.85)';
    ctx.fillRect(123, 0, 4, 256);
    ctx.fillRect(130, 0, 4, 256);

    // Extra lane dashes
    ctx.fillStyle = 'rgba(226,232,240,0.65)';
    for (let y = 12; y < 256; y += 64) {
      ctx.fillRect(66, y, 4, 30);
      ctx.fillRect(186, y, 4, 30);
    }
  } else {
    ctx.fillStyle = 'rgba(226,232,240,0.7)';
    for (let y = 14; y < 256; y += 64) {
      ctx.fillRect(126, y, 4, 32);
    }
  }

  return finalizeTexture(c, true, anisotropy, 1, 1);
}

export function createRunwayTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1200; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect((i * 83) % 256, (i * 193) % 256, 2, 3);
  }
  // White runway centerline dashes & edges
  ctx.fillStyle = 'rgba(240,242,245,0.9)';
  ctx.fillRect(10, 0, 8, 256);
  ctx.fillRect(238, 0, 8, 256);
  ctx.fillRect(124, 24, 8, 92);
  ctx.fillRect(124, 152, 8, 92);
  return finalizeTexture(c, true, anisotropy, 1, 1);
}

export function createSidewalkTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#5e626a';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= 128; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  for (let y = 0; y <= 128; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(128, y);
    ctx.stroke();
  }
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect((i * 47) % 128, (i * 71) % 128, 2, 2);
  }
  return finalizeTexture(c, true, anisotropy, 4, 4);
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.62)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.24)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBillboardTexture(
  anisotropy: number,
  title: string,
  subtitle: string,
  accentHex: string,
  bgHex: string
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 192);
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 192);

  // Diagonal architectural accent stripe
  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.moveTo(350, 0);
  ctx.lineTo(512, 0);
  ctx.lineTo(512, 192);
  ctx.lineTo(295, 192);
  ctx.closePath();
  ctx.fill();

  // Crisp subtle border
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 506, 186);

  // Brand typography
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 54px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 28, 78);

  ctx.fillStyle = 'rgba(241,245,249,0.82)';
  ctx.font = '500 22px system-ui, sans-serif';
  ctx.fillText(subtitle, 30, 134);

  return finalizeTexture(c, true, anisotropy, 1, 1);
}

export function createCrosswalkTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 128);
  ctx.clearRect(0, 0, 256, 128);
  ctx.fillStyle = 'rgba(238,242,246,0.88)';
  const stripes = 8;
  const sw = 256 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillRect(i * sw + 5, 10, sw - 11, 108);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = Math.min(anisotropy, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Ground-floor retail storefront texture with illuminated display windows,
 * glass doors, signage fascia, and warm interior reflections for eye-level street realism.
 */
export function createStorefrontTexture(anisotropy: number, variant: number): FacadeTextureSet {
  const [aC, aCtx] = makeCanvas(256, 128);
  const [eC, eCtx] = makeCanvas(256, 128);

  const trims = ['#222730', '#2b2624', '#1f2832', '#2b2226'];
  const fascia = ['#991b1b', '#1e3a5f', '#92400e', '#1f4e45'];
  aCtx.fillStyle = trims[variant % trims.length];
  aCtx.fillRect(0, 0, 256, 128);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, 256, 128);

  // Upper shop fascia sign band
  aCtx.fillStyle = fascia[variant % fascia.length];
  aCtx.fillRect(0, 8, 256, 22);
  aCtx.fillStyle = 'rgba(255,255,255,0.82)';
  aCtx.fillRect(16, 15, 76, 8);
  aCtx.fillRect(112, 16, 52, 6);
  eCtx.fillStyle = fascia[variant % fascia.length];
  eCtx.globalAlpha = 0.55;
  eCtx.fillRect(8, 10, 240, 18);
  eCtx.globalAlpha = 1;

  // 3 wide display windows & entrance door
  const bays = [10, 92, 174];
  for (let i = 0; i < bays.length; i++) {
    const x = bays[i];
    const w = 72;
    const isDoor = i === 1;
    // Warm lit shop interior
    const grad = aCtx.createLinearGradient(x, 38, x, 122);
    if (isDoor) {
      grad.addColorStop(0, '#364454');
      grad.addColorStop(1, '#1a2028');
    } else {
      grad.addColorStop(0, '#6a5b48');
      grad.addColorStop(0.55, '#3b3733');
      grad.addColorStop(1, '#1d1f24');
    }
    aCtx.fillStyle = grad;
    aCtx.fillRect(x, 38, w, 84);

    // Subtle glass sheen diagonal
    aCtx.fillStyle = 'rgba(210,230,255,0.12)';
    aCtx.beginPath();
    aCtx.moveTo(x + 8, 38);
    aCtx.lineTo(x + 28, 38);
    aCtx.lineTo(x + 12, 122);
    aCtx.lineTo(x, 122);
    aCtx.closePath();
    aCtx.fill();

    // Mullion frames
    aCtx.strokeStyle = '#14171d';
    aCtx.lineWidth = 3;
    aCtx.strokeRect(x, 38, w, 84);
    if (isDoor) {
      aCtx.fillStyle = '#9ca3af';
      aCtx.fillRect(x + w * 0.5 - 2, 38, 4, 84);
    }

    // Night emissive glow inside windows
    eCtx.fillStyle = isDoor ? '#dbeafe' : '#ffcf86';
    eCtx.globalAlpha = isDoor ? 0.38 : 0.72;
    eCtx.fillRect(x + 3, 41, w - 6, 78);
    eCtx.globalAlpha = 1;
  }

  return {
    map: finalizeTexture(aC, true, anisotropy, 1, 1),
    emissiveMap: finalizeTexture(eC, true, anisotropy, 1, 1),
  };
}

export function createHelipadTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#2d3138';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#e5e7eb';
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.moveTo(86, 68);
  ctx.lineTo(86, 188);
  ctx.moveTo(170, 68);
  ctx.lineTo(170, 188);
  ctx.moveTo(86, 128);
  ctx.lineTo(170, 128);
  ctx.stroke();

  return finalizeTexture(c, true, anisotropy, 1, 1);
}
