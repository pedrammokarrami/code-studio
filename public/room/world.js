/* ONE ROOM — the Startup HQ in three dimensions.
 *
 * The thirteen department rooms of the mission are built as a modern tech
 * headquarters: a real floor and ceiling, plaster and glass walls, walnut
 * desks, steel frames, monitors with real interfaces, chairs, plants, a
 * night-city window wall, a founder's desk and a lounge. The PBR maps of the
 * room (wood floor, plaster) and the studio HDRI light the space; warm
 * practicals, a cool window key with soft shadows, glow halos and light cones
 * carry the depth. The three business people of the AAA pack stand at real
 * human scale (1.80 / 1.74 / 1.68 m) and play their mocap clips.
 *
 * Only what the mission says is drawn: the status strip, the signs and the
 * screens follow the department states the server sends. Nothing moves in
 * the room without a task behind it.
 */

import * as THREE from 'three';
import { GLTFLoader } from '/room/characters/vendor/three/loaders/GLTFLoader.js';
import { RGBELoader } from '/room/next/jsm/loaders/RGBELoader.js';
import * as SkeletonUtils from '/room/characters/vendor/three/utils/SkeletonUtils.js';
import { mergeGeometries } from '/room/characters/vendor/three/utils/BufferGeometryUtils.js';
import { loadAaaCharacter, loadGlb } from '/room/characters/aaa/src/index.js';
import { FINGER_BONES, fingerLayer } from '/room/characters/aaa/src/motion.js';
import { activityWord, fingerFor } from './activity.js';

const HALL = { x0: -22.4, x1: 22.4, z0: -7.8, z1: 7.8, wall: 8.0, height: 3.55, corridor: 2.4 };
const TIER_OF = { high: 'high', medium: 'low', low: 'phone' };
const SHADOW_OF = { high: 2048, medium: 1024, low: 512 };
// The low tier (phones and software renderers) builds plain boxes for the
// rounded parts and fewer leaf segments; the shape is still the same size.
let lowDetail = false;
// Geometry shared by, and already padded for, every cloned actor.
const paddedSpheres = new WeakSet();
const actorGeometry = new Map();

/** The thirteen departments of the server's floor plan, in the same order. */
const DEPARTMENTS = [
  ['strategy', '#e8c66b'],
  ['research', '#5bc8c0'],
  ['product', '#8fb8f5'],
  ['engineering', '#7da7d9'],
  ['design', '#c79bf2'],
  ['marketing', '#f2994a'],
  ['sales', '#f2c14e'],
  ['finance', '#9bd37a'],
  ['legal', '#a0aec0'],
  ['support', '#71c7ec'],
  ['operations', '#b6c2cf'],
  ['creative', '#f08bb4'],
  ['data', '#6ee7b7'],
];

/** The empty HQ before a mission arrives: all thirteen rooms, dark and locked. */
function defaultRooms() {
  return DEPARTMENTS.map(([id, color], index) => {
    const north = index < 7;
    const slot = north ? index : index - 7;
    const x = north ? -18.6 + slot * 6.2 : -15.5 + slot * 6.2;
    const z = north ? -5 : 5;
    const back = north ? -1 : 1;
    return {
      id,
      color,
      x,
      z,
      w: 5.6,
      d: 5.2,
      side: north ? 'north' : 'south',
      state: 'locked',
      door: [x, 0, z - back * 2.6],
      desks: [-1.75, 0, 1.75].map((offset) => [x + offset, 0, z - back * 0.6]),
      head: [x, 0, z + back * 1.5],
    };
  });
}

const URLS = {
  woodDiff2k: '/room/assets/textures/wood_floor_diff_2k.jpg',
  woodNor2k: '/room/assets/textures/wood_floor_nor_gl_2k.jpg',
  woodArm2k: '/room/assets/textures/wood_floor_arm_2k.jpg',
  woodDiff1k: '/room/assets/textures/wood_floor_diff_1k.jpg',
  woodNor1k: '/room/assets/textures/wood_floor_nor_gl_1k.jpg',
  woodArm1k: '/room/assets/textures/wood_floor_arm_1k.jpg',
  wallDiff2k: '/room/assets/textures/plaster_diff_2k.jpg',
  wallNor2k: '/room/assets/textures/plaster_nor_gl_2k.jpg',
  wallArm2k: '/room/assets/textures/plaster_arm_2k.jpg',
  wallDiff1k: '/room/assets/textures/plaster_diff_1k.jpg',
  wallNor1k: '/room/assets/textures/plaster_nor_gl_1k.jpg',
  wallArm1k: '/room/assets/textures/plaster_arm_1k.jpg',
  env: '/room/assets/hdri/studio_small_09_1k.hdr',
  sofa: '/room/assets/models/GlamVelvetSofa.glb',
  lamp: '/room/assets/models/IridescenceLamp.glb',
};

const screensOf = (dept) => {
  if (['engineering', 'product', 'data', 'finance'].includes(dept)) return 0;
  if (['design', 'creative', 'marketing'].includes(dept)) return 2;
  if (['research', 'support', 'operations'].includes(dept)) return 1;
  return 3;
};
const SIGNS = {
  strategy: 'CEO & STRATEGY',
  research: 'RESEARCH & MARKET',
  product: 'PRODUCT & R&D',
  engineering: 'ENGINEERING',
  design: 'UI / UX & DESIGN',
  marketing: 'MARKETING & GROWTH',
  sales: 'SALES & BD',
  finance: 'FINANCE',
  legal: 'LEGAL & COMPLIANCE',
  support: 'CUSTOMER SUPPORT',
  operations: 'OPERATIONS',
  creative: 'CREATIVE STUDIO',
  data: 'DATA & ANALYTICS',
};

function canvasTexture(width, height, draw, { srgb = true, repeat = null } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  draw(context, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeat[0], repeat[1]);
  }
  texture.anisotropy = 4;
  return texture;
}

function noisePattern(context, width, height, base, spread, seed = 7) {
  let value = seed;
  const random = () => {
    value = (value * 1664525 + 1013904223) % 4294967296;
    return value / 4294967296;
  };
  const image = context.createImageData(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const n = (random() - 0.5) * spread + Math.sin(x * 0.09 + y * 0.05) * 3 + Math.sin(y * 0.11 - x * 0.04) * 2;
      const at = (y * width + x) * 4;
      image.data[at] = Math.max(0, Math.min(255, base[0] + n));
      image.data[at + 1] = Math.max(0, Math.min(255, base[1] + n));
      image.data[at + 2] = Math.max(0, Math.min(255, base[2] + n));
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
}

function woodGrainTexture(base, grain) {
  return canvasTexture(
    512,
    512,
    (context, width, height) => {
      context.fillStyle = base;
      context.fillRect(0, 0, width, height);
      // Long walnut grain: fine wavy lines, a few darker streaks, soft knots.
      let seed = 91;
      const random = () => {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
      };
      for (let line = 0; line < 150; line += 1) {
        const y = (line / 150) * height;
        context.beginPath();
        context.strokeStyle = random() > 0.55 ? grain : 'rgba(0,0,0,0.08)';
        context.lineWidth = 0.6 + random() * 1.8;
        const phase = random() * 6.28;
        const amplitude = 2 + random() * 6;
        for (let x = 0; x <= width; x += 12) {
          const yy = y + Math.sin(x * 0.018 + phase) * amplitude + Math.sin(x * 0.05 + phase * 2) * amplitude * 0.3;
          if (x === 0) context.moveTo(x, yy);
          else context.lineTo(x, yy);
        }
        context.stroke();
      }
      for (let knot = 0; knot < 4; knot += 1) {
        const x = random() * width;
        const y = random() * height;
        const gradient = context.createRadialGradient(x, y, 1, x, y, 26);
        gradient.addColorStop(0, 'rgba(20,12,6,0.35)');
        gradient.addColorStop(1, 'rgba(20,12,6,0)');
        context.fillStyle = gradient;
        context.fillRect(x - 30, y - 30, 60, 60);
      }
    },
    { repeat: [1, 1] },
  );
}

function drawCity(context, width, height) {
  const sky = context.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#050a16');
  sky.addColorStop(0.42, '#0c1a30');
  sky.addColorStop(0.62, '#1c3450');
  sky.addColorStop(0.78, '#3c4a5c');
  sky.addColorStop(1, '#0a0d13');
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);
  // A low warm haze where the city lights meet the sky.
  const haze = context.createRadialGradient(width * 0.62, height * 0.72, 10, width * 0.62, height * 0.72, width * 0.45);
  haze.addColorStop(0, 'rgba(255,190,120,0.20)');
  haze.addColorStop(1, 'rgba(255,190,120,0)');
  context.fillStyle = haze;
  context.fillRect(0, 0, width, height);
  let seed = 4211;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  // Far skyline: hazy towers.
  for (let index = 0; index < 90; index += 1) {
    const w = 16 + random() * 46;
    const h = 60 + random() * 200;
    const x = random() * width;
    context.fillStyle = `rgba(${14 + Math.floor(random() * 10)},${22 + Math.floor(random() * 12)},${34 + Math.floor(random() * 14)},0.9)`;
    context.fillRect(x, height * 0.74 - h, w, h);
    context.fillStyle = 'rgba(180,210,255,0.16)';
    for (let row = 0; row < Math.floor(h / 16); row += 1) {
      for (let column = 0; column < Math.floor(w / 10); column += 1) {
        if (random() > 0.72) context.fillRect(x + 3 + column * 10, height * 0.74 - h + 6 + row * 14, 4, 5);
      }
    }
  }
  // Near skyline: dark towers with real lit windows, in the lower half.
  for (let index = 0; index < 42; index += 1) {
    const w = 26 + random() * 58;
    const h = 90 + random() * 330;
    const x = index * (width / 42) - 20 + random() * 12;
    const top = height - h;
    context.fillStyle = '#050a12';
    context.fillRect(x, top, w, h);
    context.fillStyle = 'rgba(120,160,220,0.12)';
    context.fillRect(x, top, 2, h);
    const cols = Math.floor(w / 13);
    const rows = Math.floor(h / 18);
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < cols; column += 1) {
        const r = random();
        if (r > 0.44) {
          const warm = random() > 0.36;
          context.fillStyle = warm
            ? `rgba(255,${185 + Math.floor(random() * 45)},${100 + Math.floor(random() * 60)},${0.72 + random() * 0.28})`
            : `rgba(${160 + Math.floor(random() * 50)},${210 + Math.floor(random() * 35)},255,${0.6 + random() * 0.4})`;
          context.fillRect(x + 4 + column * 13, top + 8 + row * 18, 6, 10);
        }
      }
    }
    if (random() > 0.6) {
      context.fillStyle = '#050a12';
      context.fillRect(x + w * 0.5 - 1, top - 26 - random() * 40, 2, 60);
      context.fillStyle = 'rgba(255,80,80,0.85)';
      context.fillRect(x + w * 0.5 - 2, top - 28 - random() * 10, 4, 4);
    }
  }
  // The city's reflection on the very bottom: dark glass, soft light.
  const floor = context.createLinearGradient(0, height * 0.86, 0, height);
  floor.addColorStop(0, 'rgba(8,12,20,0)');
  floor.addColorStop(1, 'rgba(8,12,20,0.92)');
  context.fillStyle = floor;
  context.fillRect(0, height * 0.86, width, height * 0.14);
}

function drawScreens(context, width, height) {
  const kinds = [
    { name: 'code', accent: '#7dd3fc' },
    { name: 'data', accent: '#6ee7b7' },
    { name: 'design', accent: '#c79bf2' },
    { name: 'docs', accent: '#f5a524' },
  ];
  const cell = width / 4;
  kinds.forEach((kind, index) => {
    const x0 = index * cell;
    context.fillStyle = '#060b12';
    context.fillRect(x0, 0, cell, height);
    // Title bar with the three dots and a tab name.
    context.fillStyle = '#0d1622';
    context.fillRect(x0, 0, cell, 28);
    ['#e5484d', '#f5a524', '#1fa6a0'].forEach((colour, dot) => {
      context.fillStyle = colour;
      context.beginPath();
      context.arc(x0 + 16 + dot * 16, 14, 4, 0, Math.PI * 2);
      context.fill();
    });
    context.fillStyle = '#aab7c7';
    context.font = '600 13px ui-monospace, monospace';
    context.fillText(kind.name, x0 + 74, 19);
    context.fillStyle = kind.accent;
    context.fillRect(x0 + cell - 74, 10, 58, 8);
    // Sidebar.
    context.fillStyle = '#0a121d';
    context.fillRect(x0, 28, 96, height - 28);
    for (let line = 0; line < 12; line += 1) {
      context.fillStyle = line === 3 ? kind.accent : 'rgba(150,170,195,0.45)';
      context.globalAlpha = line === 3 ? 0.85 : 0.5;
      context.fillRect(x0 + 14, 46 + line * 19, 40 + ((line * 23) % 28), 6);
    }
    context.globalAlpha = 1;
    if (kind.name === 'code') {
      context.font = '12px ui-monospace, monospace';
      for (let line = 0; line < 18; line += 1) {
        const indent = (line % 4 === 0 ? 0 : line % 4 === 2 ? 28 : 14) + 112;
        context.fillStyle = ['#7dd3fc', '#c79bf2', '#f5a524', '#9aa6b6', '#6ee7b7'][line % 5];
        context.globalAlpha = 0.85;
        context.fillRect(x0 + indent, 44 + line * 14, 30 + ((line * 97) % 120), 5);
      }
      context.globalAlpha = 1;
    } else if (kind.name === 'data') {
      // A bar chart and a line chart drawn with real values.
      context.fillStyle = '#0b1420';
      context.fillRect(x0 + 112, 46, cell - 132, 120);
      for (let bar = 0; bar < 12; bar += 1) {
        const h = 16 + ((bar * 53) % 88);
        context.fillStyle = bar % 3 === 0 ? kind.accent : 'rgba(125,211,252,0.65)';
        context.fillRect(x0 + 126 + bar * 18, 158 - h, 11, h);
      }
      context.strokeStyle = '#f5a524';
      context.lineWidth = 2;
      context.beginPath();
      for (let point = 0; point < 10; point += 1) {
        const px = x0 + 126 + point * 22;
        const py = 118 + Math.sin(point * 0.9) * 20 - point * 2;
        if (point === 0) context.moveTo(px, py);
        else context.lineTo(px, py);
      }
      context.stroke();
      for (let line = 0; line < 6; line += 1) {
        context.fillStyle = 'rgba(150,170,195,0.4)';
        context.fillRect(x0 + 112, 190 + line * 15, cell - 160, 5);
      }
    } else if (kind.name === 'design') {
      context.fillStyle = '#101826';
      context.fillRect(x0 + 112, 46, 150, 190);
      context.fillStyle = kind.accent;
      context.fillRect(x0 + 128, 64, 118, 74);
      context.fillStyle = 'rgba(125,211,252,0.5)';
      context.fillRect(x0 + 128, 152, 54, 66);
      context.fillStyle = 'rgba(245,165,36,0.75)';
      context.fillRect(x0 + 192, 152, 54, 66);
      for (let line = 0; line < 8; line += 1) {
        context.fillStyle = 'rgba(150,170,195,0.45)';
        context.fillRect(x0 + 282, 54 + line * 22, cell - 310, 6);
      }
    } else {
      context.fillStyle = '#0b1420';
      context.fillRect(x0 + 112, 46, cell - 132, 190);
      for (let line = 0; line < 13; line += 1) {
        context.fillStyle = line === 0 ? kind.accent : 'rgba(190,205,225,0.55)';
        context.fillRect(x0 + 126, 62 + line * 13, (line === 0 ? 110 : 60 + ((line * 67) % 190)), line === 0 ? 8 : 5);
      }
    }
  });
}

