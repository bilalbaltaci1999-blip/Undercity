import * as THREE from 'three';

export interface FacadeTextureSet {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap?: THREE.CanvasTexture;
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

function drawVerticalAO(ctx: CanvasRenderingContext2D, w: number, h: number, baseAlpha = 0.28): void {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, 'rgba(0,0,0,0.08)');
  grad.addColorStop(0.18, 'rgba(0,0,0,0)');
  grad.addColorStop(0.75, 'rgba(0,0,0,0.04)');
  grad.addColorStop(1, `rgba(0,0,0,${baseAlpha})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

export function createGlassTowerTextures(anisotropy: number, seed: number): FacadeTextureSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [emissC, eCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  // Distinct metropolitan glass curtain-wall palettes: sapphire, smoked steel, bronze, emerald, silver, obsidian
  const palettes: Array<{ frame: string; r: number; g: number; b: number; spandrel: string }> = [
    { frame: '#161e2b', r: 42, g: 66, b: 96, spandrel: '#0e1520' },
    { frame: '#1c2128', r: 58, g: 69, b: 82, spandrel: '#12161c' },
    { frame: '#231f1b', r: 74, g: 68, b: 60, spandrel: '#161310' },
    { frame: '#152224', r: 40, g: 68, b: 72, spandrel: '#0d1719' },
    { frame: '#232830', r: 76, g: 88, b: 102, spandrel: '#191d24' },
    { frame: '#13161c', r: 34, g: 40, b: 52, spandrel: '#0c0e13' },
  ];
  const pal = palettes[seed % palettes.length];

  aCtx.fillStyle = pal.frame;
  aCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);
  // High roughness on opaque mullions & spandrel bands (matte aluminum/concrete ~0.72)
  rCtx.fillStyle = 'rgb(185,185,185)';
  rCtx.fillRect(0, 0, size, size);

  const cols = 10;
  const rows = 20;
  const cw = size / cols;
  const ch = size / rows;

  for (let r = 0; r < rows; r++) {
    const isMechBand = r === 9 || r === 19;
    // Structural spandrel slab band
    aCtx.fillStyle = pal.spandrel;
    aCtx.fillRect(0, r * ch, size, isMechBand ? ch - 2 : 5);
    if (isMechBand) {
      // Louvered mechanical ventilation slats
      for (let ly = r * ch + 3; ly < (r + 1) * ch - 2; ly += 4) {
        aCtx.fillStyle = 'rgba(255,255,255,0.06)';
        aCtx.fillRect(0, ly, size, 1.5);
        aCtx.fillStyle = 'rgba(0,0,0,0.28)';
        aCtx.fillRect(0, ly + 1.5, size, 1.5);
      }
      continue;
    }

    // Subtle interior floor tint per level so facades feel organically occupied
    const floorLitBias = (((r * 19 + seed * 37) % 100) / 100) * 0.22;
    for (let c = 0; c < cols; c++) {
      const h = ((r * 31 + c * 17 + seed * 53) % 97) / 97;
      const h2 = ((r * 13 + c * 43 + seed * 29) % 89) / 89;
      const delta = (h - 0.5) * 28;
      const rr = Math.max(16, Math.min(180, Math.round(pal.r + delta)));
      const gg = Math.max(20, Math.min(195, Math.round(pal.g + delta + 4)));
      const bb = Math.max(24, Math.min(210, Math.round(pal.b + delta + 8)));

      const wx = c * cw + 3;
      const wy = r * ch + 6;
      const ww = cw - 6;
      const wh = ch - 7;

      // Sky-reflection gradient inside each glass pane
      const paneGrad = aCtx.createLinearGradient(wx, wy, wx, wy + wh);
      paneGrad.addColorStop(0, `rgb(${Math.min(230, rr + 26)},${Math.min(235, gg + 28)},${Math.min(245, bb + 34)})`);
      paneGrad.addColorStop(0.58, `rgb(${rr},${gg},${bb})`);
      paneGrad.addColorStop(1, `rgb(${Math.max(10, rr - 14)},${Math.max(12, gg - 14)},${Math.max(14, bb - 12)})`);
      aCtx.fillStyle = paneGrad;
      aCtx.fillRect(wx, wy, ww, wh);

      // Subtle interior blind/curtain horizontal shade on ~40% of offices
      if (h2 > 0.6) {
        aCtx.fillStyle = 'rgba(210,205,195,0.16)';
        aCtx.fillRect(wx, wy, ww, wh * (0.28 + (h2 - 0.6) * 0.8));
      }

      // Vertical edge specular reflection streak
      aCtx.fillStyle = `rgba(210,230,255,${0.05 + h * 0.08})`;
      aCtx.fillRect(wx, wy, 4, wh);

      // Smooth reflective roughness on glass pane (~0.10 - 0.22)
      const rv = 24 + Math.floor(h2 * 30);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(wx, wy, ww, wh);

      // Crisp night window illumination (mix of warm offices, cool monitors, partial lit bays)
      if (h + floorLitBias > 0.68) {
        const isWarm = h2 > 0.42;
        eCtx.fillStyle = isWarm ? (h2 > 0.72 ? '#ffcf86' : '#ffe6bc') : '#b8daf5';
        eCtx.globalAlpha = 0.48 + h * 0.42;
        eCtx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        // Subtle dark desk/partition silhouette inside lit offices
        if (h2 > 0.3 && h2 < 0.65) {
          eCtx.fillStyle = '#181410';
          eCtx.globalAlpha = 0.32;
          eCtx.fillRect(wx + 1, wy + wh * 0.62, ww * 0.55, wh * 0.36);
        }
        eCtx.globalAlpha = 1;
      }
    }
  }

  // Slight vertical structural mullion emphasis
  aCtx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let c = 0; c < cols; c += 2) {
    aCtx.fillRect(c * cw, 0, 2, size);
  }

  drawVerticalAO(aCtx, size, size, 0.24);

  return {
    map: finalizeTexture(albedoC, true, anisotropy, 1, 1.5),
    emissiveMap: finalizeTexture(emissC, true, anisotropy, 1, 1.5),
    roughnessMap: finalizeTexture(roughC, false, anisotropy, 1, 1.5),
  };
}

export function createCommercialTextures(anisotropy: number, variant: number): FacadeTextureSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [emissC, eCtx] = makeCanvas(size, size);

  // Travertine limestone, precast panel, cool concrete, sandstone, slate retail, Art-Deco warm taupe
  const wallColors = ['#6b6e74', '#7e786e', '#565d68', '#837667', '#4b5059', '#6e655c'];
  const baseHex = wallColors[variant % wallColors.length];
  aCtx.fillStyle = baseHex;
  aCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Architectural stone/concrete panel joints & mineral grain
  for (let i = 0; i < 2400; i++) {
    const gx = (i * 73 + variant * 19) % size;
    const gy = (i * 137 + variant * 43) % size;
    aCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.038)' : 'rgba(0,0,0,0.055)';
    aCtx.fillRect(gx, gy, 4, 3);
  }

  const isRibbon = variant % 3 === 1;
  const rows = 10;
  const cols = 6;
  const rh = size / rows;
  const cw = size / cols;

  for (let r = 0; r < rows; r++) {
    // Deep floor cornice ledge & cast shadow band
    aCtx.fillStyle = 'rgba(255,255,255,0.08)';
    aCtx.fillRect(0, r * rh, size, 3);
    aCtx.fillStyle = 'rgba(0,0,0,0.28)';
    aCtx.fillRect(0, r * rh + 3, size, 4);

    if (isRibbon) {
      // Continuous horizontal ribbon window office facade
      const wy = r * rh + 12;
      const wh = rh - 20;
      const g = aCtx.createLinearGradient(0, wy, 0, wy + wh);
      g.addColorStop(0, '#2c3d52');
      g.addColorStop(1, '#18202c');
      aCtx.fillStyle = g;
      aCtx.fillRect(0, wy, size, wh);
      // Dark window sill highlight
      aCtx.fillStyle = '#9aa0a8';
      aCtx.fillRect(0, wy + wh, size, 3);

      for (let c = 0; c < cols; c++) {
        aCtx.fillStyle = '#38404d';
        aCtx.fillRect(c * cw, wy, 4, wh);
        const h = ((r * 41 + c * 29 + variant * 13) % 83) / 83;
        if (h > 0.56) {
          eCtx.fillStyle = h > 0.78 ? '#ffd494' : '#cfe3f7';
          eCtx.globalAlpha = 0.58 + (h - 0.56) * 0.65;
          eCtx.fillRect(c * cw + 5, wy + 2, cw - 7, wh - 4);
          eCtx.globalAlpha = 1;
        }
      }
    } else {
      // Punched architectural window grid with lintels, frames & recessed glass
      for (let c = 0; c < cols; c++) {
        const h = ((r * 41 + c * 29 + variant * 13) % 83) / 83;
        const wx = c * cw + 9;
        const wy = r * rh + 12;
        const ww = cw - 18;
        const wh = rh - 20;

        // Recessed shadow surround
        aCtx.fillStyle = 'rgba(0,0,0,0.32)';
        aCtx.fillRect(wx - 2, wy - 2, ww + 4, wh + 3);
        const g = aCtx.createLinearGradient(wx, wy, wx, wy + wh);
        g.addColorStop(0, '#2e3e52');
        g.addColorStop(0.65, '#19222e');
        g.addColorStop(1, '#121821');
        aCtx.fillStyle = g;
        aCtx.fillRect(wx, wy, ww, wh);
        // Center mullion
        aCtx.fillStyle = '#474f5c';
        aCtx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
        // Stone sill ledge
        aCtx.fillStyle = 'rgba(220,216,208,0.45)';
        aCtx.fillRect(wx - 3, wy + wh, ww + 6, 4);

        if (h > 0.58) {
          eCtx.fillStyle = h > 0.78 ? '#ffd494' : '#cfe2f2';
          eCtx.globalAlpha = 0.68;
          eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
          eCtx.globalAlpha = 1;
        }
      }
    }
  }

  // Subtle vertical pilasters
  aCtx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let c = 0; c <= cols; c += 3) {
    aCtx.fillRect(c * cw - 3, 0, 6, size);
  }

  drawVerticalAO(aCtx, size, size, 0.3);

  return {
    map: finalizeTexture(albedoC, true, anisotropy, 1, 1.3),
    emissiveMap: finalizeTexture(emissC, true, anisotropy, 1, 1.3),
  };
}

export function createResidentialTextures(anisotropy: number, variant: number): FacadeTextureSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [emissC, eCtx] = makeCanvas(size, size);

  // Mediterranean warm stucco, urban plaster, terracotta brick, sage plaster, pale stone
  const stucco = ['#9a8f82', '#878a8e', '#9e8670', '#7e6f66', '#8d948a', '#9c7864'];
  aCtx.fillStyle = stucco[variant % stucco.length];
  aCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Fine plaster / brick texture variation
  const isBrick = variant % 6 === 3 || variant % 6 === 5;
  if (isBrick) {
    aCtx.fillStyle = 'rgba(0,0,0,0.14)';
    for (let by = 0; by < size; by += 10) {
      aCtx.fillRect(0, by, size, 1.5);
      const off = (by / 10) % 2 === 0 ? 0 : 12;
      for (let bx = off; bx < size; bx += 24) {
        aCtx.fillRect(bx, by, 1.5, 10);
      }
    }
  } else {
    for (let i = 0; i < 2000; i++) {
      const gx = (i * 89 + variant * 31) % size;
      const gy = (i * 127 + variant * 17) % size;
      aCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.045)';
      aCtx.fillRect(gx, gy, 3, 3);
    }
  }

  const rows = 8;
  const cols = 4;
  const rh = size / rows;
  const cw = size / cols;

  for (let r = 0; r < rows; r++) {
    // Balcony slab shadow line
    aCtx.fillStyle = 'rgba(0,0,0,0.22)';
    aCtx.fillRect(0, r * rh + rh - 8, size, 8);
    aCtx.fillStyle = 'rgba(255,255,255,0.12)';
    aCtx.fillRect(0, r * rh + rh - 10, size, 2);

    for (let c = 0; c < cols; c++) {
      const h = ((r * 23 + c * 37 + variant * 61) % 79) / 79;
      const h2 = ((r * 17 + c * 53 + variant * 19) % 71) / 71;
      const wx = c * cw + 22;
      const wy = r * rh + 12;
      const ww = cw - 44;
      const wh = rh - 28;

      // Dark shutter/trim recess
      aCtx.fillStyle = '#38322e';
      aCtx.fillRect(wx - 4, wy - 3, ww + 8, wh + 4);
      // Window glazing
      aCtx.fillStyle = '#1f2833';
      aCtx.fillRect(wx, wy, ww, wh);
      // Cross-mullion window frame
      aCtx.fillStyle = '#c8c0b4';
      aCtx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
      aCtx.fillRect(wx, wy + wh * 0.45, ww, 2);
      // Balcony railing bars
      if (h2 > 0.45) {
        aCtx.fillStyle = 'rgba(30,34,40,0.75)';
        aCtx.fillRect(wx - 10, wy + wh - 10, ww + 20, 2);
        for (let rx = wx - 10; rx <= wx + ww + 10; rx += 8) {
          aCtx.fillRect(rx, wy + wh - 10, 1.5, 10);
        }
      }
      // Small exterior AC condenser box occasionally
      if (h2 > 0.72) {
        aCtx.fillStyle = '#c7c5be';
        aCtx.fillRect(wx + ww + 6, wy + wh - 14, 13, 10);
        aCtx.fillStyle = '#2d3138';
        aCtx.fillRect(wx + ww + 8, wy + wh - 12, 6, 6);
      }
      // Stone window sill
      aCtx.fillStyle = '#c9bfb3';
      aCtx.fillRect(wx - 5, wy + wh, ww + 10, 4);

      // Warm cozy apartment glow at night
      if (h > 0.48) {
        eCtx.fillStyle = h > 0.74 ? '#ffca7a' : '#ffe4b5';
        eCtx.globalAlpha = 0.76;
        eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        eCtx.globalAlpha = 1;
      }
    }
  }

  drawVerticalAO(aCtx, size, size, 0.28);

  return {
    map: finalizeTexture(albedoC, true, anisotropy, 1, 1),
    emissiveMap: finalizeTexture(emissC, true, anisotropy, 1, 1),
  };
}

export function createIndustrialTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#4c525c';
  ctx.fillRect(0, 0, size, size);

  // Corrugated vertical steel ribs
  for (let x = 0; x < size; x += 10) {
    ctx.fillStyle = 'rgba(255,255,255,0.065)';
    ctx.fillRect(x, 0, 3, size);
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(x + 5, 0, 2.5, size);
  }

  // Concrete lower knee wall
  ctx.fillStyle = '#62666d';
  ctx.fillRect(0, 396, size, 116);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(0, 392, size, 6);

  // Clerestory translucent industrial strip windows
  for (let x = 24; x < size; x += 120) {
    ctx.fillStyle = '#253242';
    ctx.fillRect(x, 82, 86, 44);
    ctx.strokeStyle = '#1e2228';
    ctx.lineWidth = 4;
    ctx.strokeRect(x, 82, 86, 44);
    ctx.fillStyle = 'rgba(200,220,240,0.16)';
    ctx.fillRect(x + 4, 86, 78, 12);
  }

  // Rust / weathering band at base
  const grad = ctx.createLinearGradient(0, 370, 0, size);
  grad.addColorStop(0, 'rgba(92,58,38,0)');
  grad.addColorStop(1, 'rgba(84,52,32,0.48)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 370, size, 142);

  // Twin corrugated loading bay rolling doors
  for (const dx of [46, 294]) {
    ctx.fillStyle = '#282d34';
    ctx.fillRect(dx, 260, 152, 248);
    ctx.fillStyle = '#3c434d';
    for (let y = 268; y < 502; y += 14) {
      ctx.fillRect(dx + 4, y, 144, 5);
    }
    // Safety yellow/black dock lintel stripe
    ctx.fillStyle = '#d97706';
    ctx.fillRect(dx - 8, 250, 168, 12);
    ctx.fillStyle = '#18181b';
    for (let sx = dx - 6; sx < dx + 154; sx += 24) {
      ctx.fillRect(sx, 250, 12, 12);
    }
  }

  drawVerticalAO(ctx, size, size, 0.25);
  return finalizeTexture(c, true, anisotropy, 1, 1);
}

export function createAsphaltTexture(
  anisotropy: number,
  lanes: number,
  isHighway: boolean
): THREE.CanvasTexture {
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = isHighway ? '#303642' : '#383e4a';
  ctx.fillRect(0, 0, size, size);

  // Rich mineral aggregate grain
  for (let i = 0; i < 6500; i++) {
    const x = (i * 97 + (i % 13) * 7) % size;
    const y = (i * 151 + (i % 11) * 19) % size;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.048)' : 'rgba(0,0,0,0.09)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle dark asphalt repair patch
  ctx.fillStyle = 'rgba(18,20,24,0.34)';
  ctx.fillRect(62, 120, 92, 66);
  ctx.strokeStyle = 'rgba(12,13,16,0.5)';
  ctx.lineWidth = 3;
  ctx.strokeRect(62, 120, 92, 66);

  // Dual tire wear tracks per direction
  ctx.fillStyle = 'rgba(0,0,0,0.14)';
  ctx.fillRect(72, 0, 56, size);
  ctx.fillRect(160, 0, 56, size);
  ctx.fillRect(296, 0, 56, size);
  ctx.fillRect(384, 0, 56, size);

  // Subtle tar-sealed longitudinal hairline crack
  ctx.strokeStyle = 'rgba(10,11,14,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(148, 0);
  ctx.lineTo(158, 128);
  ctx.lineTo(142, 268);
  ctx.lineTo(152, 410);
  ctx.lineTo(148, size);
  ctx.stroke();

  // Outer shoulder solid white lines
  ctx.fillStyle = 'rgba(241,245,249,0.92)';
  ctx.fillRect(14, 0, 10, size);
  ctx.fillRect(size - 24, 0, 10, size);

  // Center & lane divider markings
  if (lanes >= 4 || isHighway) {
    ctx.fillStyle = 'rgba(245,190,66,0.96)';
    ctx.fillRect(243, 0, 9, size);
    ctx.fillRect(260, 0, 9, size);

    ctx.fillStyle = 'rgba(236,242,248,0.85)';
    for (let y = 20; y < size; y += 128) {
      ctx.fillRect(128, y, 8, 60);
      ctx.fillRect(374, y, 8, 60);
    }
  } else {
    ctx.fillStyle = 'rgba(236,242,248,0.88)';
    for (let y = 24; y < size; y += 128) {
      ctx.fillRect(251, y, 9, 64);
    }
  }

  return finalizeTexture(c, true, anisotropy, 1, 1);
}

export function createRunwayTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 3600; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.065)';
    ctx.fillRect((i * 83) % 512, (i * 193) % 512, 2, 3);
  }
  // Subtle rubber skid streaks
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(190, 0, 44, 512);
  ctx.fillRect(278, 0, 44, 512);
  // Crisp white runway centerline dashes & edges
  ctx.fillStyle = 'rgba(242,244,247,0.92)';
  ctx.fillRect(18, 0, 14, 512);
  ctx.fillRect(480, 0, 14, 512);
  ctx.fillRect(248, 36, 16, 184);
  ctx.fillRect(248, 292, 16, 184);
  return finalizeTexture(c, true, anisotropy, 1, 1);
}

export function createSidewalkTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#6c7078';
  ctx.fillRect(0, 0, 256, 256);
  const step = 64;
  for (let gx = 0; gx < 256; gx += step) {
    for (let gy = 0; gy < 256; gy += step) {
      const shade = 102 + (((gx * 13 + gy * 31) % 17) - 8);
      ctx.fillStyle = `rgb(${shade},${shade + 3},${shade + 7})`;
      ctx.fillRect(gx + 2, gy + 2, step - 4, step - 4);
    }
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 3;
  for (let x = 0; x <= 256; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  for (let y = 0; y <= 256; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.055)';
    ctx.fillRect((i * 47) % 256, (i * 71) % 256, 2, 2);
  }
  return finalizeTexture(c, true, anisotropy, 4, 4);
}

/** Board-formed architectural concrete texture so plazas, bridges & garages never look plastic. */
export function createConcreteTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#5a5f69';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 64) {
    const shade = 86 + (((y * 17) % 15) - 7);
    ctx.fillStyle = `rgb(${shade},${shade + 4},${shade + 10})`;
    ctx.fillRect(0, y, 256, 62);
    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.fillRect(0, y + 62, 256, 2);
  }
  for (let x = 0; x < 256; x += 128) {
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(x, 0, 2, 256);
    // Subtle tie-rod dimples
    for (let y = 32; y < 256; y += 64) {
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(x + 28, y, 4, 4);
      ctx.fillRect(x + 96, y, 4, 4);
    }
  }
  for (let i = 0; i < 1800; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.048)';
    ctx.fillRect((i * 59) % 256, (i * 107) % 256, 3, 2);
  }
  return finalizeTexture(c, true, anisotropy, 2, 2);
}

/** Tar & gravel rooftop membrane texture for rich aerial & rooftop skyline realism. */
export function createRoofTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#3b3f47';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3200; i++) {
    const v = 42 + ((i * 37) % 34);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    ctx.fillRect((i * 71) % 256, (i * 131) % 256, 3, 3);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  for (let x = 0; x < 256; x += 64) ctx.fillRect(x, 0, 2, 256);
  ctx.fillStyle = 'rgba(25,28,34,0.28)';
  ctx.beginPath();
  ctx.arc(165, 110, 38, 0, Math.PI * 2);
  ctx.fill();
  return finalizeTexture(c, true, anisotropy, 2, 2);
}

/** Weathered wood planks for piers, terraces, boardwalks & benches. */
export function createWoodPlankTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#6c523b';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    const off = (((y * 19) % 24) - 12);
    ctx.fillStyle = `rgb(${108 + off},${82 + Math.floor(off * 0.7)},${58 + Math.floor(off * 0.5)})`;
    ctx.fillRect(0, y + 1, 256, 29);
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.fillRect(0, y + 30, 256, 2);
    for (let g = 0; g < 6; g++) {
      ctx.fillStyle = 'rgba(0,0,0,0.08)';
      ctx.fillRect(0, y + 4 + g * 4, 256, 1);
    }
  }
  return finalizeTexture(c, true, anisotropy, 2, 2);
}

/** Architectural red-brown masonry brick texture. */
export function createBrickTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#9e9589'; // mortar
  ctx.fillRect(0, 0, 256, 256);
  const bh = 16;
  const bw = 32;
  for (let row = 0; row < 256 / bh; row++) {
    const shift = row % 2 === 0 ? 0 : bw * 0.5;
    for (let col = -1; col <= 256 / bw; col++) {
      const h = ((row * 31 + col * 17) & 255) % 26;
      ctx.fillStyle = `rgb(${124 + h},${52 + Math.floor(h * 0.5)},${42 + Math.floor(h * 0.4)})`;
      ctx.fillRect(col * bw + shift + 2, row * bh + 2, bw - 3, bh - 3);
    }
  }
  return finalizeTexture(c, true, anisotropy, 2, 2);
}

/** Dedicated distant LOD2 skyline window atlas with crisp night illumination. */
export function createDistantSkylineTextures(anisotropy: number): FacadeTextureSet {
  const [aC, aCtx] = makeCanvas(256, 512);
  const [eC, eCtx] = makeCanvas(256, 512);
  aCtx.fillStyle = '#252c38';
  aCtx.fillRect(0, 0, 256, 512);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, 256, 512);

  const cols = 8;
  const rows = 32;
  const cw = 256 / cols;
  const ch = 512 / rows;
  for (let r = 0; r < rows; r++) {
    aCtx.fillStyle = '#181e28';
    aCtx.fillRect(0, r * ch, 256, 3);
    for (let c = 0; c < cols; c++) {
      const h = ((r * 29 + c * 41) % 97) / 97;
      const tone = 44 + Math.floor(h * 34);
      aCtx.fillStyle = `rgb(${tone},${tone + 10},${tone + 24})`;
      aCtx.fillRect(c * cw + 3, r * ch + 4, cw - 6, ch - 6);
      if (h > 0.62) {
        eCtx.fillStyle = h > 0.8 ? '#ffd38c' : '#c8e0f5';
        eCtx.globalAlpha = 0.55 + (h - 0.62);
        eCtx.fillRect(c * cw + 4, r * ch + 5, cw - 8, ch - 7);
        eCtx.globalAlpha = 1;
      }
    }
  }
  drawVerticalAO(aCtx, 256, 512, 0.35);
  return {
    map: finalizeTexture(aC, true, anisotropy, 1, 1),
    emissiveMap: finalizeTexture(eC, true, anisotropy, 1, 1),
  };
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

  const trims = ['#3a4250', '#443d39', '#34414f', '#42363c', '#3b433c', '#453830', '#313d4d', '#3a3b42'];
  const fascia = ['#b91c1c', '#1d4ed8', '#b45309', '#0f766e', '#6d28d9', '#d97706', '#0d9488', '#991b1b'];
  const labels = ['MARKET', 'MODA', 'KAFE', 'BANKA', 'KULÜP', 'FIRIN', 'ECZANE', 'RESTORAN'];
  const idx = variant % trims.length;
  aCtx.fillStyle = trims[idx];
  aCtx.fillRect(0, 0, 256, 128);
  eCtx.fillStyle = '#0c0a08';
  eCtx.fillRect(0, 0, 256, 128);

  // Upper shop fascia sign band with crisp readable storefront title
  aCtx.fillStyle = fascia[idx];
  aCtx.fillRect(0, 8, 256, 24);
  aCtx.fillStyle = 'rgba(248,250,252,0.92)';
  aCtx.font = 'bold 14px system-ui, sans-serif';
  aCtx.textAlign = 'center';
  aCtx.textBaseline = 'middle';
  aCtx.fillText(labels[idx], 128, 20);
  aCtx.textAlign = 'left';

  eCtx.fillStyle = fascia[idx];
  eCtx.globalAlpha = 0.62;
  eCtx.fillRect(8, 10, 240, 20);
  eCtx.globalAlpha = 1;
  eCtx.fillStyle = '#ffffff';
  eCtx.font = 'bold 14px system-ui, sans-serif';
  eCtx.textAlign = 'center';
  eCtx.textBaseline = 'middle';
  eCtx.fillText(labels[idx], 128, 20);
  eCtx.textAlign = 'left';

  // 3 wide display windows & entrance door
  const bays = [10, 92, 174];
  for (let i = 0; i < bays.length; i++) {
    const x = bays[i];
    const w = 72;
    const isDoor = i === 1;
    const grad = aCtx.createLinearGradient(x, 38, x, 122);
    if (isDoor) {
      grad.addColorStop(0, '#364454');
      grad.addColorStop(1, '#1a2028');
    } else {
      grad.addColorStop(0, '#786650');
      grad.addColorStop(0.55, '#3b3733');
      grad.addColorStop(1, '#1d1f24');
    }
    aCtx.fillStyle = grad;
    aCtx.fillRect(x, 38, w, 84);

    // Interior shelf / silhouette hints so ground floors feel lived-in
    if (!isDoor) {
      aCtx.fillStyle = 'rgba(20,18,18,0.45)';
      aCtx.fillRect(x + 8, 76, w - 16, 4);
      aCtx.fillRect(x + 8, 96, w - 16, 4);
      aCtx.fillStyle = 'rgba(255,232,188,0.22)';
      aCtx.fillRect(x + 12, 46, 18, 26);
      aCtx.fillRect(x + 38, 52, 22, 20);
    }

    // Subtle glass sheen diagonal
    aCtx.fillStyle = 'rgba(210,230,255,0.14)';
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
    eCtx.fillStyle = isDoor ? '#dbeafe' : '#ffd58a';
    eCtx.globalAlpha = isDoor ? 0.52 : 0.88;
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

/** Linear bump map for coarse mineral asphalt grain & tire tracks. */
export function createAsphaltBumpTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const x = (i * 97 + (i % 7) * 13) % 256;
    const y = (i * 151 + (i % 5) * 17) % 256;
    const v = 96 + ((i * 37) % 68);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 2, 2);
  }
  // Faint seam cracks
  ctx.strokeStyle = '#4a4a4a';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(32, 0);
  ctx.lineTo(38, 110);
  ctx.lineTo(30, 256);
  ctx.stroke();
  return finalizeTexture(c, false, anisotropy, 1, 1);
}

/** Linear bump map for crisp concrete sidewalk slab joints. */
export function createSidewalkBumpTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#a8a8a8';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#383838';
  ctx.lineWidth = 3;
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
  for (let i = 0; i < 600; i++) {
    const v = 135 + ((i * 29) % 50);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect((i * 47) % 128, (i * 71) % 128, 2, 2);
  }
  return finalizeTexture(c, false, anisotropy, 4, 4);
}

/** Linear bump map for recessed skyscraper curtain-wall mullions. */
export function createGlassMullionBumpTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#383838';
  ctx.fillRect(0, 0, 256, 256);
  const cols = 10;
  const rows = 20;
  const cw = 256 / cols;
  const ch = 256 / rows;
  ctx.fillStyle = '#e0e0e0';
  for (let r = 0; r < rows; r++) {
    ctx.fillRect(0, r * ch, 256, r === 9 || r === 19 ? ch - 2 : 3);
  }
  for (let col = 0; col < cols; col++) {
    ctx.fillRect(col * cw, 0, 3, 256);
  }
  return finalizeTexture(c, false, anisotropy, 1, 1.5);
}

/** Linear bump map for corrugated industrial sheet metal. */
export function createCorrugatedBumpTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  for (let x = 0; x < 128; x++) {
    const v = Math.round(128 + Math.sin((x / 8) * Math.PI * 2) * 85);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, 0, 1, 128);
  }
  return finalizeTexture(c, false, anisotropy, 2, 1);
}

/** Clean Turkish civic / business / highway sign texture. */
export function createSignTexture(
  anisotropy: number,
  title: string,
  subtitle: string,
  bgHex: string,
  accentHex: string,
  textHex = '#f8fafc'
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 160);
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 160);

  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 512, 14);
  ctx.fillRect(0, 146, 512, 14);

  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 20, 496, 120);

  ctx.fillStyle = textHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = subtitle ? 'bold 54px system-ui, sans-serif' : 'bold 64px system-ui, sans-serif';
  ctx.fillText(title, 256, subtitle ? 66 : 82);

  if (subtitle) {
    ctx.fillStyle = 'rgba(241,245,249,0.86)';
    ctx.font = '600 24px system-ui, sans-serif';
    ctx.fillText(subtitle, 256, 118);
  }

  return finalizeTexture(c, true, anisotropy, 1, 1);
}

export function createGasPricePylonTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 384);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 384);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, 0, 256, 92);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PETROL', 128, 48);

  const rows: Array<[string, string, string]> = [
    ['BENZİN', '44.80', '#22c55e'],
    ['MOTORİN', '42.50', '#f59e0b'],
    ['LPG', '25.90', '#38bdf8'],
  ];
  rows.forEach(([label, price, col], i) => {
    const y = 114 + i * 84;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(16, y, 224, 68);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, 28, y + 34);
    ctx.fillStyle = col;
    ctx.font = 'bold 34px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(price, 228, y + 36);
  });

  return finalizeTexture(c, true, anisotropy, 1, 1);
}

export function createHospitalCrossTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(192, 192);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 192, 192);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(72, 24, 48, 144);
  ctx.fillRect(24, 72, 144, 48);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 184, 184);
  return finalizeTexture(c, true, anisotropy, 1, 1);
}

export function createParkingSignTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(192, 192);
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, 192, 192);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, 168, 168);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 126px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('P', 96, 102);
  return finalizeTexture(c, true, anisotropy, 1, 1);
}

export function createAtmFrontTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 192);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 128, 192);
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 0, 128, 34);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ATM', 64, 24);
  // Glowing screen
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(18, 48, 92, 62);
  ctx.fillStyle = '#e0f2fe';
  ctx.fillRect(28, 60, 48, 8);
  ctx.fillRect(28, 76, 68, 6);
  ctx.fillRect(28, 90, 38, 6);
  // Keypad & slot
  ctx.fillStyle = '#475569';
  ctx.fillRect(22, 124, 52, 46);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(84, 128, 24, 8);
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(86, 146, 20, 4);
  return finalizeTexture(c, true, anisotropy, 1, 1);
}

export function createSpeedSignTexture(anisotropy: number, speed: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(64, 64, 51, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 48px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(speed, 64, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = Math.min(anisotropy, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createHighwayGantryTexture(
  anisotropy: number,
  left: string,
  center: string,
  right: string
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 128);
  ctx.fillStyle = '#0f5132';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 5;
  ctx.strokeRect(6, 6, 500, 116);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`← ${left}`, 94, 54);
  ctx.fillText(`↑ ${center}`, 256, 54);
  ctx.fillText(`${right} →`, 418, 54);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText('O-1', 94, 96);
  ctx.fillText('M-1', 256, 96);
  ctx.fillText('D-2', 418, 96);
  return finalizeTexture(c, true, anisotropy, 1, 1);
}

/** Soft radial warm amber ground light pool cast beneath streetlamps at dusk & night. */
export function createLampPoolTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,214,138,0.88)');
  grad.addColorStop(0.28, 'rgba(255,190,104,0.46)');
  grad.addColorStop(0.62, 'rgba(245,160,72,0.14)');
  grad.addColorStop(1, 'rgba(245,160,72,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
