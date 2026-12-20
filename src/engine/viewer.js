import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { INTERIOR_BOUNDS } from '../world/views.js';

export async function createViewer(canvas, { lowRam = false, onProgress } = {}) {
  const lowMemDevice = (navigator.deviceMemory && navigator.deviceMemory <= 4) || matchMedia('(pointer: coarse)').matches;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !lowRam,
    alpha: false,
    depth: true,
    stencil: false,
    powerPreference: lowRam ? 'low-power' : 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = !lowRam && !lowMemDevice;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1f242c);
  scene.fog = new THREE.FogExp2(0x1f242c, 0.011);

  const camera = new THREE.PerspectiveCamera(62, 1, 0.08, 180);
  camera.rotation.order = 'YXZ';

  // Bake lightweight procedural studio environment map (no external HDR download), then immediately dispose RoomEnvironment
  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envRT = pmrem.fromScene(roomEnv, 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.65;
  roomEnv.dispose();
  pmrem.dispose();

  // Warm architectural lighting rig + daylight mood preset
  const hemi = new THREE.HemisphereLight(0xfff4e2, 0x4b4640, 0.95);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffe6c2, 1.35);
  sun.position.set(22, 16, 6);
  if (renderer.shadowMap.enabled) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 55;
    sun.shadow.camera.left = -16;
    sun.shadow.camera.right = 16;
    sun.shadow.camera.top = 14;
    sun.shadow.camera.bottom = -14;
    sun.shadow.bias = -0.0008;
    sun.target.position.set(11, 1, -9);
    scene.add(sun.target);
  }
  scene.add(sun);

  const fill = new THREE.DirectionalLight(0xd9e8ff, 0.45);
  fill.position.set(-8, 10, -18);
  scene.add(fill);

  // Subtle warm interior point lights along the main room
  const warmPts = [];
  for (const [lx, ly, lz] of [[7.8, 2.55, -8.5], [13.5, 2.55, -8.8]]) {
    const pt = new THREE.PointLight(0xffd6a0, 1.6, 13, 1.5);
    pt.position.set(lx, ly, lz);
    scene.add(pt);
    warmPts.push(pt);
  }

  let warmMood = true;
  function setMood(isWarm) {
    warmMood = isWarm;
    if (isWarm) {
      scene.background.setHex(0x1f242c);
      scene.fog.color.setHex(0x1f242c);
      hemi.color.setHex(0xfff4e2);
      hemi.intensity = 0.95;
      sun.color.setHex(0xffe6c2);
      sun.intensity = 1.35;
      renderer.toneMappingExposure = 1.08;
      for (const pt of warmPts) pt.intensity = 1.6;
    } else {
      scene.background.setHex(0xcfdce8);
      scene.fog.color.setHex(0xcfdce8);
      hemi.color.setHex(0xf2f7ff);
      hemi.intensity = 1.25;
      sun.color.setHex(0xffffff);
      sun.intensity = 1.65;
      renderer.toneMappingExposure = 1.15;
      for (const pt of warmPts) pt.intensity = 0.45;
    }
  }

  // Load Meshopt-compressed GLB model
  const loader = new GLTFLoader();
  await MeshoptDecoder.ready;
  loader.setMeshoptDecoder(MeshoptDecoder);

  let modelUrl = './models/scene.glb';
  try {
    const probe = await fetch(modelUrl, { method: 'HEAD' });
    if (!probe.ok) modelUrl = './public/models/scene.glb';
  } catch {
    modelUrl = './public/models/scene.glb';
  }
  const gltf = await new Promise((resolve, reject) => {
    loader.load(
      modelUrl,
      resolve,
      ev => {
        if (onProgress) {
          const pct = ev.total ? Math.min(99, Math.round((ev.loaded / ev.total) * 100)) : Math.min(95, Math.round((ev.loaded / 8850000) * 100));
          onProgress(pct, ev.loaded, ev.total);
        }
      },
      reject
    );
  });

  const root = gltf.scene;
  scene.add(root);
  root.updateMatrixWorld(true);

  // Smart PBR material rescue for SketchUp exports where V-Ray/custom materials become pitch-black [0,0,0] fallback with metalness=1
  const clayWall = new THREE.MeshStandardMaterial({ color: 0xe3ded5, roughness: 0.78, metalness: 0.04, side: THREE.DoubleSide });
  const clayFloor = new THREE.MeshStandardMaterial({ color: 0xc2b9ab, roughness: 0.72, metalness: 0.06, side: THREE.DoubleSide });
  const clayWood = new THREE.MeshStandardMaterial({ color: 0xb88f64, roughness: 0.64, metalness: 0.05, side: THREE.DoubleSide });
  const clayProp = new THREE.MeshStandardMaterial({ color: 0xd4cdc2, roughness: 0.68, metalness: 0.08, side: THREE.DoubleSide });
  const clayMetal = new THREE.MeshStandardMaterial({ color: 0x454950, roughness: 0.36, metalness: 0.72, side: THREE.DoubleSide });
  const clayPlant = new THREE.MeshStandardMaterial({ color: 0x5c7c47, roughness: 0.82, metalness: 0.02, side: THREE.DoubleSide });
  const clayGlass = new THREE.MeshStandardMaterial({ color: 0xcde2ea, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.32, side: THREE.DoubleSide });

  const footprints = [];
  const floorBoxes = [];
  const box = new THREE.Box3();
  const seenMats = new Set();

  root.traverse(obj => {
    if (!obj.isMesh) return;
    obj.frustumCulled = true;
    if (renderer.shadowMap.enabled) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }

    box.setFromObject(obj);
    const hasBox = !box.isEmpty();
    const dx = hasBox ? box.max.x - box.min.x : 0;
    const dy = hasBox ? box.max.y - box.min.y : 0;
    const dz = hasBox ? box.max.z - box.min.z : 0;
    const label = ((obj.name || '') + ' ' + (obj.parent?.name || '')).toLowerCase();

    const fixMat = m => {
      if (!m) return m;
      const isBlackFallback = !m.map && m.color && m.color.r < 0.02 && m.color.g < 0.02 && m.color.b < 0.02;
      if (isBlackFallback) {
        if (/plant|tree|olive|leaf|bush|grass|foliage/.test(label)) return clayPlant;
        if (/miele|steel|metal|chrome|alum|pipe|frame|handle|hood/.test(label)) return clayMetal;
        if (/glass|window|kính/.test(label)) return clayGlass;
        if (hasBox && dy <= 0.22 && (dx > 2.0 || dz > 2.0) && box.max.y < 0.4) return clayFloor;
        if (hasBox && dy <= 0.45 && box.min.y >= 2.2 && (dx > 2.0 || dz > 2.0)) return clayWall;
        if (hasBox && dy > 1.7 && (dx < 0.35 || dz < 0.35) && Math.max(dx, dz) > 1.5) return clayWall;
        if (hasBox && dy > 0.5 && dy < 1.3 && dx * dz > 0.35 && dx * dz < 4.5) return clayWood;
        return clayProp;
      }
      if (!seenMats.has(m)) {
        seenMats.add(m);
        m.side = THREE.DoubleSide;
        // Fix SketchUp glTF exporter omitting metallicFactor (defaults to 1.0) or setting roughness=0
        if (m.metalness > 0.85 && !m.metalnessMap) m.metalness = 0.08;
        if (m.roughness < 0.08 && !m.roughnessMap) m.roughness = m.map ? 0.45 : 0.68;
        if (m.map) m.map.anisotropy = lowRam ? 1 : 4;
      }
      return m;
    };

    if (Array.isArray(obj.material)) obj.material = obj.material.map(fixMat);
    else obj.material = fixMat(obj.material);

    if (!hasBox) return;

    // Track raised floor / platform heights inside main building for smooth step-up walking
    if (
      box.min.y >= -0.2 && box.max.y <= 0.35 &&
      dx > 1.2 && dz > 1.2 &&
      box.max.x > INTERIOR_BOUNDS.minX && box.min.x < INTERIOR_BOUNDS.maxX &&
      box.max.z > INTERIOR_BOUNDS.minZ && box.min.z < INTERIOR_BOUNDS.maxZ
    ) {
      floorBoxes.push({
        minX: box.min.x, maxX: box.max.x,
        minZ: box.min.z, maxZ: box.max.z,
        topY: box.max.y,
      });
    }

    // Collect clean architectural & furniture footprints inside the main room for the 2D minimap
    if (
      box.min.y < 2.4 && box.max.y > 0.08 &&
      box.max.x > INTERIOR_BOUNDS.minX && box.min.x < INTERIOR_BOUNDS.maxX &&
      box.max.z > INTERIOR_BOUNDS.minZ && box.min.z < INTERIOR_BOUNDS.maxZ &&
      (dx < 14 && dz < 14) && (dx > 0.25 || dz > 0.25)
    ) {
      const wall = dy > 1.6 && (dx < 0.45 || dz < 0.45);
      const platform = dy <= 0.25 && dx > 2 && dz > 2;
      if (wall || platform || (dy > 0.35 && dy < 1.6 && dx * dz > 0.25)) {
        footprints.push({
          minX: Math.max(INTERIOR_BOUNDS.minX, box.min.x),
          maxX: Math.min(INTERIOR_BOUNDS.maxX, box.max.x),
          minZ: Math.max(INTERIOR_BOUNDS.minZ, box.min.z),
          maxZ: Math.min(INTERIOR_BOUNDS.maxZ, box.max.z),
          wall,
          platform,
        });
      }
    }
  });

  function getFloorHeight(x, z) {
    let y = INTERIOR_BOUNDS.floorY;
    for (let i = 0; i < floorBoxes.length; i++) {
      const fb = floorBoxes[i];
      if (x >= fb.minX && x <= fb.maxX && z >= fb.minZ && z <= fb.maxZ && fb.topY > y && fb.topY <= 0.3) {
        y = fb.topY;
      }
    }
    return y;
  }

  const maxPixels = lowRam ? 920000 : lowMemDevice ? 1100000 : 1450000;
  const maxDpr = lowRam ? 1.1 : lowMemDevice ? 1.25 : 1.35;
  let lastW = 0, lastH = 0;

  function paint(pos, zoom = 0) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const res = Math.min(window.devicePixelRatio || 1, maxDpr, Math.sqrt(maxPixels / (w * h)));
    const W = Math.max(1, Math.round(w * res));
    const H = Math.max(1, Math.round(h * res));
    if (W !== lastW || H !== lastH) {
      lastW = W;
      lastH = H;
      renderer.setPixelRatio(1);
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
    }
    const targetFov = Math.max(24, Math.min(82, 62 * Math.pow(0.89, zoom)));
    if (Math.abs(camera.fov - targetFov) > 0.01) {
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    } else if (camera.aspect !== W / H) {
      camera.updateProjectionMatrix();
    }
    camera.position.set(pos[0], pos[1], pos[2]);
    camera.rotation.set(pos[4], pos[3], 0, 'YXZ');
    renderer.render(scene, camera);
  }

  return {
    paint,
    footprints,
    getFloorHeight,
    setMood,
    getMood: () => warmMood,
  };
}