function drawSigns(context, width, height, names) {
  context.fillStyle = '#070c14';
  context.fillRect(0, 0, width, height);
  const cellW = width / 4;
  const cellH = height / 4;
  names.forEach((text, index) => {
    const x0 = (index % 4) * cellW;
    const y0 = Math.floor(index / 4) * cellH;
    context.fillStyle = '#0a121d';
    context.fillRect(x0, y0, cellW, cellH);
    context.strokeStyle = 'rgba(190,210,235,0.35)';
    context.lineWidth = 3;
    context.strokeRect(x0 + 6, y0 + 6, cellW - 12, cellH - 12);
    context.fillStyle = '#eef4ff';
    context.font = '700 40px -apple-system, "SF Pro Display", "Segoe UI", sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    const fitted = text.length > 15 ? `${text.slice(0, 14)}…` : text;
    context.fillText(fitted, x0 + cellW / 2, y0 + cellH / 2 - 4);
    context.fillStyle = 'rgba(245,165,36,0.85)';
    context.fillRect(x0 + cellW / 2 - 44, y0 + cellH - 28, 88, 4);
  });
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
}

function drawArt(context, width, height) {
  context.fillStyle = '#0a1018';
  context.fillRect(0, 0, width, height);
  const palettes = [
    ['#1b3b5a', '#4a8bb5', '#e8b36b', '#121a24'],
    ['#3a1e4a', '#a06bc8', '#e88ba8', '#131020'],
    ['#123a32', '#2ca58d', '#c9e4a6', '#0a1412'],
    ['#3e2a16', '#d18b3c', '#f2d08a', '#1a120a'],
  ];
  palettes.forEach((palette, index) => {
    const x0 = (index % 2) * (width / 2);
    const y0 = Math.floor(index / 2) * (height / 2);
    const w = width / 2;
    const h = height / 2;
    context.save();
    context.beginPath();
    context.rect(x0, y0, w, h);
    context.clip();
    const gradient = context.createLinearGradient(x0, y0, x0 + w, y0 + h);
    gradient.addColorStop(0, palette[0]);
    gradient.addColorStop(0.5, palette[1]);
    gradient.addColorStop(1, palette[3]);
    context.fillStyle = gradient;
    context.fillRect(x0, y0, w, h);
    context.globalAlpha = 0.8;
    context.fillStyle = palette[2];
    context.beginPath();
    context.arc(x0 + w * 0.68, y0 + h * 0.36, Math.min(w, h) * 0.26, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = palette[1];
    context.beginPath();
    context.moveTo(x0 + w * 0.06, y0 + h);
    context.lineTo(x0 + w * 0.52, y0 + h * 0.28);
    context.lineTo(x0 + w * 0.96, y0 + h);
    context.closePath();
    context.fill();
    context.globalAlpha = 1;
    context.restore();
  });
}

function drawBoard(context, width, height) {
  context.fillStyle = '#e8edf2';
  context.fillRect(0, 0, width, height);
  context.strokeStyle = 'rgba(20,30,42,0.75)';
  context.lineWidth = 4;
  context.strokeRect(12, 12, width - 24, height - 24);
  context.lineWidth = 3;
  context.strokeStyle = '#2b6cb0';
  context.strokeRect(60, 80, 220, 140);
  context.fillStyle = '#2b6cb0';
  context.font = '700 28px sans-serif';
  context.fillText('SPEC', 104, 66);
  context.strokeStyle = '#c05621';
  context.strokeRect(340, 80, 240, 140);
  context.fillStyle = '#c05621';
  context.fillText('BUILD', 396, 66);
  context.beginPath();
  context.moveTo(280, 150);
  context.lineTo(340, 150);
  context.stroke();
  context.beginPath();
  context.moveTo(580, 150);
  context.lineTo(700, 150);
  context.lineTo(700, 300);
  context.stroke();
  context.strokeStyle = '#2f855a';
  context.lineWidth = 3;
  context.beginPath();
  for (let line = 0; line < 6; line += 1) {
    context.moveTo(720, 90 + line * 44);
    context.lineTo(1040, 90 + line * 44);
  }
  context.stroke();
  context.fillStyle = 'rgba(20,30,42,0.7)';
  context.font = '26px sans-serif';
  context.fillText('tests · docs · review', 720, 380);
  context.fillText('one room · one mission', 120, 420);
}

/* ---------- the live screens of the monitors ---------- */

const SCREEN_ATLAS = { cols: 4, rows: 4, cellW: 384, cellH: 216, width: 1536, height: 864 };

function screenAccent(activity) {
  switch (activity) {
    case 'coding':
      return '#7dd3fc';
    case 'research':
      return '#5bc8c0';
    case 'planning':
      return '#f5a524';
    case 'meeting':
    case 'discussion':
      return '#ffc266';
    case 'analysis':
      return '#6ee7b7';
    case 'presentation':
      return '#c79bf2';
    case 'testing':
      return '#f2994a';
    case 'completed':
      return '#35c28f';
    case 'error':
      return '#e5484d';
    case 'waiting':
      return '#9aa6b6';
    default:
      return '#7b8794';
  }
}

function clipText(context, text, maxWidth) {
  const value = String(text || '');
  if (context.measureText(value).width <= maxWidth) return value;
  let cut = value;
  while (cut.length > 1 && context.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut}…`;
}

function wrapText(context, text, maxWidth, maxLines) {
  const words = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (context.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) break;
    } else {
      line = test;
    }
  }
  if (lines.length < maxLines && line) lines.push(line);
  return lines;
}

function pillRect(context, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

function paintScreenCell(context, cell, entry, time) {
  const { cols, cellW: w, cellH: h } = SCREEN_ATLAS;
  const x = (cell % cols) * w;
  const y = Math.floor(cell / cols) * h;
  const accent = screenAccent(entry.activity);
  context.save();
  context.beginPath();
  context.rect(x, y, w, h);
  context.clip();
  context.fillStyle = '#060b12';
  context.fillRect(x, y, w, h);

  // The bar of the monitor: the department and the real state of its work.
  context.fillStyle = '#0c1520';
  context.fillRect(x, y, w, 30);
  context.fillStyle = accent;
  context.fillRect(x, y + 30, w, 2);
  context.textBaseline = 'middle';
  context.font = '600 17px -apple-system, "SF Pro Text", "Segoe UI", sans-serif';
  context.textAlign = 'left';
  context.fillStyle = '#e4edf7';
  context.fillText(clipText(context, entry.nameEn || entry.name || '', w - 130), x + 12, y + 16);
  context.textAlign = 'right';
  context.fillStyle = accent;
  context.font = '600 12px ui-monospace, monospace';
  const stateWord = String(entry.state || '').toUpperCase();
  if (stateWord) context.fillText(stateWord, x + w - 12, y + 16);

  const fa = entry.lang === 'fa';
  if (entry.online === false) {
    context.textAlign = 'center';
    context.fillStyle = '#9aa6b6';
    context.font = '700 34px -apple-system, "SF Pro Display", sans-serif';
    context.fillText(fa ? 'آفلاین' : 'OFFLINE', x + w / 2, y + h * 0.46);
    context.font = '15px -apple-system, sans-serif';
    context.fillStyle = '#7f8b9c';
    context.fillText(fa ? 'وضعیت در دسترس نیست' : 'State unavailable', x + w / 2, y + h * 0.66);
    context.restore();
    return;
  }

  if (entry.activity === 'unknown' || (entry.state === 'locked' && entry.activity === 'waiting')) {
    context.textAlign = 'center';
    context.fillStyle = '#7f8b9c';
    context.font = '700 32px -apple-system, "SF Pro Display", sans-serif';
    context.fillText(fa ? 'قفل' : 'LOCKED', x + w / 2, y + h * 0.45);
    context.font = '15px -apple-system, sans-serif';
    context.fillText(fa ? 'هنوز کاری برای این دپارتمان نیست' : 'No work in this department yet', x + w / 2, y + h * 0.64);
    context.restore();
    return;
  }

  // The real activity in large letters, with the task it belongs to.
  context.textAlign = 'left';
  context.fillStyle = '#08111b';
  pillRect(context, x + 14, y + 44, 176, 30, 9);
  context.fill();
  context.strokeStyle = `${accent}66`;
  context.lineWidth = 1;
  context.stroke();
  context.fillStyle = accent;
  context.font = '700 17px ui-monospace, monospace';
  context.fillText(activityWord(entry.activity, 'en').toUpperCase(), x + 24, y + 60);

  context.fillStyle = '#c4cfdb';
  context.font = '15px -apple-system, "SF Pro Text", sans-serif';
  const taskText =
    entry.taskTitle ||
    entry.question ||
    (entry.activity === 'completed'
      ? fa
        ? `${entry.outputs || 0} خروجی تحویل شد`
        : `${entry.outputs || 0} outputs delivered`
      : entry.activity === 'waiting'
        ? fa
          ? 'در انتظار کار بعدی'
          : 'Waiting for the next work'
        : '');
  const lines = wrapText(context, taskText, w - 36, 2);
  lines.forEach((line, index) => context.fillText(line, x + 18, y + 98 + index * 19));

  // The live panel of the activity: real counts and a clock that only moves
  // while the activity itself is moving.
  const px = x + 18;
  const py = y + 134;
  const pw = w - 36;
  const ph = 54;
  context.fillStyle = '#0a1320';
  pillRect(context, px, py, pw, ph, 8);
  context.fill();
  context.strokeStyle = 'rgba(255,255,255,0.08)';
  context.stroke();
  if (entry.activity === 'coding') {
    const palette = [accent, '#c79bf2', '#f5a524', '#e4edf7'];
    for (let row = 0; row < 4; row += 1) {
      const phase = (time * 0.00022 + row * 0.19) % 1;
      const offset = (phase * 0.35 + row * 0.04) % 0.4;
      context.fillStyle = palette[row % palette.length];
      context.globalAlpha = 0.85;
      context.fillRect(px + 12 + offset * pw, py + 9 + row * 10, Math.min(pw * 0.5, 46 + ((row * 71 + Math.floor(time * 0.0001 + row)) % 120)), 4);
    }
    context.globalAlpha = 1;
  } else if (entry.activity === 'analysis' || entry.activity === 'research' || entry.activity === 'testing') {
    const counts = entry.counts || {};
    const values = [counts.tasks || 0, counts.running || 0, counts.completed || 0, counts.outputs || entry.outputs || 0];
    const max = Math.max(1, ...values);
    values.forEach((value, index) => {
      const bh = Math.max(3, (value / max) * (ph - 12));
      context.fillStyle = index === 2 ? accent : 'rgba(125,211,252,0.62)';
      context.fillRect(px + 14 + index * 28, py + ph - 6 - bh, 18, bh);
    });
    context.strokeStyle = accent;
    context.lineWidth = 1.5;
    context.beginPath();
    const points = 8;
    for (let point = 0; point < points; point += 1) {
      const fx = px + pw * 0.48 + (point / (points - 1)) * (pw * 0.48);
      const fy = py + ph * 0.6 - Math.sin(point * 0.9 + time * 0.001) * 12 - point * 1.6;
      if (point === 0) context.moveTo(fx, fy);
      else context.lineTo(fx, fy);
    }
    context.stroke();
    context.fillStyle = '#9fb0c4';
    context.font = '11px ui-monospace, monospace';
    context.fillText(`${counts.running || 0} run · ${counts.completed || 0} done`, px + pw * 0.48, py + ph - 10);
  } else if (entry.activity === 'meeting' || entry.activity === 'discussion') {
    const people = Math.max(1, entry.waiting || 1);
    for (let index = 0; index < Math.min(people, 5); index += 1) {
      const angle = -0.7 + (index / Math.max(1, Math.min(people, 5) - 1 || 1)) * 1.4;
      context.fillStyle = index === 0 ? '#ffd5a0' : 'rgba(255,209,160,0.62)';
      context.beginPath();
      context.arc(px + pw * 0.5 + Math.sin(angle) * 42, py + 20 + Math.cos(angle) * 12, 7, 0, Math.PI * 2);
      context.fill();
    }
    context.fillStyle = '#9fb0c4';
    context.font = '12px -apple-system, sans-serif';
    context.fillText(fa ? `${people} نفر در جلسه با بنیان‌گذار` : `${people} at the founder's desk`, px + 12, py + ph - 12);
  } else if (entry.activity === 'presentation') {
    for (let slide = 0; slide < 3; slide += 1) {
      const slideX = px + 14 + slide * ((pw - 28) / 3);
      const slideW = (pw - 40) / 3;
      context.fillStyle = slide === Math.floor((time / 1400) % 3) ? 'rgba(199,155,242,0.42)' : 'rgba(255,255,255,0.07)';
      context.fillRect(slideX, py + 8, slideW, ph - 16);
    }
  } else if (entry.activity === 'completed') {
    context.strokeStyle = accent;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(px + 18, py + ph * 0.52);
    context.lineTo(px + 30, py + ph * 0.72);
    context.lineTo(px + 52, py + ph * 0.28);
    context.stroke();
    context.fillStyle = '#b9c6d4';
    context.font = '13px -apple-system, sans-serif';
    context.fillText(fa ? 'مأموریت این دپارتمان تحویل شد' : 'This department delivered', px + 68, py + ph * 0.55);
  } else if (entry.activity === 'error') {
    context.fillStyle = 'rgba(229,72,77,0.22)';
    pillRect(context, px + 10, py + 8, pw - 20, ph - 16, 7);
    context.fill();
    context.fillStyle = '#ffb3b5';
    context.font = '13px -apple-system, sans-serif';
    context.fillText(clipText(context, entry.error || entry.detail || (fa ? 'نیازمند توجه' : 'Needs attention'), pw - 32), px + 20, py + ph * 0.55);
  } else {
    context.fillStyle = '#8b97a8';
    context.font = '13px -apple-system, sans-serif';
    context.fillText(fa ? 'در انتظار کار بعدی' : 'Waiting for real work', px + 14, py + ph * 0.55);
  }

  // The real progress of the room at the bottom of the screen.
  if (!['waiting', 'completed', 'error'].includes(entry.activity)) {
    const progress = Math.max(0, Math.min(1, Number(entry.progress) || 0));
    context.fillStyle = 'rgba(255,255,255,0.08)';
    context.fillRect(x + 14, y + h - 12, w - 28, 5);
    context.fillStyle = accent;
    context.fillRect(x + 14, y + h - 12, (w - 28) * progress, 5);
  }
  context.restore();
}

