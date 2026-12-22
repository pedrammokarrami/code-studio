/* Startup Campus — visual identity and material packages.
 *
 * Pure JavaScript (no THREE import, no DOM): the room client passes THREE and
 * the scene to buildVisualIdentity. Each room gets a restrained department
 * plaque on the outer wall beside its window: a smoked-glass backplate, an
 * accent edge and a small department ring. The plates are one InstancedMesh,
 * the accent bars one more and the rings a third, so the whole campus adds at
 * most three draw calls on High, two on Medium and two on Low. No light,
 * shadow, global material or performance budget is changed here.
 *
 * The palette is the department's real colour from server/hq.js. The same
 * identity colours and the glass surface are described in docs/campus/
 * VISUAL-DESIGN.md and MATERIALS.md.
 */

export const VISUAL_IDENTITY = Object.freeze([
  { id: 'strategy', label: 'CEO & Strategy', labelFa: 'تالار استراتژی', glyph: 'compass', hex: '#e8c66b', material: 'walnut · brushed brass · smoked glass', surface: 'warm glass', trim: 'brass' },
  { id: 'research', label: 'Research & Market', labelFa: 'تحقیق و بازار', glyph: 'search', hex: '#5bc8c0', material: 'pale oak · teal anodised aluminium · clear glass', surface: 'clear glass', trim: 'teal' },
  { id: 'product', label: 'Product & R&D', labelFa: 'محصول', glyph: 'blueprint', hex: '#8fb8f5', material: 'birch · anodised aluminium · frosted glass', surface: 'frosted glass', trim: 'aluminium' },
  { id: 'engineering', label: 'Software Engineering', labelFa: 'مهندسی', glyph: 'code', hex: '#7da7d9', material: 'dark steel · anodised aluminium · smoked glass', surface: 'smoked glass', trim: 'steel' },
  { id: 'design', label: 'UI/UX & Design', labelFa: 'طراحی', glyph: 'pen', hex: '#c79bf2', material: 'pale ash · lilac lacquer · clear glass', surface: 'clear glass', trim: 'lacquer' },
  { id: 'marketing', label: 'Marketing & Growth', labelFa: 'بازاریابی و رشد', glyph: 'megaphone', hex: '#f2994a', material: 'warm oak · copper trim · smoked glass', surface: 'warm glass', trim: 'copper' },
  { id: 'sales', label: 'Sales & BD', labelFa: 'فروش', glyph: 'tag', hex: '#f2c14e', material: 'walnut · golden brass · clear glass', surface: 'clear glass', trim: 'brass' },
  { id: 'finance', label: 'Finance & Accounting', labelFa: 'مالی', glyph: 'coin', hex: '#9bd37a', material: 'dark oak · green anodised aluminium · frosted glass', surface: 'frosted glass', trim: 'green aluminium' },
  { id: 'legal', label: 'Legal & Compliance', labelFa: 'حقوقی', glyph: 'shield', hex: '#a0aec0', material: 'grey ash · satin steel · smoked glass', surface: 'smoked glass', trim: 'steel' },
  { id: 'support', label: 'Customer Support', labelFa: 'پشتیبانی', glyph: 'chat', hex: '#71c7ec', material: 'pale maple · blue anodised aluminium · clear glass', surface: 'clear glass', trim: 'blue aluminium' },
  { id: 'operations', label: 'Operations & PM', labelFa: 'عملیات', glyph: 'list', hex: '#b6c2cf', material: 'dark walnut · satin aluminium · smoked glass', surface: 'smoked glass', trim: 'aluminium' },
  { id: 'creative', label: 'Creative Studio', labelFa: 'استودیو', glyph: 'spark', hex: '#f08bb4', material: 'pale ash · rose lacquer · clear glass', surface: 'clear glass', trim: 'lacquer' },
  { id: 'data', label: 'Data & Analytics', labelFa: 'داده', glyph: 'bars', hex: '#6ee7b7', material: 'dark oak · emerald anodised aluminium · frosted glass', surface: 'frosted glass', trim: 'emerald aluminium' },
]);

export const MATERIAL_PACKAGES = Object.freeze({
  glass: {
    backplate: { color: 0x111720, roughness: 0.28, metalness: 0.45 },
    accent: { color: 0xffffff, toneMapped: true },
  },
  spacing: { plateWidth: 0.64, plateHeight: 0.34, plateDepth: 0.03, barHeight: 0.024, barDepth: 0.03, ringInner: 0.044, ringOuter: 0.068 },
  typography: 'System SF Pro / SF Pro Text; department name from the existing sign, no new font is loaded',
  motion: 'The plaque never moves; reduced motion changes nothing in the scene.',
});

export function visualIdentityFor(roomId) {
  return VISUAL_IDENTITY.find((identity) => identity.id === roomId) || null;
}

function hexOf(value) {
  const parsed = Number.parseInt(String(value || '').replace('#', ''), 16);
  return Number.isFinite(parsed) ? parsed : 0x8fb8f5;
}

/**
 * The plaque sits on the outer wall beside the window, above the equipment
 * station and opposite the plant/whiteboard. Positions are derived from the
 * room layout the server sent, never stored.
 */
