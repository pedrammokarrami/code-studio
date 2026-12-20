/* Studio lighting for the AAA character checks: a procedural glass-room
 * environment (PMREM from an emissive box — cool skylight, warm key, cool rim,
 * floor bounce) plus three directional lights that cast soft shadows. No HDRI
 * file is loaded, so the pack carries nothing from the room's own assets. */

import * as THREE from 'three';

export function buildStudioLighting(scene, renderer, tier = {}) {
  const envScene = new THREE.Scene();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const panel = (color, intensity, position, scale) => {
    const material = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
    material.color.multiplyScalar(intensity);
    const mesh = new THREE.Mesh(box, material);
    mesh.position.set(position[0], position[1], position[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    envScene.add(mesh);
    return mesh;
  };
  panel(0x0b0e13, 1, [0, 0, 0], [14, 14, 14]);
  panel(0xdcecff, 5.0, [0, 6.6, 0], [9, 0.2, 9]); // glass skylight
  panel(0xffdcb4, 3.4, [6.6, 2.4, 1.4], [0.2, 3.8, 4.6]); // warm key
  panel(0x9fc6ff, 2.8, [-6.2, 3.0, -3.2], [0.2, 3.4, 3.8]); // cool rim
  panel(0x3a4048, 0.9, [0, -6.6, 0], [10, 0.2, 10]); // floor bounce
  panel(0xffffff, 1.8, [0, 2.6, 7.2], [4.2, 2.6, 0.2]); // front soft box

  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(envScene, 0.035).texture;
  pmrem.dispose();
  scene.environment = environment;
  scene.environmentIntensity = tier.envIntensity ?? 0.85;

  const hemi = new THREE.HemisphereLight(0xe4ecff, 0x22262c, 0.85);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xfff1dc, 2.3);
  key.position.set(3.4, 5.6, 4.2);
  key.castShadow = tier.shadows !== false;
  key.shadow.mapSize.set(tier.shadowMapSize || 1024, tier.shadowMapSize || 1024);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 22;
  key.shadow.camera.left = -6;
  key.shadow.camera.right = 6;
  key.shadow.camera.top = 6;
  key.shadow.camera.bottom = -2;
  key.shadow.bias = -0.0006;
  key.shadow.radius = 3;
  scene.add(key);

  const rim = new THREE.DirectionalLight(0x9fc4ff, 1.5);
  rim.position.set(-4.6, 3.2, -3.8);
  scene.add(rim);

  const fill = new THREE.DirectionalLight(0xffe2c2, 0.75);
  fill.position.set(-2.6, 1.8, 4.6);
  scene.add(fill);

  return { environment, hemi, key, rim, fill };
}