function paintFounderCell(context, cell, kind, summary, time) {
  const { cols, cellW: w, cellH: h } = SCREEN_ATLAS;
  const x = (cell % cols) * w;
  const y = Math.floor(cell / cols) * h;
  const fa = summary.lang === 'fa';
  const accent = screenAccent(summary.activity);
  context.save();
  context.beginPath();
  context.rect(x, y, w, h);
  context.clip();
  context.fillStyle = '#060b12';
  context.fillRect(x, y, w, h);
  context.fillStyle = '#0c1520';
  context.fillRect(x, y, w, 30);
  context.fillStyle = accent;
  context.fillRect(x, y + 30, w, 2);
  context.textBaseline = 'middle';
  context.textAlign = 'left';
  context.fillStyle = '#e4edf7';
  context.font = '600 17px -apple-system, "SF Pro Text", "Segoe UI", sans-serif';
  const titles = {
    company: fa ? 'شرکت' : 'Company',
    departments: fa ? 'دپارتمان‌ها' : 'Departments',
    approvals: fa ? 'در انتظار تأیید' : 'Approvals',
  };
  context.fillText(`FOUNDER · ${clipText(context, titles[kind] || '', w - 180)}`, x + 12, y + 16);
  context.textAlign = 'right';
  context.fillStyle = accent;
  context.font = '600 12px ui-monospace, monospace';
  context.fillText(fa ? 'زنده' : 'LIVE', x + w - 12, y + 16);

  if (summary.online === false) {
    context.textAlign = 'center';
    context.fillStyle = '#9aa6b6';
    context.font = '700 32px -apple-system, sans-serif';
    context.fillText(fa ? 'آفلاین' : 'OFFLINE', x + w / 2, y + h * 0.5);
    context.restore();
    return;
  }

  if (kind === 'company') {
    context.textAlign = 'left';
    context.font = '600 21px -apple-system, sans-serif';
    context.fillStyle = '#eef4fb';
    wrapText(context, summary.title || (fa ? 'بدون مأموریت' : 'No mission yet'), w - 36, 2).forEach((line, index) =>
      context.fillText(line, x + 18, y + 56 + index * 24),
    );
    context.font = '600 14px ui-monospace, monospace';
    context.fillStyle = accent;
    context.fillText(
      `${summary.status || 'IDLE'}${summary.stage ? ` · ${summary.stage}` : ''}${summary.running ? ' · RUNNING' : ''}`,
      x + 18,
      y + 108,
    );
    const progress = Math.max(0, Math.min(1, Number(summary.progress) || 0));
    context.fillStyle = 'rgba(255,255,255,0.09)';
    pillRect(context, x + 18, y + 126, w - 36, 9, 4);
    context.fill();
    context.fillStyle = accent;
    pillRect(context, x + 18, y + 126, Math.max(2, (w - 36) * progress), 9, 4);
    context.fill();
    context.fillStyle = '#aebbc9';
    context.font = '14px -apple-system, sans-serif';
    context.fillText(`${Math.round(progress * 100)}% · ${summary.runningTasks || 0} ${fa ? 'کار در حال اجرا' : 'tasks running'}`, x + 18, y + 150);
    context.fillText(`${summary.activeRooms || 0}/13 ${fa ? 'دپارتمان فعال' : 'departments active'} · ${summary.people || 0} ${fa ? 'نفر' : 'people'}`, x + 18, y + 171);
    if (summary.running > 0 || summary.activity === 'coding') {
      for (let row = 0; row < 3; row += 1) {
        const offset = ((time * 0.00025 + row * 0.22) % 1) * 0.6;
        context.fillStyle = row === 1 ? '#c79bf2' : accent;
        context.globalAlpha = 0.6;
        context.fillRect(x + 18 + offset * (w - 60), y + 190 + row * 8, 80 + ((row * 61) % 180), 3);
      }
      context.globalAlpha = 1;
    }
  } else if (kind === 'departments') {
    const rooms = summary.rooms || [];
    rooms.forEach((room, index) => {
      const rowY = y + 42 + index * 13.2;
      context.fillStyle = screenAccent(room.activity);
      context.beginPath();
      context.arc(x + 22, rowY, 3.4, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = '#b9c6d4';
      context.textAlign = 'left';
      context.font = '11.5px -apple-system, sans-serif';
      context.fillText(clipText(context, room.nameEn || room.name || '', 150), x + 32, rowY);
      context.textAlign = 'right';
      context.fillStyle = '#8e9bae';
      context.font = '10px ui-monospace, monospace';
      const word = room.state === 'locked' ? 'LOCKED' : activityWord(room.activity, 'en').toUpperCase();
      context.fillText(word, x + w - 14, rowY);
    });
  } else {
    const approvals = summary.approvals || [];
    context.textAlign = 'left';
    context.font = '600 22px -apple-system, sans-serif';
    context.fillStyle = approvals.length ? '#ffd899' : '#8e9bae';
    context.fillText(`${approvals.length} ${fa ? 'درخواست' : approvals.length === 1 ? 'request' : 'requests'}`, x + 18, y + 58);
    context.fillStyle = '#c4cfdb';
    context.font = '14px -apple-system, sans-serif';
    if (approvals.length) {
      approvals.slice(0, 3).forEach((approval, index) => {
        wrapText(context, `• ${approval.question || ''}`, w - 40, 2).slice(0, 1).forEach((line) => {
          context.fillText(clipText(context, line, w - 40), x + 18, y + 86 + index * 22);
        });
      });
    } else {
      context.fillText(fa ? 'چیزی منتظر تأیید نیست' : 'Nothing is waiting on you', x + 18, y + 86);
    }
    context.fillStyle = '#9fb0c4';
    context.font = '13px ui-monospace, monospace';
    const cost = summary.cost || {};
    const parts = [];
    if (Number.isFinite(cost.usd)) parts.push(`$${Number(cost.usd).toFixed(2)}`);
    if (cost.tokens) parts.push(`${Math.round(cost.tokens / 1000)}k tokens`);
    context.fillText(parts.join(' · ') || (fa ? 'بدون هزینهٔ ثبت‌شده' : 'No recorded cost'), x + 18, y + h - 30);
    context.fillStyle = '#7f8b9c';
    context.fillText(fa ? 'برای گفت‌وگو روی میز بنیان‌گذار کلیک کن' : 'Click the founder desk to answer', x + 18, y + h - 12);
  }
  context.restore();
}

function drawLiveScreens(context, entries, summary, time) {
  context.fillStyle = '#04080e';
  context.fillRect(0, 0, SCREEN_ATLAS.width, SCREEN_ATLAS.height);
  for (const entry of entries) paintScreenCell(context, entry.cell, entry, time);
  if (summary) {
    paintFounderCell(context, 13, 'company', summary, time);
    paintFounderCell(context, 14, 'departments', summary, time);
    paintFounderCell(context, 15, 'approvals', summary, time);
  } else {
    for (const cell of [13, 14, 15]) {
      paintFounderCell(
        context,
        cell,
        cell === 13 ? 'company' : cell === 14 ? 'departments' : 'approvals',
        { lang: 'en', online: true, title: 'ONE ROOM', status: 'IDLE', activity: 'unknown', rooms: [], approvals: [], cost: {} },
        time,
      );
    }
  }
}

/* ---------- static geometry batching ---------- */

function roundedBoxGeometry(w, h, d, r = 0.03) {
  if (lowDetail) return new THREE.BoxGeometry(w, h, d);
  const shape = new THREE.Shape();
  const hw = w / 2;
  const hd = d / 2;
  const rr = Math.min(r, hw, hd);
  shape.moveTo(-hw + rr, -hd);
  shape.lineTo(hw - rr, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + rr);
  shape.lineTo(hw, hd - rr);
  shape.quadraticCurveTo(hw, hd, hw - rr, hd);
  shape.lineTo(-hw + rr, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - rr);
  shape.lineTo(-hw, -hd + rr);
  shape.quadraticCurveTo(-hw, -hd, -hw + rr, -hd);
  const bevel = Math.min(0.012, h * 0.32);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, h - bevel * 2),
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 3,
    steps: 1,
  });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, -(h / 2 - bevel), 0);
  geometry.computeVertexNormals();
  return geometry;
}

function remapScreenCell(geometry, cell) {
  const { cols, rows } = SCREEN_ATLAS;
  const column = cell % cols;
  const row = Math.floor(cell / cols) % rows;
  return remapUv(
    geometry,
    column / cols,
    1 - (row + 1) / rows,
    (column + 1) / cols,
    1 - row / rows,
  );
}

function scaleUv(geometry, su, sv) {
  const uv = geometry.attributes.uv;
  if (!uv) return geometry;
  for (let index = 0; index < uv.count; index += 1) {
    uv.setXY(index, uv.getX(index) * su, uv.getY(index) * sv);
  }
  uv.needsUpdate = true;
  return geometry;
}

function remapUv(geometry, u0, v0, u1, v1) {
  const uv = geometry.attributes.uv;
  if (!uv) return geometry;
  for (let index = 0; index < uv.count; index += 1) {
    uv.setXY(index, u0 + uv.getX(index) * (u1 - u0), v0 + uv.getY(index) * (v1 - v0));
  }
  uv.needsUpdate = true;
  return geometry;
}

function makeBatch() {
  const parts = new Map();
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const euler = new THREE.Euler();
  return {
    add(key, geometry, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
      const flat = geometry.index ? geometry.toNonIndexed() : geometry;
      if (flat !== geometry) geometry.dispose();
      const ensure = (name) => {
        if (!flat.attributes[name]) {
          const count = flat.attributes.position.count;
          const size = name === 'uv' ? 2 : 3;
          flat.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(count * size), size));
        }
      };
      ensure('normal');
      ensure('uv');
      euler.set(rx, ry, rz);
      quaternion.setFromEuler(euler);
      position.set(x, y, z);
      scale.set(sx, sy, sz);
      matrix.compose(position, quaternion, scale);
      flat.applyMatrix4(matrix);
      let list = parts.get(key);
      if (!list) {
        list = [];
        parts.set(key, list);
      }
      list.push(flat);
    },
    build(parent, materials, { cast = [], receive = [] } = {}) {
      for (const [key, list] of parts) {
        if (!list.length) continue;
        const material = materials[key];
        if (!material) {
          for (const geometry of list) geometry.dispose();
          continue;
        }
        const merged = list.length > 1 ? mergeGeometries(list, false) : list[0];
        if (merged !== list[0]) for (const geometry of list) geometry.dispose();
        if (!merged) continue;
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, material);
        mesh.castShadow = cast.includes(key);
        mesh.receiveShadow = receive.includes(key);
        mesh.name = `batch:${key}`;
        parent.add(mesh);
        list.length = 0;
      }
    },
  };
}

/* ---------- the world ---------- */