export function identityPosition(room) {
  const north = room.side === 'north';
  const back = north ? -1 : 1;
  const freeSide = north ? 1 : -1;
  const outerZ = room.z + back * (room.d / 2);
  const plateZ = outerZ - back * 0.14;
  return {
    x: Number((room.x + freeSide * (room.w / 2 - 0.5)).toFixed(3)),
    y: 2.05,
    z: Number(plateZ.toFixed(3)),
    inward: -back,
    rotationY: north ? 0 : Math.PI,
  };
}

/**
 * Build the three instanced meshes: smoked-glass plates, accent edge bars and
 * the department badge ring. On Low the ring is omitted and only the top bar
 * is drawn; on Medium the ring is omitted. The builder needs only the minimal
 * THREE surface (Group, Mesh, InstancedMesh, BoxGeometry, RingGeometry,
 * Object3D, Color, MeshStandardMaterial, MeshBasicMaterial).
 */
export function buildVisualIdentity({ THREE, scene, rooms, quality = 'high' } = {}) {
  if (!THREE || !scene || !Array.isArray(rooms) || !rooms.length) return null;
  const level = ['high', 'medium', 'low'].includes(quality) ? quality : 'high';
  const root = new THREE.Group();
  root.name = 'campus-visual-identity';
  root.userData = { kind: 'visualIdentity', quality: level };
  scene.add(root);

  const spacing = MATERIAL_PACKAGES.spacing;
  const plateGeometry = new THREE.BoxGeometry(spacing.plateWidth, spacing.plateHeight, spacing.plateDepth);
  const plateMaterial = new THREE.MeshStandardMaterial({ ...MATERIAL_PACKAGES.glass.backplate });
  const accentGeometry = new THREE.BoxGeometry(1, 1, 1);
  const accentMaterial = new THREE.MeshBasicMaterial({ ...MATERIAL_PACKAGES.glass.accent });
  const ringGeometry = new THREE.RingGeometry(spacing.ringInner, spacing.ringOuter, 16);
  const plateMesh = new THREE.InstancedMesh(plateGeometry, plateMaterial, rooms.length);
  const barCount = level === 'low' ? rooms.length : rooms.length * 2;
  const barMesh = new THREE.InstancedMesh(accentGeometry, accentMaterial, barCount);
  const ringMesh = level === 'high' ? new THREE.InstancedMesh(ringGeometry, accentMaterial, rooms.length) : null;
  plateMesh.name = 'identity-plates';
  barMesh.name = 'identity-bars';
  if (ringMesh) ringMesh.name = 'identity-rings';
  for (const mesh of [plateMesh, barMesh, ringMesh]) {
    if (!mesh) continue;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    mesh.userData = { kind: 'visualIdentity' };
    root.add(mesh);
  }

  const dummy = new THREE.Object3D();
  const byRoom = new Map();
  let barIndex = 0;
  let ringIndex = 0;
  rooms.forEach((room, index) => {
    const identity = visualIdentityFor(room.id);
    if (!identity) return;
    const at = identityPosition(room);
    const hex = hexOf(room.color || identity.hex);
    const color = new THREE.Color(hex);
    dummy.position.set(at.x, at.y, at.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    plateMesh.setMatrixAt(index, dummy.matrix);

    const edgeZ = at.z + at.inward * 0.025;
    const offsets = level === 'low' ? [spacing.plateHeight / 2 - 0.035] : [spacing.plateHeight / 2 - 0.035, -spacing.plateHeight / 2 + 0.035];
    for (const offsetY of offsets) {
      dummy.position.set(at.x, at.y + offsetY, edgeZ);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(spacing.plateWidth - 0.04, spacing.barHeight, spacing.barDepth);
      dummy.updateMatrix();
      barMesh.setMatrixAt(barIndex, dummy.matrix);
      barMesh.setColorAt(barIndex, color);
      barIndex += 1;
    }
    if (ringMesh) {
      dummy.position.set(at.x, at.y, at.z + at.inward * 0.035);
      dummy.rotation.set(0, at.rotationY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      ringMesh.setMatrixAt(ringIndex, dummy.matrix);
      ringMesh.setColorAt(ringIndex, color);
      ringIndex += 1;
    }
    byRoom.set(room.id, {
      id: identity.id,
      label: identity.label,
      labelFa: identity.labelFa,
      hex: `#${hex.toString(16).padStart(6, '0')}`,
      material: identity.material,
      surface: identity.surface,
      trim: identity.trim,
      position: [at.x, at.y, at.z],
      parts: level === 'high' ? 4 : level === 'medium' ? 3 : 2,
    });
  });

  plateMesh.instanceMatrix.needsUpdate = true;
  barMesh.instanceMatrix.needsUpdate = true;
  if (barMesh.instanceColor) barMesh.instanceColor.needsUpdate = true;
  if (ringMesh) {
    ringMesh.instanceMatrix.needsUpdate = true;
    if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true;
  }

  return {
    root,
    quality: level,
    assets: byRoom.size,
    drawCalls: level === 'high' ? 3 : 2,
    instances: {
      plates: plateMesh.count,
      bars: barMesh.count,
      rings: ringMesh ? ringMesh.count : 0,
    },
    byRoom,
    dispose() {
      if (scene) scene.remove(root);
      plateGeometry.dispose?.();
      accentGeometry.dispose?.();
      ringGeometry.dispose?.();
      plateMaterial.dispose?.();
      accentMaterial.dispose?.();
    },
  };
}