export function buildAaaWorld({ scene, renderer, quality = 'high', onNote = () => {} }) {
  const world = {
    ready: null,
    built: false,
    failed: null,
    rooms: [],
    busy: new Set(),
    level: quality,
    waiting: false,
    sun: null,
    lampGlow: null,
    states: {},
    setRooms,
    setWaiting,
    setQuality,
    setScreens,
    setFounderActivity,
    founderActivity: 'unknown',
    lookTarget: null,
    screenPaints: 0,
    placeFor,
    makeActorCharacter,
    founder: null,
    contactPlane(width, depth) {
      const material = detail.materials && detail.materials.contact;
      if (!material) return null;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.019;
      return mesh;
    },
    stats,
    update,
  };
  let detail = {};
  let disabled = false;
  let charactersPromise = null;
  const people = { 'staff-male': null, 'staff-female': null, founder: null };
  const clipSets = {};
  const shadowCasters = [];
  const glowSprites = [];
  let glowMaterials = [];
  let pulse = 0;

  function note(message) {
    try {
      onNote(String(message));
    } catch {
      /* a note never breaks the room */
    }
  }

  function loadTexture(url, srgb, repeat = [1, 1], anisotropy = 8) {
    return new Promise((resolve) => {
      new THREE.TextureLoader().load(
        url,
        (texture) => {
          texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          texture.wrapS = THREE.RepeatWrapping;
          texture.wrapT = THREE.RepeatWrapping;
          texture.repeat.set(repeat[0], repeat[1]);
          texture.anisotropy = anisotropy;
          resolve(texture);
        },
        undefined,
        () => {
          note(`texture did not load: ${url.split('/').pop()}`);
          resolve(null);
        },
      );
    });
  }

  function loadEnvironment() {
    return new Promise((resolve) => {
      new RGBELoader().load(
        URLS.env,
        (texture) => {
          try {
            texture.mapping = THREE.EquirectangularReflectionMapping;
            const pmrem = new THREE.PMREMGenerator(renderer);
            const target = pmrem.fromEquirectangular(texture);
            texture.dispose();
            pmrem.dispose();
            resolve(target.texture);
          } catch (error) {
            note(`environment failed: ${error.message || error}`);
            resolve(null);
          }
        },
        undefined,
        () => {
          note('HDRI did not load; a procedural studio light is used');
          resolve(null);
        },
      );
    });
  }

  function loadModel(url) {
    return new Promise((resolve) => {
      new GLTFLoader().load(
        url,
        (gltf) => resolve(gltf),
        undefined,
        () => {
          note(`model did not load: ${url.split('/').pop()}`);
          resolve(null);
        },
      );
    });
  }

  function studioEnvironment() {
    try {
      const envScene = new THREE.Scene();
      const box = new THREE.BoxGeometry(1, 1, 1);
      const panel = (hex, intensity, position, scale) => {
        const material = new THREE.MeshBasicMaterial({ color: hex, side: THREE.BackSide });
        material.color.multiplyScalar(intensity);
        const mesh = new THREE.Mesh(box, material);
        mesh.position.set(position[0], position[1], position[2]);
        mesh.scale.set(scale[0], scale[1], scale[2]);
        envScene.add(mesh);
      };
      panel(0x0b0e13, 1, [0, 0, 0], [16, 16, 16]);
      panel(0xdcecff, 4.0, [0, 8, 0], [12, 0.2, 12]);
      panel(0xffdcb4, 3.0, [9, 2.4, 2.4], [0.2, 6, 8]);
      panel(0x9fc6ff, 2.8, [-9, 3.0, -4.2], [0.2, 5, 7]);
      panel(0x3a4048, 0.8, [0, -8, 0], [12, 0.2, 12]);
      const pmrem = new THREE.PMREMGenerator(renderer);
      const target = pmrem.fromScene(envScene, 0.03);
      pmrem.dispose();
      box.dispose();
      return target.texture;
    } catch {
      return null;
    }
  }

  /* ---------- materials ---------- */

  function makeMaterials(assets) {
    const textures = assets.textures;
    const walnutMap = woodGrainTexture('#5a3c22', 'rgba(40,24,10,0.30)');
    const darkWoodMap = woodGrainTexture('#2b2016', 'rgba(15,10,5,0.30)');
    const carpetMap = canvasTexture(256, 256, (context, width, height) => noisePattern(context, width, height, [44, 49, 58], 22, 5), { repeat: [3, 3] });
    const concreteMap = canvasTexture(256, 256, (context, width, height) => noisePattern(context, width, height, [70, 75, 82], 26, 13), { repeat: [4, 4] });
    const clothMap = canvasTexture(256, 256, (context, width, height) => noisePattern(context, width, height, [36, 42, 52], 16, 29), { repeat: [2, 2] });
    const city = canvasTexture(2048, 1024, drawCity, { repeat: [1, 1] });
    const liveCanvas = document.createElement('canvas');
    liveCanvas.width = SCREEN_ATLAS.width;
    liveCanvas.height = SCREEN_ATLAS.height;
    const liveContext = liveCanvas.getContext('2d');
    const liveTexture = new THREE.CanvasTexture(liveCanvas);
    liveTexture.colorSpace = THREE.SRGBColorSpace;
    liveTexture.anisotropy = 4;
    liveTexture.minFilter = THREE.LinearMipmapLinearFilter;
    liveTexture.magFilter = THREE.LinearFilter;
    drawLiveScreens(liveContext, [], null, 0);
    const live = { canvas: liveCanvas, context: liveContext, texture: liveTexture };
    const screens = liveTexture;
    const signNames = Object.keys(SIGNS).map((key) => SIGNS[key]);
    const signs = canvasTexture(2048, 512, (context, width, height) => drawSigns(context, width, height, signNames), { repeat: [1, 1] });
    const art = canvasTexture(1024, 1024, drawArt, { repeat: [1, 1] });
    const board = canvasTexture(1024, 512, drawBoard, { repeat: [1, 1] });
    const contactMap = canvasTexture(
      128,
      128,
      (context, width, height) => {
        const gradient = context.createRadialGradient(width / 2, height / 2, 2, width / 2, height / 2, width / 2);
        gradient.addColorStop(0, 'rgba(0,0,0,0.78)');
        gradient.addColorStop(0.45, 'rgba(0,0,0,0.42)');
        gradient.addColorStop(1, 'rgba(0,0,0,0)');
        context.fillStyle = gradient;
        context.fillRect(0, 0, width, height);
      },
      { srgb: false },
    );

    const standard = (options) => new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...options });
    const materials = {
      floor: standard({
        map: textures.woodDiff,
        normalMap: textures.woodNor,
        roughnessMap: textures.woodArm,
        aoMap: textures.woodArm,
        color: 0xc9c0b2,
        normalScale: new THREE.Vector2(1.15, 1.15),
        envMapIntensity: 0.7,
      }),
      wall: standard({
        map: textures.wallDiff,
        normalMap: textures.wallNor,
        roughnessMap: textures.wallArm,
        aoMap: textures.wallArm,
        color: 0xbfc5cd,
        normalScale: new THREE.Vector2(0.9, 0.9),
        envMapIntensity: 0.45,
      }),
      ceiling: standard({ color: 0x242a32, roughness: 0.94, metalness: 0.02, envMapIntensity: 0.22 }),
      darkCeiling: standard({ color: 0x141920, roughness: 0.8, metalness: 0.15, envMapIntensity: 0.35 }),
      concrete: standard({ map: concreteMap, color: 0x9aa1a9, roughness: 0.85, metalness: 0.02, envMapIntensity: 0.4 }),
      carpet: standard({ map: carpetMap, color: 0x9aa3b0, roughness: 1, metalness: 0, envMapIntensity: 0.15 }),
      runner: standard({ map: clothMap, color: 0x9fb0c8, roughness: 1, metalness: 0, envMapIntensity: 0.25 }),
      walnut: standard({ map: walnutMap, color: 0xead0ae, roughness: 0.5, metalness: 0, envMapIntensity: 0.75 }),
      darkWood: standard({ map: darkWoodMap, color: 0xffffff, roughness: 0.55, metalness: 0, envMapIntensity: 0.65 }),
      steel: standard({ color: 0x1b2028, roughness: 0.32, metalness: 0.92, envMapIntensity: 1.25 }),
      alu: standard({ color: 0x9aa3ad, roughness: 0.28, metalness: 0.9, envMapIntensity: 1.3 }),
      chrome: standard({ color: 0xd6dde4, roughness: 0.14, metalness: 1, envMapIntensity: 1.5 }),
      black: standard({ color: 0x0c1016, roughness: 0.42, metalness: 0.35, envMapIntensity: 0.8 }),
      plastic: standard({ color: 0x1a1f27, roughness: 0.65, metalness: 0.05, envMapIntensity: 0.4 }),
      cloth: standard({ map: clothMap, color: 0xa9b3c2, roughness: 1, metalness: 0, envMapIntensity: 0.2 }),
      chair: standard({ map: clothMap, color: 0x394354, roughness: 0.92, metalness: 0.02, envMapIntensity: 0.3 }),
      ceramic: standard({ color: 0xb9c0c8, roughness: 0.4, metalness: 0.02, envMapIntensity: 0.7 }),
      soil: standard({ color: 0x20170f, roughness: 1, metalness: 0, envMapIntensity: 0.1 }),
      leaf: standard({ color: 0x2f6f3e, roughness: 0.56, metalness: 0, envMapIntensity: 0.35, side: THREE.DoubleSide }),
      glass: new THREE.MeshPhysicalMaterial({
        color: 0xa9c6df,
        roughness: 0.06,
        metalness: 0,
        transparent: true,
        opacity: 0.16,
        envMapIntensity: 1.5,
        clearcoat: 1,
        clearcoatRoughness: 0.06,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
      windowGlass: new THREE.MeshPhysicalMaterial({
        color: 0x86a7c8,
        roughness: 0.04,
        metalness: 0,
        transparent: true,
        opacity: 0.12,
        envMapIntensity: 1.6,
        clearcoat: 1,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
      screen: new THREE.MeshBasicMaterial({ map: screens, toneMapped: true }),
      sign: new THREE.MeshBasicMaterial({ map: signs, toneMapped: true }),
      art: standard({ map: art, roughness: 0.72, metalness: 0, envMapIntensity: 0.35 }),
      board: standard({ map: board, roughness: 0.42, metalness: 0.02, envMapIntensity: 0.5 }),
      city: new THREE.MeshBasicMaterial({ map: city, toneMapped: true, fog: false }),
      warmPanel: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe6c4).multiplyScalar(2.4), toneMapped: true }),
      coolPanel: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xd6e8ff).multiplyScalar(1.3), toneMapped: true }),
      pendant: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd2a0).multiplyScalar(1.55), toneMapped: true }),
      lampWarm: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb25e).multiplyScalar(2.2), toneMapped: true }),
      monitorGlow: new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7dd3fc).multiplyScalar(0.9), toneMapped: true }),
      white: standard({ color: 0xe6ebf1, roughness: 0.6, metalness: 0.02, envMapIntensity: 0.5 }),
      contact: new THREE.MeshBasicMaterial({ map: contactMap, transparent: true, depthWrite: false, opacity: 0.9, toneMapped: true }),
    };
    return { materials, maps: { carpetMap, concreteMap, clothMap, city, screens, signs, art, board, contactMap, walnutMap, darkWoodMap }, live };
  }

  /** A soft contact shadow that grounds a piece of furniture in every tier. */
  function addContact(batch, width, depth, x, z, y = 0.017) {
    batch.add('contact', new THREE.PlaneGeometry(width, depth), { x, y, z, rx: -Math.PI / 2 });
  }

  /* ---------- the building ---------- */

  function buildShell(parent, batch, materials) {
    const W = HALL.wall - HALL.x0 + 0;
    const width = 45.6;
    const depth = 16.0;
    const H = HALL.height;

    const floor = new THREE.Mesh(scaleUv(new THREE.PlaneGeometry(width, depth), width / 2.6, depth / 2.6), materials.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, 0);
    floor.receiveShadow = true;
    floor.name = 'floor';
    parent.add(floor);

    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), materials.ceiling);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, H, 0);
    ceiling.name = 'ceiling';
    parent.add(ceiling);

    // The corridor runner: a long woven carpet with a metal inlay at each side.
    const runner = new THREE.Mesh(scaleUv(new THREE.PlaneGeometry(40, 2.7), 6, 1), materials.runner);
    runner.rotation.x = -Math.PI / 2;
    runner.position.set(0, 0.012, 0);
    runner.receiveShadow = true;
    parent.add(runner);
    for (const z of [-1.43, 1.43]) {
      batch.add('alu', new THREE.BoxGeometry(40, 0.006, 0.035), { y: 0.018, z });
    }

    // Structural columns between the rooms: a concrete rhythm along the hall.
    for (let index = 0; index < 7; index += 1) {
      const x = -18.6 + index * 6.2 + 3.1;
      if (index < 6) {
        for (const z of [-2.66, 2.66]) {
          batch.add('concrete', new THREE.BoxGeometry(0.5, H, 0.42), { x, y: H / 2, z });
        }
      }
    }
    for (const x of [-22.15, 22.15]) {
      for (const z of [-7.8, 7.8]) {
        batch.add('concrete', new THREE.BoxGeometry(0.6, H, 0.6), { x, y: H / 2, z });
      }
    }

    // Ceiling structure: exposed steel beams, ducts and the corridor lights.
    for (let index = 0; index < 8; index += 1) {
      const x = -21.7 + index * 6.2;
      batch.add('darkCeiling', new THREE.BoxGeometry(0.1, 0.26, depth - 0.2), { x, y: H - 0.16, z: 0 });
      batch.add('darkCeiling', new THREE.BoxGeometry(0.32, 0.035, depth - 0.2), { x, y: H - 0.27, z: 0 });
      batch.add('darkCeiling', new THREE.BoxGeometry(0.32, 0.035, depth - 0.2), { x, y: H - 0.05, z: 0 });
    }
    for (const z of [-1.42, 1.42]) {
      batch.add('darkCeiling', new THREE.CylinderGeometry(0.1, 0.1, 45, 16), { x: 0, y: H - 0.29, z, rz: Math.PI / 2 });
      batch.add('steel', new THREE.CylinderGeometry(0.115, 0.115, 0.05, 16), { x: -4, y: H - 0.29, z, rz: Math.PI / 2 });
      batch.add('steel', new THREE.CylinderGeometry(0.115, 0.115, 0.05, 16), { x: 4, y: H - 0.29, z, rz: Math.PI / 2 });
    }
    batch.add('steel', new THREE.CylinderGeometry(0.024, 0.024, 45, 8), { x: 0, y: H - 0.46, z: -1.9, rz: Math.PI / 2 });
    batch.add('steel', new THREE.CylinderGeometry(0.024, 0.024, 45, 8), { x: 0, y: H - 0.46, z: 1.9, rz: Math.PI / 2 });

    // The city beyond the glass: the lit skyline stands at the window line on
    // each side, so the office looks out over the night city, not the sky.
    for (const side of [-1, 1]) {
      const city = new THREE.Mesh(new THREE.PlaneGeometry(width + 4, 4.8), materials.city);
      city.position.set(0, 2.45, side * (HALL.wall + 0.06));
      city.rotation.y = side > 0 ? Math.PI : 0;
      city.name = 'city';
      parent.add(city);
    }

    // The two ends of the hall: a glass wall to the city on one end, the
    // company's lit wall and sign on the other.
    const glassEnd = new THREE.Mesh(new THREE.PlaneGeometry(depth, H), materials.windowGlass);
    glassEnd.rotation.y = Math.PI / 2;
    glassEnd.position.set(HALL.x0 - 0.2, H / 2, 0);
    parent.add(glassEnd);
    const endCity = new THREE.Mesh(new THREE.PlaneGeometry(depth + 1, 4.8), materials.city);
    endCity.rotation.y = Math.PI / 2;
    endCity.position.set(HALL.x0 - 0.3, 2.45, 0);
    parent.add(endCity);
    const endWall = new THREE.Mesh(scaleUv(new THREE.PlaneGeometry(depth, H), depth / 2.4, H / 2.4), materials.wall);
    endWall.rotation.y = -Math.PI / 2;
    endWall.position.set(HALL.x1 + 0.2, H / 2, 0);
    endWall.receiveShadow = true;
    parent.add(endWall);
    for (let index = 0; index < 5; index += 1) {
      const z = -6.4 + index * 3.2;
      batch.add('alu', new THREE.BoxGeometry(0.18, H, 0.14), { x: HALL.x0 - 0.16, y: H / 2, z });
    }
    batch.add('alu', new THREE.BoxGeometry(0.18, 0.14, depth), { x: HALL.x0 - 0.16, y: H / 2, z: 0 });
    // The company's name in the hall, lit from behind the wall.
    return { width, depth, H };
  }

  function buildRoomShell(room, batch, materials, signIndex, parent) {
    const H = HALL.height;
    const north = room.side === 'north';
    const mid = room.z - (north ? -1 : 1) * (room.d / 2);
    const outer = room.z + (north ? -1 : 1) * (room.d / 2);
    const back = north ? -1 : 1;
    const corridorZ = mid;
    const doorX = room.door[0];
    const doorW = 1.25;
    const sideW = (room.w - doorW) / 2;

    // The carpet inside the room and the revealed metal line at its door.
    const carpet = new THREE.PlaneGeometry(room.w - 0.32, room.d - 0.36);
    scaleUv(carpet, 2.4, 2.4);
    batch.add('carpet', carpet, { x: room.x, y: 0.014, z: room.z, rx: -Math.PI / 2 });
    batch.add('alu', new THREE.BoxGeometry(room.w - 0.2, 0.008, 0.03), { x: room.x, y: 0.018, z: corridorZ + (north ? -0.16 : 0.16) });

    // Partition walls (plaster) and the header above the glass front.
    for (const side of [-1, 1]) {
      batch.add('wall', new THREE.BoxGeometry(0.14, H, room.d), { x: room.x + side * (room.w / 2), y: H / 2, z: room.z });
    }
    batch.add('wall', new THREE.BoxGeometry(room.w, H - 3.08, 0.14), { x: room.x, y: 3.08 + (H - 3.08) / 2, z: corridorZ });

    // The glass front: two side panels, the transom over the door, the door
    // track and the sliding door leaf, standing open beside the right panel.
    const glassH = 3.0;
    const doorH = 2.34;
    const panelZ = corridorZ + (north ? 0.045 : -0.045);
    for (const side of [-1, 1]) {
      const cx = room.x + side * (doorW / 2 + sideW / 2);
      const panel = new THREE.BoxGeometry(sideW - 0.06, glassH, 0.018);
      batch.add('glass', panel, { x: cx, y: 0.08 + glassH / 2, z: panelZ });
    }
    batch.add('glass', new THREE.BoxGeometry(doorW - 0.06, glassH - doorH, 0.018), { x: doorX, y: doorH + (glassH - doorH) / 2, z: panelZ });
    // The sliding door, slid 1.08 m to the right of its opening.
    batch.add('glass', new THREE.BoxGeometry(doorW - 0.05, doorH - 0.06, 0.03), { x: doorX + 1.06, y: 0.06 + (doorH - 0.06) / 2, z: corridorZ + (north ? -0.07 : 0.07) });
    batch.add('chrome', new THREE.BoxGeometry(0.028, 0.5, 0.045), { x: doorX + 1.52, y: 1.11, z: corridorZ + (north ? -0.1 : 0.1) });
    batch.add('alu', new THREE.BoxGeometry(room.w - 0.1, 0.05, 0.07), { x: room.x, y: 0.055, z: corridorZ });
    batch.add('alu', new THREE.BoxGeometry(room.w - 0.1, 0.05, 0.07), { x: room.x, y: 3.08, z: corridorZ });
    batch.add('alu', new THREE.BoxGeometry(doorW + 0.04, 0.05, 0.09), { x: doorX, y: doorH, z: corridorZ });

    for (const x of [room.x - room.w / 2 + 0.03, room.x + room.w / 2 - 0.03, room.x - doorW / 2, room.x + doorW / 2]) {
      batch.add('alu', new THREE.BoxGeometry(0.055, glassH, 0.07), { x, y: 0.06 + glassH / 2, z: corridorZ });
    }

    // The outer wall with its large night-city window: sill, jambs, lintel,
    // mullions and the glass itself, all facing the open office.
    const winW = 3.72;
    const winH = 2.16;
    const sillH = 0.78;
    const wallD = 0.22;
    const outerZ = outer + (north ? -0.06 : 0.06);
    for (const side of [-1, 1]) {
      const jambW = (room.w - winW) / 2;
      batch.add('wall', new THREE.BoxGeometry(jambW, H, wallD), { x: room.x + side * (winW / 2 + jambW / 2), y: H / 2, z: outerZ });
    }
    batch.add('wall', new THREE.BoxGeometry(winW, sillH, wallD), { x: room.x, y: sillH / 2, z: outerZ });
    batch.add('wall', new THREE.BoxGeometry(winW, H - sillH - winH, wallD), { x: room.x, y: sillH + winH + (H - sillH - winH) / 2, z: outerZ });
    const winZ = outer + (north ? 0.02 : -0.02);
    batch.add('windowGlass', new THREE.BoxGeometry(winW - 0.12, winH - 0.08, 0.02), { x: room.x, y: sillH + winH / 2, z: winZ });
    batch.add('alu', new THREE.BoxGeometry(winW, 0.07, 0.1), { x: room.x, y: sillH, z: winZ });
    batch.add('alu', new THREE.BoxGeometry(winW, 0.07, 0.1), { x: room.x, y: sillH + winH, z: winZ });
    batch.add('alu', new THREE.BoxGeometry(winW + 0.04, 0.09, 0.16), { x: room.x, y: sillH - 0.04, z: outerZ });
    for (const x of [room.x - winW / 2, room.x, room.x + winW / 2]) {
      batch.add('alu', new THREE.BoxGeometry(0.075, winH, 0.1), { x, y: sillH + winH / 2, z: winZ });
    }
    batch.add('alu', new THREE.BoxGeometry(winW, 0.045, 0.1), { x: room.x, y: sillH + winH * 0.54, z: winZ });

    // The department sign above the door, in the atlas, and its LED strip.
    const sign = new THREE.PlaneGeometry(1.74, 0.28);
    remapUv(sign, (signIndex % 4) / 4, 1 - (Math.floor(signIndex / 4) + 1) / 4, (signIndex % 4 + 1) / 4, 1 - Math.floor(signIndex / 4) / 4);
    batch.add('sign', sign, { x: room.x, y: 2.64, z: corridorZ + (north ? 0.075 : -0.075), ry: north ? 0 : Math.PI });

    const stripMaterial = new THREE.MeshBasicMaterial({ color: 0x6b7a8c, toneMapped: true });
    const strip = new THREE.Mesh(new THREE.BoxGeometry(room.w - 1.5, 0.045, 0.06), stripMaterial);
    strip.position.set(room.x, 3.16, corridorZ + (north ? 0.075 : -0.075));
    parent.add(strip);
    // The room's own ceiling light: a real warm light that comes on with the
    // department, and that a phone without the shadow pass leaves off.
    const roomLight = new THREE.PointLight(0xffdcb4, 0, 7.2, 2);
    roomLight.position.set(room.x, 2.98, room.z + (north ? 0.9 : -0.9));
    roomLight.visible = false;
    parent.add(roomLight);
    world.states[room.id] = { strip: stripMaterial, light: roomLight };

    // The room's two recessed ceiling panels, warm and real-looking.
    for (const offset of [-1.5, 1.5]) {
      batch.add('warmPanel', new THREE.PlaneGeometry(1.15, 0.58), { x: room.x + offset, y: H - 0.012, z: room.z, rx: Math.PI / 2 });
      batch.add('black', new THREE.BoxGeometry(1.22, 0.03, 0.65), { x: room.x + offset, y: H - 0.02, z: room.z });
    }

    // One plant per room in the outer corner, a whiteboard on one side wall
    // and a framed modern print on the other, both visible through the glass.
    buildPlant(batch, room.x - (north ? 1 : -1) * (room.w / 2 - 0.62), outer + (north ? 0.55 : -0.55), 1.55 + (signIndex % 3) * 0.12);
    const boardSide = north ? -1 : 1;
    const boardX = room.x + boardSide * (room.w / 2 - 0.16);
    batch.add('board', new THREE.PlaneGeometry(2.1, 1.12), {
      x: boardX + boardSide * 0.06,
      y: 1.78,
      z: room.z,
      ry: boardSide > 0 ? -Math.PI / 2 : Math.PI / 2,
    });
    batch.add('alu', new THREE.BoxGeometry(0.045, 1.18, 2.22), { x: boardX, y: 1.78, z: room.z });
    const artIndex = signIndex % 4;
    const artPlane = new THREE.PlaneGeometry(1.32, 0.92);
    remapUv(artPlane, (artIndex % 2) / 2, 1 - (Math.floor(artIndex / 2) + 1) / 2, (artIndex % 2 + 1) / 2, 1 - Math.floor(artIndex / 2) / 2);
    const artSide = -boardSide;
    const artX = room.x + artSide * (room.w / 2 - 0.16);
    batch.add('darkWood', new THREE.BoxGeometry(0.05, 1.02, 1.44), { x: artX, y: 2.02, z: room.z });
    batch.add('art', artPlane, {
      x: artX + artSide * 0.04,
      y: 2.02,
      z: room.z,
      ry: artSide > 0 ? -Math.PI / 2 : Math.PI / 2,
    });

    // Each desk: walnut top, steel frame and cable tray, a monitor with the
    // department's real interface, keyboard, mouse, lamp, mug and a plant.
    room.desks.forEach((desk, deskIndex) => {
      buildDesk(batch, materials, {
        x: desk[0],
        z: desk[2],
        back,
        north,
        roomIndex: signIndex,
        room,
        deskIndex,
      });
    });
  }

  function buildDesk(batch, materials, { x, z, back, north, roomIndex, room, deskIndex }) {
    addContact(batch, 2.05, 0.98, x, z);
    const top = roundedBoxGeometry(1.92, 0.058, 0.82, 0.05);
    batch.add('walnut', top, { x, y: 0.75, z });
    for (const side of [-1, 1]) {
      batch.add('steel', new THREE.BoxGeometry(0.06, 0.72, 0.72), { x: x + side * 0.86, y: 0.36, z });
      batch.add('steel', new THREE.BoxGeometry(0.07, 0.035, 0.78), { x: x + side * 0.86, y: 0.015, z });
    }
    batch.add('steel', new THREE.BoxGeometry(1.66, 0.05, 0.06), { x, y: 0.6, z: z - back * 0.3 });
    batch.add('black', new THREE.BoxGeometry(1.4, 0.08, 0.12), { x, y: 0.68, z: z + back * 0.34 });

    // The monitor faces the person (the side away from the corridor).
    const monitorZ = z - back * 0.24;
    const monitorY = 1.055;
    const ry = north ? Math.PI : 0;
    batch.add('black', roundedBoxGeometry(0.66, 0.4, 0.036, 0.025), { x, y: monitorY, z: monitorZ, ry });
    const screen = new THREE.PlaneGeometry(0.62, 0.35);
    // Every monitor of the department shows that department's live screen:
    // cell `roomIndex` of the 4 × 4 screen atlas (the servers paint it live).
    remapScreenCell(screen, roomIndex);
    batch.add('screen', screen, { x, y: monitorY, z: monitorZ + (north ? -0.021 : 0.021), ry });
    batch.add('steel', new THREE.BoxGeometry(0.05, 0.24, 0.05), { x, y: 0.86, z: monitorZ });
    batch.add('steel', roundedBoxGeometry(0.24, 0.022, 0.17, 0.02), { x, y: 0.78, z: monitorZ });

    // The keyboard and mouse on the desk near the person.
    const keyZ = z + back * 0.22;
    batch.add('black', roundedBoxGeometry(0.45, 0.02, 0.16, 0.012), { x: x - 0.12, y: 0.795, z: keyZ });
    batch.add('black', roundedBoxGeometry(0.065, 0.035, 0.11, 0.02), { x: x + 0.33, y: 0.803, z: keyZ });
    // A notebook, a pen and a mug: small, real, and different on each desk.
    if (deskIndex % 2 === 0) {
      batch.add('cloth', new THREE.BoxGeometry(0.24, 0.022, 0.31), { x: x - 0.72, y: 0.79, z: keyZ - back * 0.06, ry: 0.2 });
      batch.add('white', new THREE.BoxGeometry(0.21, 0.006, 0.28), { x: x - 0.72, y: 0.804, z: keyZ - back * 0.06, ry: 0.2 });
    } else {
      batch.add('ceramic', new THREE.CylinderGeometry(0.042, 0.036, 0.095, 14), { x: x + 0.68, y: 0.827, z: keyZ + 0.08 });
      batch.add('ceramic', new THREE.CylinderGeometry(0.042, 0.036, 0.095, 14), { x: x - 0.78, y: 0.827, z: keyZ + 0.04 });
    }
    // The desk lamp: a steel arm and a warm shade, glowing when it works.
    const lampX = x + (deskIndex % 2 === 0 ? 0.66 : -0.66);
    const lampZ = z - back * 0.1;
    batch.add('steel', new THREE.CylinderGeometry(0.085, 0.1, 0.025, 16), { x: lampX, y: 0.79, z: lampZ });
    batch.add('steel', new THREE.CylinderGeometry(0.018, 0.018, 0.34, 8), { x: lampX, y: 0.95, z: lampZ, rz: 0.25 });
    batch.add('steel', new THREE.CylinderGeometry(0.018, 0.018, 0.28, 8), { x: lampX - 0.12, y: 1.1, z: lampZ, rz: -0.9 });
    batch.add('steel', new THREE.ConeGeometry(0.1, 0.13, 16, 1, true), { x: lampX - 0.25, y: 1.08, z: lampZ, rz: -0.9 });
    batch.add('lampWarm', new THREE.SphereGeometry(0.055, 12, 10), { x: lampX - 0.25, y: 1.03, z: lampZ });

    // The chair, facing the desk, tucked into the real chair position.
    const chairZ = z + back * 0.62;
    buildChair(batch, x, chairZ, north, 0);
  }

  function buildChair(batch, x, z, north, ry = 0) {
    const yaw = north ? 0 : Math.PI;
    addContact(batch, 0.78, 0.78, x, z, 0.019);
    batch.add('chair', roundedBoxGeometry(0.5, 0.075, 0.52, 0.06), { x, y: 0.47, z, ry: yaw });
    // The backrest sits behind the person: -z for the north rooms, +z for the
    // south rooms, so the seat faces the desk they work at.
    const backZ = z - (north ? 0.26 : -0.26);
    batch.add('chair', roundedBoxGeometry(0.5, 0.62, 0.07, 0.05), { x, y: 0.84, z: backZ, ry: yaw, rx: north ? -0.08 : 0.08 });
    batch.add('steel', new THREE.CylinderGeometry(0.045, 0.055, 0.36, 12), { x, y: 0.26, z });
    for (let arm = 0; arm < 5; arm += 1) {
      const angle = (arm / 5) * Math.PI * 2 + 0.3;
      batch.add('steel', new THREE.BoxGeometry(0.31, 0.035, 0.055), {
        x: x + Math.sin(angle) * 0.15,
        y: 0.065,
        z: z + Math.cos(angle) * 0.15,
        ry: angle,
      });
      batch.add('black', new THREE.CylinderGeometry(0.032, 0.032, 0.05, 10), {
        x: x + Math.sin(angle) * 0.29,
        y: 0.038,
        z: z + Math.cos(angle) * 0.29,
        rx: Math.PI / 2,
        ry: angle,
      });
    }
    for (const side of [-1, 1]) {
      batch.add('steel', new THREE.BoxGeometry(0.045, 0.2, 0.045), { x: x + side * 0.28, y: 0.64, z: z + (north ? 0.03 : -0.03) });
      batch.add('black', roundedBoxGeometry(0.07, 0.03, 0.26, 0.02), { x: x + side * 0.28, y: 0.75, z: z + (north ? 0.02 : -0.02) });
    }
    void ry;
  }

  function leafGeometry() {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.bezierCurveTo(0.075, 0.06, 0.105, 0.2, 0.02, 0.34);
    shape.bezierCurveTo(0.01, 0.36, -0.01, 0.36, -0.02, 0.34);
    shape.bezierCurveTo(-0.105, 0.2, -0.075, 0.06, 0, 0);
    const geometry = new THREE.ShapeGeometry(shape, lowDetail ? 2 : 6);
    geometry.computeVertexNormals();
    return geometry;
  }

  function buildPlant(batch, x, z, height = 1.6) {
    addContact(batch, 0.74, 0.74, x, z, 0.019);
    batch.add('ceramic', new THREE.CylinderGeometry(0.24, 0.2, 0.4, lowDetail ? 10 : 18), { x, y: 0.2, z });
    batch.add('soil', new THREE.CylinderGeometry(0.21, 0.21, 0.03, lowDetail ? 10 : 18), { x, y: 0.4, z });
    batch.add('darkWood', new THREE.CylinderGeometry(0.028, 0.038, height * 0.62, 8), { x, y: 0.42 + height * 0.31, z });
    let seed = Math.floor((Math.abs(x) * 31 + Math.abs(z) * 17 + height * 13) * 100) % 1000;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    // A tall ficus: thin side branches, then twenty-eight pointed leaves
    // along the stems, each one small, tilted and turned in its own way.
    const branches = 5;
    for (let branch = 0; branch < branches; branch += 1) {
      const angle = (branch / branches) * Math.PI * 2 + random() * 0.5;
      const reach = 0.2 + random() * 0.22;
      const y = 0.42 + height * (0.36 + random() * 0.4);
      batch.add('darkWood', new THREE.CylinderGeometry(0.012, 0.018, reach * 2.1, 6), {
        x: x + Math.sin(angle) * reach * 0.55,
        y,
        z: z + Math.cos(angle) * reach * 0.55,
        rx: Math.cos(angle) * 0.7,
        rz: -Math.sin(angle) * 0.7,
      });
    }
    const leaf = leafGeometry();
    const leaves = lowDetail ? Math.max(14, Math.round(height * 10)) : Math.max(22, Math.round(height * 18));
    for (let index = 0; index < leaves; index += 1) {
      const angle = random() * Math.PI * 2;
      const radius = 0.1 + Math.sqrt(random()) * 0.44;
      const y = 0.48 + height * (0.25 + random() * 0.72);
      const size = 0.78 + random() * 0.42;
      batch.add('leaf', leaf, {
        x: x + Math.sin(angle) * radius,
        y,
        z: z + Math.cos(angle) * radius,
        rx: -0.45 - random() * 0.95,
        ry: angle + (random() - 0.5) * 0.8,
        rz: (random() - 0.5) * 0.9,
        sx: size,
        sy: size,
        sz: size,
      });
    }
    // The crown closes the plant with upright leaves over the trunk.
    const crown = lowDetail ? 4 : 6;
    for (let index = 0; index < crown; index += 1) {
      const angle = (index / crown) * Math.PI * 2 + random() * 0.5;
      const size = 0.7 + random() * 0.25;
      batch.add('leaf', leaf, {
        x: x + Math.sin(angle) * 0.05,
        y: 0.42 + height * 0.86,
        z: z + Math.cos(angle) * 0.05,
        rx: -0.25 - random() * 0.35,
        ry: angle,
        rz: (random() - 0.5) * 0.3,
        sx: size,
        sy: size,
        sz: size,
      });
    }
  }

  /* ---------- the founder's desk and the lounge ---------- */

  function buildFounder(parent, batch, materials) {
    const x = 0;
    const z = -0.1;
    addContact(batch, 3.5, 1.85, x, z, 0.019);
    // A woven rug anchors the desk in the hall.
    const rug = new THREE.Mesh(scaleUv(new THREE.PlaneGeometry(4.4, 2.7), 2, 1), materials.runner);
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(x, 0.016, z - 0.35);
    rug.receiveShadow = true;
    parent.add(rug);
    batch.add('alu', new THREE.BoxGeometry(4.4, 0.01, 0.03), { x, y: 0.02, z: z - 0.35 + 1.35 });
    batch.add('alu', new THREE.BoxGeometry(4.4, 0.01, 0.03), { x, y: 0.02, z: z - 0.35 - 1.35 });

    // The executive desk: walnut top with a glass writing layer, a steel
    // frame, a leather modesty panel and the desk's own three monitors.
    const top = roundedBoxGeometry(3.0, 0.075, 1.36, 0.07);
    batch.add('walnut', top, { x, y: 0.76, z });
    batch.add('glass', roundedBoxGeometry(2.7, 0.012, 1.06, 0.04), { x, y: 0.805, z: z + 0.04 });
    for (const side of [-1, 1]) {
      batch.add('steel', new THREE.BoxGeometry(0.09, 0.72, 1.16), { x: x + side * 1.38, y: 0.36, z });
      batch.add('steel', new THREE.BoxGeometry(0.1, 0.04, 1.22), { x: x + side * 1.38, y: 0.02, z });
      batch.add('steel', new THREE.BoxGeometry(0.05, 0.28, 1.16), { x: x + side * 1.05, y: 0.56, z });
    }
    batch.add('darkWood', roundedBoxGeometry(2.7, 0.52, 0.06, 0.04), { x, y: 0.49, z: z - 0.62 });
    batch.add('steel', new THREE.BoxGeometry(2.86, 0.05, 0.06), { x, y: 0.64, z: z + 0.55 });

    // Three monitors: the executive's own three live screens — cell 13 the
    // company, cell 14 the departments and cell 15 the approvals.
    const monitors = [
      { x: -0.86, ry: 0.42, w: 0.92, cell: 13 },
      { x: 0, ry: 0, w: 1.14, cell: 14 },
      { x: 0.86, ry: -0.42, w: 0.92, cell: 15 },
    ];
    for (const monitor of monitors) {
      const y = 1.12;
      const mz = z - 0.32;
      const nx = Math.sin(monitor.ry);
      const nz = Math.cos(monitor.ry);
      batch.add('black', roundedBoxGeometry(monitor.w + 0.035, 0.44, 0.04, 0.025), { x: monitor.x, y, z: mz, ry: monitor.ry });
      const screen = new THREE.PlaneGeometry(monitor.w, 0.39);
      remapScreenCell(screen, monitor.cell);
      batch.add('screen', screen, {
        x: monitor.x + nx * 0.023,
        y,
        z: mz + nz * 0.023,
        ry: monitor.ry,
      });
      batch.add('steel', new THREE.BoxGeometry(0.055, 0.3, 0.055), { x: monitor.x, y: 0.9, z: mz });
      batch.add('steel', roundedBoxGeometry(0.28, 0.025, 0.18, 0.02), { x: monitor.x, y: 0.815, z: mz });
    }
    batch.add('black', roundedBoxGeometry(0.56, 0.022, 0.17, 0.012), { x: 0, y: 0.82, z: z + 0.36 });
    batch.add('black', roundedBoxGeometry(0.07, 0.036, 0.12, 0.02), { x: 0.42, y: 0.828, z: z + 0.36 });
    // A notebook, pen, mug, phone and a paper tray on the executive desk.
    batch.add('cloth', roundedBoxGeometry(0.26, 0.025, 0.34, 0.02), { x: -1.03, y: 0.815, z: z + 0.28, ry: 0.18 });
    batch.add('white', new THREE.BoxGeometry(0.23, 0.006, 0.31), { x: -1.033, y: 0.83, z: z + 0.28, ry: 0.18 });
    batch.add('ceramic', new THREE.CylinderGeometry(0.045, 0.04, 0.1, 16), { x: 1.12, y: 0.855, z: z + 0.34 });
    batch.add('black', roundedBoxGeometry(0.15, 0.014, 0.28, 0.015), { x: 0.72, y: 0.82, z: z + 0.24, ry: -0.18 });
    batch.add('alu', roundedBoxGeometry(0.4, 0.05, 0.28, 0.02), { x: 1.16, y: 0.83, z: z - 0.1 });

    // The founder's lamp: a warm pool of light that turns amber when the
    // mission waits on the founder. Its glow is a real mesh + halo sprite.
    const lampX = -1.34;
    const lampZ = z - 0.28;
    batch.add('steel', new THREE.CylinderGeometry(0.12, 0.14, 0.03, 20), { x: lampX, y: 0.815, z: lampZ });
    batch.add('steel', new THREE.CylinderGeometry(0.024, 0.024, 0.56, 10), { x: lampX, y: 1.06, z: lampZ, rz: -0.2 });
    batch.add('steel', new THREE.CylinderGeometry(0.024, 0.024, 0.42, 10), { x: lampX + 0.22, y: 1.28, z: lampZ, rz: 1.0 });
    batch.add('steel', new THREE.ConeGeometry(0.17, 0.2, 20, 1, true), { x: lampX + 0.44, y: 1.3, z: lampZ, rz: 1.0 });
    batch.add('lampWarm', new THREE.SphereGeometry(0.07, 16, 12), { x: lampX + 0.44, y: 1.24, z: lampZ });
    world.lampGlow = materials.lampWarm;
    world.lampPosition = new THREE.Vector3(lampX + 0.44, 1.25, lampZ);
    view_halo(parent, glowTexture(), world.lampPosition, 0xffb25e, 0.55);

    // The founder's chair, matching the room chairs but taller.
    buildChair(batch, 0, z - 1.02, true, 0);
  }

  function buildLounge(parent, batch, materials, assets) {
    const x = -6.6;
    const z = 1.36;
    addContact(batch, 2.9, 1.35, x, z + 0.62, 0.02);
    addContact(batch, 1.7, 0.95, x, z - 0.34, 0.02);
    const rug = new THREE.Mesh(scaleUv(new THREE.PlaneGeometry(4.6, 2.6), 2, 1), materials.runner);
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(x, 0.018, z + 0.1);
    rug.receiveShadow = true;
    parent.add(rug);
    // The sofa: the real GlamVelvetSofa model, at its real size and facing
    // the hall (+z is away from the glass; the model faces +z).
    if (assets.sofa) {
      const sofa = assets.sofa.scene.clone(true);
      sofa.traverse((child) => {
        if (!child.isMesh) return;
        child.castShadow = true;
        child.receiveShadow = true;
        if (child.material && 'envMapIntensity' in child.material) child.material.envMapIntensity = 0.7;
      });
      const box = new THREE.Box3().setFromObject(sofa);
      const size = box.getSize(new THREE.Vector3());
      const scale = 2.5 / Math.max(size.x, 0.01);
      sofa.scale.setScalar(scale);
      const after = new THREE.Box3().setFromObject(sofa);
      sofa.position.set(x, -after.min.y, z + 0.62);
      sofa.rotation.y = Math.PI;
      parent.add(sofa);
    }
    // Coffee table, two low stools, a glass carafe and books.
    batch.add('walnut', roundedBoxGeometry(1.5, 0.06, 0.76, 0.05), { x, y: 0.4, z: z - 0.34 });
    batch.add('steel', new THREE.BoxGeometry(1.3, 0.05, 0.05), { x, y: 0.12, z: z - 0.62 });
    batch.add('steel', new THREE.BoxGeometry(1.3, 0.05, 0.05), { x, y: 0.12, z: z - 0.06 });
    for (const side of [-1, 1]) {
      batch.add('steel', new THREE.BoxGeometry(0.05, 0.36, 0.56), { x: x + side * 0.62, y: 0.2, z: z - 0.34 });
      batch.add('chair', roundedBoxGeometry(0.48, 0.05, 0.46, 0.05), { x: x + side * 1.15, y: 0.43, z: z - 0.2, ry: side * 0.4 });
      batch.add('chair', roundedBoxGeometry(0.48, 0.42, 0.06, 0.05), { x: x + side * 1.15, y: 0.66, z: z - 0.42, ry: side * 0.4, rx: -0.12 });
    }
    batch.add('cloth', roundedBoxGeometry(0.46, 0.035, 0.32, 0.02), { x: x - 0.3, y: 0.445, z: z - 0.36, ry: 0.2 });
    batch.add('cloth', roundedBoxGeometry(0.4, 0.03, 0.3, 0.02), { x: x - 0.3, y: 0.48, z: z - 0.36, ry: 0.08 });
    batch.add('ceramic', new THREE.CylinderGeometry(0.05, 0.045, 0.14, 16), { x: x + 0.34, y: 0.5, z: z - 0.34 });
    batch.add('ceramic', new THREE.CylinderGeometry(0.032, 0.036, 0.06, 14), { x: x + 0.5, y: 0.46, z: z - 0.3 });
    buildPlant(batch, x + 2.0, z + 0.6, 1.7);

    // The real IridescenceLamp model in the lounge: a chrome arc lamp that
    // catches the city light and the room's reflections.
    if (assets.lamp) {
      const lamp = assets.lamp.scene.clone(true);
      lamp.traverse((child) => {
        if (!child.isMesh) return;
        child.castShadow = true;
        child.receiveShadow = true;
        if (child.material && 'envMapIntensity' in child.material) child.material.envMapIntensity = 1.2;
      });
      const box = new THREE.Box3().setFromObject(lamp);
      const height = box.max.y - box.min.y;
      lamp.scale.setScalar(1.75 / Math.max(height, 0.01));
      const after = new THREE.Box3().setFromObject(lamp);
      lamp.position.set(x - 1.8, -after.min.y, z - 0.4);
      lamp.rotation.y = 0.8;
      parent.add(lamp);
    }
  }

  /* ---------- light ---------- */

  function buildLights(parent, batch, materials) {
    const hemi = new THREE.HemisphereLight(0xc4d8ff, 0x15171b, 0.3);
    parent.add(hemi);
    const sun = new THREE.DirectionalLight(0xa9c6ff, 1.5);
    sun.position.set(-16, 14, -18);
    sun.target.position.set(0, 0.8, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(SHADOW_OF[world.level] || 2048, SHADOW_OF[world.level] || 2048);
    sun.shadow.camera.left = -24;
    sun.shadow.camera.right = 24;
    sun.shadow.camera.top = 12;
    sun.shadow.camera.bottom = -12;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 64;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 2.5;
    sun.shadow.camera.updateProjectionMatrix();
    parent.add(sun);
    parent.add(sun.target);
    world.sun = sun;

    // Warm corridor practicals, each with a glow halo and a soft light cone.
    // The three real point lights and the two extra spots are left off at the
    // low tier: a phone or a software renderer keeps the sun, the studio HDRI
    // and the key light, and drops the per-pixel cost of the rest.
    const practical = [];
    const glow = glowTexture();
    const coneTexture = coneTextureMap();
    const cones = [];
    for (const x of [-18.6, -12.4, -6.2, 0, 6.2, 12.4, 18.6]) {
      batch.add('pendant', new THREE.BoxGeometry(1.32, 0.045, 0.1), { x, y: 2.97, z: 0 });
      batch.add('steel', new THREE.CylinderGeometry(0.007, 0.007, HALL.height - 2.97, 6), { x: x - 0.52, y: 2.97 + (HALL.height - 2.97) / 2, z: 0 });
      batch.add('steel', new THREE.CylinderGeometry(0.007, 0.007, HALL.height - 2.97, 6), { x: x + 0.52, y: 2.97 + (HALL.height - 2.97) / 2, z: 0 });
      view_halo(parent, glow, new THREE.Vector3(x, 2.93, 0), 0xffd4a0, 0.22);
      const cone = new THREE.ConeGeometry(1.32, 2.66, 20, 1, true);
      batch.add('cone', cone, { x, y: 2.97 - 1.33, z: 0 });
      if (x === -12.4 || x === 0 || x === 12.4) {
        const light = new THREE.PointLight(0xffd9ad, 38, 10, 2);
        light.position.set(x, 2.8, 0);
        // Mission 02: one point light per corridor pendant was 3 of the 15
        // per-pixel lights of medium/high; the pendant, halo and cone stay,
        // and the sun, studio HDRI and key light keep the corridor lit.
        light.visible = false;
        parent.add(light);
      }
      cones.push(x);
    }
    materials.cone = new THREE.MeshBasicMaterial({
      map: coneTexture,
      color: 0xffdcb0,
      transparent: true,
      opacity: world.level === 'low' ? 0.055 : 0.11,
      side: world.level === 'low' ? THREE.DoubleSide : THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: true,
    });
    world.coneMaterial = materials.cone;
    world.cones = cones;

    // Two real spotlights over the founder's desk: a warm key from the hall
    // side that lights the space, the founder and the person waiting there,
    // and a cool rim from behind the counter.
    const key = new THREE.SpotLight(0xffd2a2, 320, 14, 0.86, 0.82, 1.6);
    key.position.set(1.4, 3.2, 1.6);
    key.target.position.set(0, 0.95, -0.8);
    parent.add(key);
    parent.add(key.target);
    const fill = new THREE.SpotLight(0xffe4c8, 90, 12, 0.9, 0.9, 1.6);
    fill.position.set(-2.2, 2.9, 0.6);
    fill.target.position.set(0, 1.0, -0.8);
    fill.visible = world.level !== 'low';
    parent.add(fill);
    parent.add(fill.target);
    const rim = new THREE.SpotLight(0x9fc4ff, 42, 12, 0.8, 0.85, 1.7);
    rim.position.set(-2.6, 3.0, -2.8);
    rim.target.position.set(0, 1.0, -0.4);
    rim.visible = world.level !== 'low';
    parent.add(rim);
    parent.add(rim.target);
    practical.push(fill, rim);
    world.lowLights = practical;
  }

  let cachedGlow = null;
  function glowTexture() {
    if (cachedGlow) return cachedGlow;
    cachedGlow = canvasTexture(128, 128, (context, width, height) => {
      const gradient = context.createRadialGradient(width / 2, height / 2, 2, width / 2, height / 2, width / 2);
      gradient.addColorStop(0, 'rgba(255,255,255,1)');
      gradient.addColorStop(0.25, 'rgba(255,255,255,0.55)');
      gradient.addColorStop(0.6, 'rgba(255,255,255,0.16)');
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
      context.fillStyle = gradient;
      context.fillRect(0, 0, width, height);
    });
    return cachedGlow;
  }

  let cachedCone = null;
  function coneTextureMap() {
    if (cachedCone) return cachedCone;
    cachedCone = canvasTexture(64, 256, (context, width, height) => {
      const vertical = context.createLinearGradient(0, 0, 0, height);
      vertical.addColorStop(0, 'rgba(255,235,210,0.95)');
      vertical.addColorStop(0.35, 'rgba(255,225,190,0.35)');
      vertical.addColorStop(1, 'rgba(255,220,180,0)');
      context.fillStyle = vertical;
      context.fillRect(0, 0, width, height);
      const side = context.createLinearGradient(0, 0, width, 0);
      side.addColorStop(0, 'rgba(0,0,0,1)');
      side.addColorStop(0.25, 'rgba(0,0,0,0)');
      side.addColorStop(0.75, 'rgba(0,0,0,0)');
      side.addColorStop(1, 'rgba(0,0,0,1)');
      context.globalCompositeOperation = 'destination-out';
      context.fillStyle = side;
      context.fillRect(0, 0, width, height);
      context.globalCompositeOperation = 'source-over';
    });
    cachedCone.wrapS = THREE.ClampToEdgeWrapping;
    cachedCone.wrapT = THREE.ClampToEdgeWrapping;
    return cachedCone;
  }

  function view_halo(parent, map, position, color, opacity) {
    const material = new THREE.SpriteMaterial({
      map,
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.position.copy(position);
    sprite.scale.set(1.6, 1.6, 1);
    sprite.userData = { halo: true };
    parent.add(sprite);
    glowSprites.push(sprite);
    glowMaterials.push(material);
    return sprite;
  }

  function buildRoomPick(parent, room, collector) {
    const plane = new THREE.PlaneGeometry(room.w - 0.1, room.d - 0.1);
    plane.rotateX(-Math.PI / 2);
    plane.translate(room.x, 0.03, room.z);
    if (collector) {
      collector.geometries.push(plane);
      collector.ids.push(room.id);
      return;
    }
    const mesh = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
    mesh.userData = { kind: 'room', id: room.id };
    mesh.name = `pick:${room.id}`;
    parent.add(mesh);
  }

  /** One invisible mesh for every room floor: one draw call, face i/2 is a room. */
  function buildRoomPicks(parent, rooms) {
    const collector = { geometries: [], ids: [] };
    for (const room of rooms) buildRoomPick(parent, room, collector);
    if (!collector.geometries.length) return;
    const merged = collector.geometries.length > 1 ? mergeGeometries(collector.geometries, false) : collector.geometries[0];
    if (merged !== collector.geometries[0]) for (const geometry of collector.geometries) geometry.dispose();
    if (!merged) return;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
    mesh.userData = { kind: 'room', ids: collector.ids };
    mesh.name = 'pick:rooms';
    parent.add(mesh);
  }

  /* ---------- the people ---------- */

  function pickPerson(actor) {
    let hash = 0;
    const text = String(actor.id || '');
    for (let index = 0; index < text.length; index += 1) hash = (hash * 31 + text.charCodeAt(index)) % 9973;
    return hash % 2 === 0 ? 'staff-female' : 'staff-male';
  }

  function loadCharacters() {
    if (charactersPromise) return charactersPromise;
    const tier = TIER_OF[world.level] || 'high';
    charactersPromise = (async () => {
      for (const key of ['founder', 'staff-male', 'staff-female']) {
        try {
          const base = await loadAaaCharacter(key, { tier, streamTextures: true });
          people[key] = base;
          const gltf = await loadGlb(`/room/characters/aaa/assets/${key}.glb`);
          clipSets[key] = gltf && Array.isArray(gltf.animations) ? gltf.animations : [];
        } catch (error) {
          note(`${key}: ${error.message || error}`);
        }
      }
      if (world.founderRequested && people.founder) addFounder();
      return people;
    })();
    return charactersPromise;
  }

  function addFounder() {
    if (world.founder || !people.founder) return;
    const person = people.founder;
    person.holder.position.set(0, 0, -1.02);
    person.holder.rotation.y = 0;
    scene.add(person.holder);
    person.holder.traverse((child) => {
      if (!child.isMesh) return;
      child.userData = { kind: 'founder', id: 'founder' };
      child.frustumCulled = true;
      const geometry = child.geometry;
      if (geometry && !paddedSpheres.has(geometry)) {
        paddedSpheres.add(geometry);
        if (!geometry.boundingSphere) geometry.computeBoundingSphere();
        if (geometry.boundingSphere) geometry.boundingSphere.radius *= 1.4;
      }
    });
    person.setExpression('focused');
    person.setFinger('typing');
    person.play('sit', 0.4);
    world.founder = person;
  }

  async function makeActorCharacter(actor) {
    await loadCharacters();
    const key = pickPerson(actor);
    const base = people[key];
    if (!base) return null;
    let root;
    let clips;
    try {
      root = SkeletonUtils.clone(base.root);
      clips = clipSets[key] || [];
    } catch (error) {
      note(`clone failed: ${error.message || error}`);
      return null;
    }
    root.traverse((child) => {
      if (!child.isMesh) return;
      child.castShadow = world.level === 'high';
      child.receiveShadow = world.level === 'high';
      // The actor clones never write facial weights: they get the body, skin
      // and hair geometry without the 67 blendshapes, so the vertex shader is
      // not asked to blend 67 morph targets on every vertex of every person.
      const geometry = child.geometry;
      if (geometry) {
        let simple = actorGeometry.get(geometry);
        if (!simple) {
          simple = geometry.clone();
          simple.morphAttributes = {};
          simple.morphTargetsRelative = false;
          actorGeometry.set(geometry, simple);
        }
        child.geometry = simple;
        child.morphTargetInfluences = null;
        child.morphTargetDictionary = null;
      }
      // Every full person is clipped by the camera frustum with a padded
      // bind-pose sphere; the old false drew and skinned all 12 people on
      // every frame even when they were out of view.
      child.frustumCulled = true;
      const cullGeometry = child.geometry;
      if (cullGeometry && !paddedSpheres.has(cullGeometry)) {
        paddedSpheres.add(cullGeometry);
        if (!cullGeometry.boundingSphere) cullGeometry.computeBoundingSphere();
        if (cullGeometry.boundingSphere) cullGeometry.boundingSphere.radius *= 1.4;
      }
    });
    const holder = new THREE.Group();
    holder.add(root);
    const mixer = new THREE.AnimationMixer(root);
    const actions = {};
    for (const clip of clips) {
      const action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      actions[String(clip.name).toLowerCase()] = action;
    }
    let current = null;
    let clipName = null;
    let armature = null;
    let restX = 0;
    let restZ = 0;
    root.traverse((child) => {
      if (!child.isBone || armature) return;
      if (String(child.name).toLowerCase().endsWith('hips')) {
        armature = child.parent;
        restX = armature.position.x;
        restZ = armature.position.z;
      }
    });
    // The finger bones of the AAA skeleton and their own rest pose: the typing
    // layer is added onto the rest pose first, so it never accumulates, and the
    // mocap clip still drives everything above the hands.
    const fingerBones = [];
    const fingerRest = [];
    let seed = 1;
    for (const character of String(actor.id || '')) seed = (seed * 31 + character.charCodeAt(0)) % 9973;
    root.traverse((child) => {
      if (!child.isBone) return;
      if (FINGER_BONES.includes(child.name)) {
        fingerBones.push(child);
        fingerRest.push(child.quaternion.clone());
      }
    });
    let personTime = 0;
    const fingerEuler = new THREE.Euler();
    const fingerRotation = new THREE.Quaternion();
    const person = {
      holder,
      root,
      key,
      play(name, fade = 0.25) {
        const target = actions[name];
        if (!target || current === target) return false;
        const previous = current;
        target.reset();
        target.enabled = true;
        target.setEffectiveWeight(1);
        target.play();
        if (previous && fade > 0) previous.crossFadeTo(target, fade, false);
        else if (previous) previous.stop();
        current = target;
        clipName = name;
        return true;
      },
      update(dt, activity = 'waiting', lead = false) {
        personTime += dt;
        if (current) mixer.update(dt);
        if (armature && (clipName === 'walk' || clipName === 'run')) {
          armature.position.x = restX;
          armature.position.z = restZ;
        }
        const layer = fingerLayer(activity === 'meeting' && lead ? 'point' : fingerFor(activity), personTime, seed);
        for (let index = 0; index < fingerBones.length; index += 1) {
          const bone = fingerBones[index];
          bone.quaternion.copy(fingerRest[index]);
          const angles = layer && layer[bone.name];
          if (!angles) continue;
          fingerEuler.set(angles[0], angles[1], angles[2]);
          bone.quaternion.multiply(fingerRotation.setFromEuler(fingerEuler));
        }
      },
      get clip() {
        return clipName;
      },
    };
    return person;
  }

  /* ---------- state + frame ---------- */

  const FOUNDER_SEAT = { x: 0, z: -1.02 };

  function placeFor(actor, rooms, meta = {}) {
    const list = rooms && rooms.length ? rooms : world.rooms;
    const room = list.find((item) => item.id === actor.dept);
    const atX = Array.isArray(actor.at) ? actor.at[0] : 0;
    const atZ = Array.isArray(actor.at) ? actor.at[2] : 0;
    if (!room) return { x: atX, z: atZ, yaw: 0, seated: false };
    const north = room.side === 'north';
    if (actor.state === 'waiting' || actor.approvalId) {
      // The department heads who wait on the founder stand in an arc on the
      // hall side of the desk, every one of them facing the founder: one is a
      // discussion, two or more are a meeting led by the head at the centre.
      const total = Math.max(1, Number(meta.waitingTotal) || 1);
      const index = Math.max(0, Math.min(total - 1, Number(meta.waitingIndex) || 0));
      const angle =
        total <= 1
          ? 0.5
          : -0.74 + (index / Math.max(1, total - 1)) * 1.48;
      const x = Math.sin(angle) * 2.4;
      const z = FOUNDER_SEAT.z + Math.cos(angle) * 2.4;
      return { x, z, yaw: Math.atan2(FOUNDER_SEAT.x - x, FOUNDER_SEAT.z - z), seated: false };
    }
    if (actor.role === 'chief') {
      return { x: room.head[0], z: room.head[2], yaw: north ? 0 : Math.PI, seated: false };
    }
    let best = room.desks[0];
    let distance = Infinity;
    for (const desk of room.desks) {
      const d = Math.hypot(desk[0] - atX, desk[2] - atZ);
      if (d < distance) {
        distance = d;
        best = desk;
      }
    }
    const back = north ? -1 : 1;
    return { x: best[0], z: best[2] + back * 0.62, yaw: north ? 0 : Math.PI, seated: true };
  }

  function roomColor(room) {
    if (room.state === 'waiting') return 0xf5a524;
    if (room.state === 'blocked') return 0xe5484d;
    if (room.state === 'locked') return 0x27313e;
    return new THREE.Color(room.color || '#8fb8f5').getHex();
  }

  function setRooms(rooms, busy = null) {
    world.rooms = rooms || [];
    if (busy) world.busy = busy;
    if (!world.built) return;
    for (const room of world.rooms) {
      const handle = world.states[room.id];
      if (!handle) continue;
      const colour = new THREE.Color(roomColor(room));
      const bright = room.state === 'locked' ? 0.18 : room.state === 'idle' ? 0.5 : 1;
      handle.strip.color.copy(colour).multiplyScalar(bright * 2.2);
      if (handle.light) {
        // The 13 room point lights made medium/high 15 per-pixel lights each;
        // the room's warm ceiling panels, LED strip and desk lamp stay, so the
        // room is still lit without a point light evaluated on every pixel.
        handle.light.visible = false;
        handle.light.intensity = room.state === 'active' || room.state === 'waiting' ? 17 : 9;
        handle.light.color.setHex(room.state === 'blocked' ? 0xe5484d : 0xffdcb4);
      }
    }
  }

  function setWaiting(waiting) {
    world.waiting = Boolean(waiting);
  }

  function setQuality(level) {
    if (!['high', 'medium', 'low'].includes(level)) return;
    world.level = level;
    if (!world.built) return;
    const shadows = level !== 'low';
    renderer.shadowMap.enabled = shadows;
    if (world.sun) {
      world.sun.castShadow = shadows;
      const size = SHADOW_OF[level] || 1024;
      if (world.sun.shadow.mapSize.x !== size) {
        world.sun.shadow.mapSize.set(size, size);
        if (world.sun.shadow.map) {
          world.sun.shadow.map.dispose();
          world.sun.shadow.map = null;
        }
      }
    }
    if (world.coneMaterial) {
      const low = level === 'low';
      const side = low ? THREE.DoubleSide : THREE.FrontSide;
      if (world.coneMaterial.side !== side) {
        // The additive cone only shows its outside from the room's camera;
        // drawing the inner face as well was a second identical additive
        // layer. FrontSide with double the opacity is the same colour and
        // half the overdraw on medium and high; Low keeps its reference.
        world.coneMaterial.side = side;
        world.coneMaterial.opacity = low ? 0.055 : 0.11;
      }
    }
    for (const mesh of shadowCasters) {
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
    }
    for (const light of world.lowLights || []) light.visible = level !== 'low';
    if (world.rooms.length) setRooms(world.rooms, world.busy);
  }

  /**
   * Paint the monitors from the world the server sent: the thirteen department
   * screens are cell 0..12 and the founder's three monitors are cell 13..15.
   * The painter is only called when the state changed or to animate real work.
   */
  function setScreens(entries, summary, time = typeof performance !== 'undefined' ? performance.now() : 0) {
    const live = detail && detail.live;
    if (!live || !live.context) return false;
    drawLiveScreens(live.context, entries || [], summary || null, Number(time) || 0);
    live.texture.needsUpdate = true;
    world.screenPaints = (world.screenPaints || 0) + 1;
    world.screenEntries = entries || [];
    world.screenSummary = summary || null;
    return true;
  }

  function setFounderActivity(activity, lookTarget = null) {
    world.founderActivity = activity || 'unknown';
    world.lookTarget = lookTarget || null;
  }

  function update(dt, now) {
    pulse += dt;
    if (world.built) {
      const wave = world.waiting ? 0.5 + Math.abs(Math.sin(pulse * 2.4)) * 0.5 : 0.22;
      if (world.lampGlow) {
        const colour = new THREE.Color(world.waiting ? 0xffa63a : 0xfff0dc);
        world.lampGlow.color.copy(colour).multiplyScalar(world.waiting ? 2.8 + wave : 1.4);
      }
      for (const material of glowMaterials) material.opacity = world.waiting ? 0.38 + wave * 0.12 : material.userData?.base || 0.34;
    }
    if (world.founder) {
      const activity = world.founderActivity;
      const finger = activity === 'coding' || activity === 'planning' ? 'typing' : fingerFor(activity);
      world.founder.setFinger(finger);
      world.founder.setExpression(
        activity === 'error'
          ? 'concerned'
          : activity === 'completed'
            ? 'smile'
            : activity === 'discussion' || activity === 'meeting'
              ? 'friendly'
              : activity === 'coding' || activity === 'planning' || activity === 'research'
                ? 'focused'
                : 'neutral',
      );
      world.founder.lookAt(world.lookTarget);
      world.founder.update(Math.min(dt, 0.05), null);
    }
  }

  function stats() {
    const info = renderer.info?.render || null;
    const memory = renderer.info?.memory || null;
    return {
      built: world.built,
      level: world.level,
      tier: TIER_OF[world.level] || 'high',
      roomStates: Object.keys(world.states).length,
      rooms: world.rooms.length,
      busy: world.busy.size,
      founder: Boolean(world.founder),
      founderActivity: world.founderActivity,
      people: Object.keys(people).filter((key) => people[key]),
      screenPaints: world.screenPaints,
      drawCalls: info ? info.calls : null,
      triangles: info ? info.triangles : null,
      geometries: memory ? memory.geometries : null,
      textures: memory ? memory.textures : null,
      characters: Boolean(charactersPromise),
    };
  }

  /* ---------- build ---------- */

  async function build() {
    const high = world.level === 'high';
    lowDetail = world.level === 'low';
    const [woodDiff, woodNor, woodArm, wallDiff, wallNor, wallArm, env, sofa, lamp] = await Promise.all([
      loadTexture(high ? URLS.woodDiff2k : URLS.woodDiff1k, true),
      loadTexture(high ? URLS.woodNor2k : URLS.woodNor1k, false),
      loadTexture(high ? URLS.woodArm2k : URLS.woodArm1k, false),
      loadTexture(high ? URLS.wallDiff2k : URLS.wallDiff1k, true),
      loadTexture(high ? URLS.wallNor2k : URLS.wallNor1k, false),
      loadTexture(high ? URLS.wallArm2k : URLS.wallArm1k, false),
      loadEnvironment(),
      loadModel(URLS.sofa),
      loadModel(URLS.lamp),
    ]);
    if (disabled) return;
    if (env) {
      scene.environment = env;
      scene.environmentIntensity = high ? 0.72 : 0.56;
    } else {
      const fallback = studioEnvironment();
      if (fallback) {
        scene.environment = fallback;
        scene.environmentIntensity = 0.6;
      }
    }
    scene.background = new THREE.Color(0x05070b);
    scene.fog = new THREE.FogExp2(0x060a11, high ? 0.006 : 0.004);

    const { materials, live } = makeMaterials({
      textures: {
        woodDiff: woodDiff || null,
        woodNor: woodNor || null,
        woodArm: woodArm || null,
        wallDiff: wallDiff || null,
        wallNor: wallNor || null,
        wallArm: wallArm || null,
      },
    });
    detail = { materials, live };
    if (!materials.floor.map) materials.floor = new THREE.MeshStandardMaterial({ color: 0x6b543a, roughness: 0.7, metalness: 0 });
    if (!materials.wall.map) materials.wall = new THREE.MeshStandardMaterial({ color: 0x8c929b, roughness: 0.9, metalness: 0.02 });

    const root = new THREE.Group();
    root.name = 'hq-aaa';
    scene.add(root);
    const batch = makeBatch();
    const parent = (object) => root.add(object);

    buildShell(root, batch, materials);
    const roomLayout = world.rooms.length ? world.rooms : defaultRooms();
    world.rooms = roomLayout;
    roomLayout.forEach((room, index) => buildRoomShell(room, batch, materials, index, root));
    buildFounder(root, batch, materials);
    buildLounge(root, batch, materials, { sofa, lamp });
    buildLights(root, batch, materials);

    // Batches that need a material created after the lights (the light cones).
    const materialsWithCone = { ...materials, cone: materials.cone };
    batch.build(root, materialsWithCone, {
      cast: ['wall', 'concrete', 'walnut', 'darkWood', 'steel', 'alu', 'black', 'plastic', 'chair', 'cloth', 'ceramic', 'carpet', 'runner', 'darkCeiling'],
      receive: ['floor', 'wall', 'concrete', 'walnut', 'darkWood', 'steel', 'alu', 'black', 'chair', 'carpet', 'runner', 'white', 'cloth'],
    });

    // Every room can be picked on its own floor; one merged invisible mesh.
    buildRoomPicks(root, roomLayout);

    // Track shadow casters for the quality switch.
    root.traverse((child) => {
      if (child.isMesh && child.castShadow) shadowCasters.push(child);
    });

    // The two real furniture models stand in the scene as they arrive.
    world.built = true;
    world.root = root;
    note(`HQ built: ${world.states ? Object.keys(world.states).length : 0} department rooms`);
    if (world.rooms.length) setRooms(world.rooms, world.busy);
    // The founder and the staff are loaded after the room is on screen.
    loadCharacters().catch(() => {});
  }

  world.ready = build().catch((error) => {
    world.failed = String(error.message || error);
    note(`HQ failed: ${world.failed}`);
    return world;
  });

  world.requestFounder = () => {
    world.founderRequested = true;
    if (people.founder) addFounder();
  };
  return world;
}
