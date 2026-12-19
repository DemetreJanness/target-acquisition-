import * as THREE from 'three';
import type { DoorState, LocationArchetype, MapData, MatchSnapshot } from '../sim/types';
import type { GraphicsSceneRig } from './lighting';

export interface DoorVisual {
  id: string;
  pivot: THREE.Group;
  panel: THREE.Mesh;
  hitBox: THREE.Mesh;
  stackMarkers: THREE.Group;
}

export interface WorldVisuals {
  root: THREE.Group;
  groundPlane: THREE.Mesh;
  doorVisuals: Map<string, DoorVisual>;
  doorHitMeshes: THREE.Object3D[];
  vaultBagGroup: THREE.Group;
  vaultBagRing: THREE.Mesh;
  vanLightMat: THREE.MeshBasicMaterial;
  vanBeaconMat: THREE.MeshBasicMaterial;
  alarmLight: THREE.PointLight;
  update: (snapshot: MatchSnapshot, hoveredDoorId: string | null, time: number) => void;
  dispose: () => void;
}

function createFloorGridTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Rich matte tactical concrete base
  ctx.fillStyle = '#252b34';
  ctx.fillRect(0, 0, size, size);

  // Deterministic subtle concrete grain & micro-panel variation
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const s = 1 + Math.floor(rand() * 3);
    const bright = rand() > 0.5;
    ctx.fillStyle = bright ? 'rgba(203, 213, 225, 0.032)' : 'rgba(15, 23, 42, 0.065)';
    ctx.fillRect(x, y, s, s);
  }

  // Tile covers 5m x 5m -> 5 subdivisions of 1m each
  const step = size / 5;

  // Subtle recessed slab tonal shift on alternating 1m tiles
  for (let gx = 0; gx < 5; gx++) {
    for (let gy = 0; gy < 5; gy++) {
      if ((gx + gy) % 2 === 0) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.015)';
        ctx.fillRect(gx * step, gy * step, step, step);
      }
    }
  }

  // 1m minor grid lines (crisp tactical readability)
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.lineWidth = 2;
  for (let i = 1; i < 5; i++) {
    const p = Math.round(i * step) + 0.5;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // 5m major grid border (high contrast)
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.58)';
  ctx.lineWidth = 5;
  ctx.strokeRect(2.5, 2.5, size - 5, size - 5);

  // Subtle tactical corner crosshair ticks at 5m intersections
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.78)';
  ctx.lineWidth = 4;
  const tick = 22;
  ctx.beginPath();
  ctx.moveTo(0, 2);
  ctx.lineTo(tick, 2);
  ctx.moveTo(2, 0);
  ctx.lineTo(2, tick);
  ctx.moveTo(size - tick, 2);
  ctx.lineTo(size, 2);
  ctx.moveTo(2, size - tick);
  ctx.lineTo(2, size);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function createConcreteTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#d4dae3';
  ctx.fillRect(0, 0, size, size);

  // Subtle architectural formwork bands
  ctx.fillStyle = 'rgba(15, 23, 42, 0.06)';
  ctx.fillRect(0, 0, size, 12);
  ctx.fillRect(0, 126, size, 4);
  ctx.fillRect(0, size - 14, size, 14);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 1600; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const w = 1 + Math.floor(rand() * 3);
    const h = 1 + Math.floor(rand() * 2);
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 42, 0.08)';
    ctx.fillRect(x, y, w, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createAsphaltTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#181e28';
  ctx.fillRect(0, 0, size, size);

  // Subtle longitudinal tire wear lanes
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  ctx.fillRect(70, 0, 56, size);
  ctx.fillRect(190, 0, 56, size);
  ctx.fillRect(280, 0, 56, size);
  ctx.fillRect(396, 0, 56, size);

  let seed = 9001;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 3600; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    ctx.fillStyle = rand() > 0.5 ? 'rgba(148, 163, 184, 0.05)' : 'rgba(2, 6, 23, 0.09)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function createExtractionStripeTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#14532d';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#16a34a';
  ctx.lineWidth = 24;
  for (let i = -size; i < size * 2; i += 48) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();
  }

  // Crisp bright green border
  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, size - 10, size - 10);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createSkyboxDome(): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const geo = new THREE.SphereGeometry(120, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenithColor: { value: new THREE.Color(0x070d1b) },
      uMidColor: { value: new THREE.Color(0x162542) },
      uHorizonColor: { value: new THREE.Color(0x2d486b) },
      uGlowColor: { value: new THREE.Color(0x3b6ea5) },
      uGroundColor: { value: new THREE.Color(0x0b1120) },
      uBlackout: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenithColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGlowColor;
      uniform vec3 uGroundColor;
      uniform float uBlackout;
      varying vec3 vWorldDir;

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = d.y;

        vec3 col;
        if (h >= 0.0) {
          float tMid = smoothstep(0.0, 0.26, h);
          float tZen = smoothstep(0.18, 0.82, h);
          col = mix(uHorizonColor, uMidColor, tMid);
          col = mix(col, uZenithColor, tZen);

          // Soft directional sunset/dusk rim glow along the horizon
          float horizonBand = exp(-h * 9.5);
          float azimuthGlow = 0.5 + 0.5 * dot(normalize(vec2(d.x, d.z) + vec2(0.0001)), normalize(vec2(0.55, -0.83)));
          col += uGlowColor * horizonBand * (0.28 + 0.32 * azimuthGlow);

          // Subtle stylized distant urban skyline silhouette near the horizon
          float ang = atan(d.z, d.x);
          float b1 = step(0.32, fract(ang * 5.2)) * 0.032;
          float b2 = step(0.58, fract(ang * 11.7 + 0.35)) * 0.022;
          float b3 = step(0.72, fract(ang * 19.3 + 0.12)) * 0.014;
          float skyLineH = 0.012 + b1 + b2 + b3;
          float inCity = 1.0 - smoothstep(skyLineH - 0.004, skyLineH + 0.004, h);
          col = mix(col, vec3(0.06, 0.09, 0.16), inCity * 0.65);
        } else {
          col = mix(uHorizonColor * 0.45, uGroundColor, smoothstep(0.0, -0.25, h));
        }

        col *= mix(1.0, 0.22, uBlackout);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  return { mesh, mat };
}

function getArchetypeAccents(archetype: LocationArchetype): { windowHex: number; stripHex: number } {
  switch (archetype) {
    case 'dockside_warehouse':
      return { windowHex: 0xf59e0b, stripHex: 0x38bdf8 };
    case 'penthouse_suite':
      return { windowHex: 0x67e8f9, stripHex: 0x38bdf8 };
    case 'roadside_motel':
      return { windowHex: 0xfb923c, stripHex: 0x2dd4bf };
    case 'vault_bank':
    default:
      return { windowHex: 0x38bdf8, stripHex: 0x60a5fa };
  }
}

/**
 * Generates the entire CQB building, architectural wall caps/trim, exterior windows & light strips,
 * skybox gradient, doors, cover, exterior staging/getaway alley, high-contrast 1m/5m floor grid,
 * Vault Bag, and Extraction Bay directly from `MapData` (single source of truth).
 */
export function buildGreyboxWorld(scene: THREE.Scene, map: MapData): WorldVisuals {
  const root = new THREE.Group();
  scene.add(root);

  // Track shared GPU assets so dispose() releases every geometry/material/texture cleanly
  const ownedGeometries = new Set<THREE.BufferGeometry>();
  const ownedMaterials = new Set<THREE.Material>();
  const ownedTextures = new Set<THREE.Texture>();

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeometries.add(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.add(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    ownedTextures.add(t);
    return t;
  };

  // Shared unit primitives — drastically reduces buffer allocations & holds 60fps
  const unitBoxGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  const unitEdgesGeo = trackGeo(new THREE.EdgesGeometry(unitBoxGeo));
  const edgeMatDark = trackMat(
    new THREE.LineBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.44 })
  );
  const edgeMatSoftWall = trackMat(
    new THREE.LineBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.85 })
  );

  const addScaledBox = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    options?: { edges?: THREE.LineBasicMaterial | null; cast?: boolean; receive?: boolean }
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(unitBoxGeo, mat);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    mesh.castShadow = options?.cast ?? true;
    mesh.receiveShadow = options?.receive ?? true;
    const edgeMat = options?.edges === undefined ? edgeMatDark : options.edges;
    if (edgeMat) {
      mesh.add(new THREE.LineSegments(unitEdgesGeo, edgeMat));
    }
    parent.add(mesh);
    return mesh;
  };

  // Fallback lights ONLY if lighting.ts (`setupGraphics`) has not attached yet.
  // If `setupGraphics` runs later, it automatically disables any `userData.isFallbackLight` lights.
  let fallbackAmbient: THREE.AmbientLight | null = null;
  let fallbackSun: THREE.DirectionalLight | null = null;
  if (!scene.userData?.graphicsRig) {
    fallbackAmbient = new THREE.AmbientLight(0xdbeafe, 0.72);
    fallbackAmbient.userData.isFallbackLight = true;
    root.add(fallbackAmbient);

    const fallbackHemi = new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 0.45);
    fallbackHemi.userData.isFallbackLight = true;
    root.add(fallbackHemi);

    fallbackSun = new THREE.DirectionalLight(0xffffff, 0.9);
    fallbackSun.position.set(18, 38, 22);
    fallbackSun.castShadow = true;
    fallbackSun.shadow.mapSize.set(1024, 1024);
    fallbackSun.shadow.camera.near = 5;
    fallbackSun.shadow.camera.far = 110;
    const s = 34;
    fallbackSun.shadow.camera.left = -s;
    fallbackSun.shadow.camera.right = s;
    fallbackSun.shadow.camera.top = s;
    fallbackSun.shadow.camera.bottom = -s;
    fallbackSun.shadow.bias = -0.0005;
    fallbackSun.userData.isFallbackLight = true;
    root.add(fallbackSun);
  }

  const alarmLight = new THREE.PointLight(0xef4444, 0, 26, 1.5);
  alarmLight.position.set(map.objectiveSpawn.x, 3.0, map.objectiveSpawn.z);
  root.add(alarmLight);

  // Skybox gradient dome (follows chase focus so player never drives out of it)
  const skybox = createSkyboxDome();
  trackGeo(skybox.mesh.geometry);
  trackMat(skybox.mat);
  root.add(skybox.mesh);

  // Shared PBR surface textures
  const concreteTex = trackTex(createConcreteTexture());
  const asphaltTex = trackTex(createAsphaltTexture());
  const floorTex = trackTex(createFloorGridTexture());
  const extractionTex = trackTex(createExtractionStripeTexture());

  // 0. Outer City Pursuit Street Loop (textured asphalt slab + lane lines + highway gantries)
  const rb = map.roadBounds;
  const roadW = rb.maxX - rb.minX;
  const roadD = rb.maxZ - rb.minZ;
  asphaltTex.repeat.set(roadW / 18, roadD / 18);

  const asphaltGeo = trackGeo(new THREE.PlaneGeometry(roadW, roadD));
  const asphaltMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: asphaltTex,
      roughness: 0.9,
      metalness: 0.05,
    })
  );
  const asphaltPlane = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphaltPlane.rotation.x = -Math.PI / 2;
  asphaltPlane.position.set((rb.minX + rb.maxX) / 2, -0.04, (rb.minZ + rb.maxZ) / 2);
  asphaltPlane.receiveShadow = true;
  root.add(asphaltPlane);

  // Dashed highway lane markings stretching along the 850m NFS pursuit highway
  const laneYellowMat = trackMat(new THREE.LineDashedMaterial({ color: 0xeab308, dashSize: 4.0, gapSize: 2.0 }));
  const laneWhiteMat = trackMat(new THREE.LineDashedMaterial({ color: 0x94a3b8, dashSize: 3.0, gapSize: 4.5 }));
  const makeLaneLine = (x: number, mat: THREE.LineDashedMaterial) => {
    const geo = trackGeo(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(x, 0.018, 30),
        new THREE.Vector3(x, 0.018, -860),
      ])
    );
    const ln = new THREE.Line(geo, mat);
    ln.computeLineDistances();
    root.add(ln);
  };
  makeLaneLine(-0.25, laneYellowMat);
  makeLaneLine(0.25, laneYellowMat);
  makeLaneLine(-11.0, laneWhiteMat);
  makeLaneLine(11.0, laneWhiteMat);

  // Overhead Highway Overpass Gantry Arches every 80m with emissive signs & light-strips
  const archMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72, metalness: 0.28 })
  );
  const archSignMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x16a34a,
      emissive: 0x22c55e,
      emissiveIntensity: 1.15,
      roughness: 0.35,
      metalness: 0.1,
    })
  );
  const archStripMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.55,
      roughness: 0.2,
    })
  );
  for (let z = -90; z >= -810; z -= 80) {
    addScaledBox(root, 1.2, 8.2, 1.4, -22.8, 4.1, z, archMat);
    addScaledBox(root, 1.2, 8.2, 1.4, 22.8, 4.1, z, archMat);
    addScaledBox(root, 46.8, 1.1, 1.4, 0, 8.2, z, archMat);
    // Glowing highway overhead exit sign & twin LED strips
    addScaledBox(root, 11.5, 1.6, 0.25, 0, 7.6, z + 0.8, archSignMat, { edges: null });
    addScaledBox(root, 14.0, 0.14, 0.16, -13.5, 7.62, z + 0.72, archStripMat, {
      edges: null,
      cast: false,
    });
    addScaledBox(root, 14.0, 0.14, 0.16, 13.5, 7.62, z + 0.72, archStripMat, {
      edges: null,
      cast: false,
    });
  }

  // Dynamic Spike Strip Hazard Markers on Highway
  const spikeGroup = new THREE.Group();
  root.add(spikeGroup);
  const spikeMeshes = new Map<string, THREE.Mesh>();

  // Enforcer Building Defenses: Security Cameras (with amber FOV cone) & Red Laser Tripwires
  const defenseGroup = new THREE.Group();
  root.add(defenseGroup);
  const camMeshes = new Map<string, { root: THREE.Group; coneMat: THREE.MeshBasicMaterial }>();
  const laserMeshes = new Map<string, THREE.Mesh>();
  const camHousingMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.5 })
  );
  const camLensMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    })
  );
  const camConeGeo = trackGeo(new THREE.CircleGeometry(7.5, 16, Math.PI / 2 - 0.65, 1.3));
  camConeGeo.rotateX(-Math.PI / 2);
  const laserMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xff2222,
      emissiveIntensity: 2.2,
      roughness: 0.1,
    })
  );

  // Highway roadblocks & orange barricades with coping trim
  const roadBlockMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      map: concreteTex,
      roughness: 0.85,
      metalness: 0.08,
    })
  );
  const barricadeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0x7c2d12,
      emissiveIntensity: 0.22,
      roughness: 0.62,
      metalness: 0.12,
    })
  );
  const capMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.52, metalness: 0.28 })
  );
  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.65, metalness: 0.22 })
  );

  for (const rc of map.roadColliders) {
    const w = rc.maxX - rc.minX;
    const h = rc.maxY - rc.minY;
    const d = rc.maxZ - rc.minZ;
    const cx = (rc.minX + rc.maxX) / 2;
    const cy = (rc.minY + rc.maxY) / 2;
    const cz = (rc.minZ + rc.maxZ) / 2;
    const isBarricade = rc.id.startsWith('hwy_rb_') || rc.id.startsWith('hwy_ch_');
    addScaledBox(root, w, h, d, cx, cy, cz, isBarricade ? barricadeMat : roadBlockMat);
    if (isBarricade) {
      // Crisp top warning trim on highway barricades
      addScaledBox(root, w + 0.06, 0.09, d + 0.06, cx, rc.maxY + 0.04, cz, capMat, {
        edges: null,
        cast: false,
      });
    }
  }

  // Pursuit Helicopter Sweeping Spotlight Ring + Volumetric Beam Cone + Overhead Point Light
  const chopperSpotRing = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(5.8, 32)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfef9c3,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    )
  );
  chopperSpotRing.rotation.x = -Math.PI / 2;
  chopperSpotRing.position.set(0, 0.05, -30);
  chopperSpotRing.visible = false;
  root.add(chopperSpotRing);

  const chopperBeamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfef9c3,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    })
  );
  const chopperBeam = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.45, 5.6, 15, 20, 1, true)),
    chopperBeamMat
  );
  chopperBeam.position.set(0, 7.5, -30);
  chopperBeam.visible = false;
  root.add(chopperBeam);

  const chopperLight = new THREE.PointLight(0xfef9c3, 0, 36, 1.4);
  chopperLight.position.set(0, 14, -30);
  root.add(chopperLight);

  // 3D Police Pursuit Helicopter hovering at `chase.chopper.pos` (Heat 4+)
  const chopperBodyMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.38, metalness: 0.42 })
  );
  const windshieldMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x090f1a, roughness: 0.12, metalness: 0.88 })
  );
  const chopperRotorMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45, metalness: 0.6 })
  );
  const chopperSirenMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    })
  );
  const chopperVisual = new THREE.Group();
  chopperVisual.visible = false;
  addScaledBox(chopperVisual, 1.9, 1.4, 4.4, 0, 0, 0, chopperBodyMat);
  addScaledBox(chopperVisual, 1.65, 0.75, 1.4, 0, 0.05, -2.0, windshieldMat, { edges: null });
  addScaledBox(chopperVisual, 0.45, 0.48, 3.8, 0, 0.12, 3.6, chopperBodyMat);
  addScaledBox(chopperVisual, 0.18, 1.15, 0.65, 0, 0.48, 5.4, chopperBodyMat);
  // Skids
  addScaledBox(chopperVisual, 0.14, 0.14, 3.6, -1.05, -0.95, 0, chopperRotorMat, { edges: null });
  addScaledBox(chopperVisual, 0.14, 0.14, 3.6, 1.05, -0.95, 0, chopperRotorMat, { edges: null });
  // Belly strobe beacon
  addScaledBox(chopperVisual, 0.42, 0.2, 0.42, 0, -0.78, -0.4, chopperSirenMat, {
    edges: null,
    cast: false,
  });
  const mainRotorGroup = new THREE.Group();
  mainRotorGroup.position.set(0, 0.92, 0);
  addScaledBox(mainRotorGroup, 8.6, 0.08, 0.34, 0, 0, 0, chopperRotorMat, { edges: null });
  addScaledBox(mainRotorGroup, 0.34, 0.08, 8.6, 0, 0, 0, chopperRotorMat, { edges: null });
  chopperVisual.add(mainRotorGroup);
  root.add(chopperVisual);

  // Dynamic Launch Ramps & Police Roadblocks (synced from `snapshot.chase.ramps` / `roadblocks`)
  const rampGroup = new THREE.Group();
  root.add(rampGroup);
  const rampMeshes = new Map<string, THREE.Group>();
  const rampDeckMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72, metalness: 0.25 })
  );
  const rampChevronMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xf97316,
      emissiveIntensity: 1.75,
      roughness: 0.25,
    })
  );

  const roadblockGroup = new THREE.Group();
  root.add(roadblockGroup);
  const roadblockVisuals = new Map<
    string,
    {
      group: THREE.Group;
      spikeMesh: THREE.Mesh;
      sirenL: THREE.MeshStandardMaterial;
      sirenR: THREE.MeshStandardMaterial;
    }
  >();
  const rbCruiserMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.36, metalness: 0.34 })
  );
  const rbSpikeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.5,
      roughness: 0.3,
    })
  );

  // Emissive pulsing extraction & highway escape materials
  const extractionGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x22c55e,
      emissiveIntensity: 1.55,
      roughness: 0.25,
      metalness: 0.1,
    })
  );
  const extractionPulseMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const bollardBodyMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.45 })
  );

  const buildExtractionPerimeter = (
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number
  ): THREE.Mesh => {
    const zw = maxX - minX;
    const zd = maxZ - minZ;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const stripThick = 0.16;
    const stripH = 0.06;

    // Emissive green border bars around the extraction pad
    addScaledBox(root, zw + stripThick, stripH, stripThick, cx, stripH / 2, minZ, extractionGlowMat, {
      edges: null,
      cast: false,
    });
    addScaledBox(root, zw + stripThick, stripH, stripThick, cx, stripH / 2, maxZ, extractionGlowMat, {
      edges: null,
      cast: false,
    });
    addScaledBox(root, stripThick, stripH, zd, minX, stripH / 2, cz, extractionGlowMat, {
      edges: null,
      cast: false,
    });
    addScaledBox(root, stripThick, stripH, zd, maxX, stripH / 2, cz, extractionGlowMat, {
      edges: null,
      cast: false,
    });

    // 4 Corner extraction beacon bollards
    for (const bx of [minX, maxX]) {
      for (const bz of [minZ, maxZ]) {
        addScaledBox(root, 0.22, 0.72, 0.22, bx, 0.36, bz, bollardBodyMat, { edges: null });
        addScaledBox(root, 0.25, 0.18, 0.25, bx, 0.78, bz, extractionGlowMat, {
          edges: null,
          cast: false,
        });
      }
    }

    // Pulsing expanding emissive floor ring centered on the zone
    const radius = Math.min(zw, zd) * 0.42;
    const pulseRing = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(Math.max(0.6, radius * 0.84), Math.max(0.9, radius), 36)),
      extractionPulseMat
    );
    pulseRing.rotation.x = -Math.PI / 2;
    pulseRing.position.set(cx, 0.042, cz);
    root.add(pulseRing);
    return pulseRing;
  };

  // SW Highway Escape Zone (bright green striped extraction target for M2 Hot Pursuit)
  const hwy = map.escapeHighwayZone;
  const hwyMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(hwy.maxX - hwy.minX, hwy.maxZ - hwy.minZ)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: extractionTex,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      })
    )
  );
  hwyMesh.rotation.x = -Math.PI / 2;
  hwyMesh.position.set((hwy.minX + hwy.maxX) / 2, 0.025, (hwy.minZ + hwy.maxZ) / 2);
  root.add(hwyMesh);
  const hwyPulseRing = buildExtractionPerimeter(hwy.minX, hwy.maxX, hwy.minZ, hwy.maxZ);

  // 1. Floor with high-contrast 1m minor / 5m major grid + subtle concrete PBR specular
  const mapW = map.bounds.maxX - map.bounds.minX;
  const mapD = map.bounds.maxZ - map.bounds.minZ;
  floorTex.repeat.set(mapW / 5, mapD / 5);

  const groundPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(mapW, mapD)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: floorTex,
        roughness: 0.85,
        metalness: 0.06,
      })
    )
  );
  groundPlane.rotation.x = -Math.PI / 2;
  groundPlane.position.set(
    (map.bounds.minX + map.bounds.maxX) / 2,
    0,
    (map.bounds.minZ + map.bounds.maxZ) / 2
  );
  groundPlane.receiveShadow = true;
  groundPlane.userData.isFloor = true;
  root.add(groundPlane);

  // Subtle interior floor pad tint so building footprint reads immediately in Top-Down
  const bf = map.buildingFootprint;
  const interiorPad = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(bf.maxX - bf.minX, bf.maxZ - bf.minZ)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x64748b,
        roughness: 0.72,
        metalness: 0.08,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      })
    )
  );
  interiorPad.rotation.x = -Math.PI / 2;
  interiorPad.position.set((bf.minX + bf.maxX) / 2, 0.006, (bf.minZ + bf.maxZ) / 2);
  interiorPad.receiveShadow = true;
  root.add(interiorPad);

  // 2. Materials matching Visual Language Contract (upgraded to PBR MeshStandardMaterial)
  const wallMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x525d6d,
      map: concreteTex,
      roughness: 0.84,
      metalness: 0.08,
    })
  );
  const softWallBaseColor = 0x9ca3af; // Lighter drywall grey (breachable!)
  const coverMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b4453,
      map: concreteTex,
      roughness: 0.78,
      metalness: 0.14,
    })
  );
  const pillarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b5769,
      map: concreteTex,
      roughness: 0.74,
      metalness: 0.16,
    })
  );
  const perimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      map: concreteTex,
      roughness: 0.86,
      metalness: 0.1,
    })
  );
  const vanBodyMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.35 })
  );
  const vanLightMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x475569 }));
  const vanBeaconMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x334155 }));

  // Building exterior window & emissive light-strip accents (archetype-themed)
  const accents = getArchetypeAccents(map.archetype);
  const windowFrameMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.25, metalness: 0.75 })
  );
  const windowGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: accents.windowHex,
      emissive: accents.windowHex,
      emissiveIntensity: 0.85,
      roughness: 0.12,
      metalness: 0.65,
    })
  );
  const extLightStripMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: accents.stripHex,
      emissive: accents.stripHex,
      emissiveIntensity: 1.45,
      roughness: 0.2,
    })
  );
  const softWallTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 0.45,
      roughness: 0.5,
    })
  );

  let staticVanMesh: THREE.Mesh | null = null;
  const softWallMeshes = new Map<string, THREE.Mesh>();

  const addExteriorAccentsIfBoundary = (
    w: number,
    h: number,
    d: number,
    cx: number,
    cz: number,
    minY: number,
    maxY: number
  ): void => {
    if (h < 2.4) return;
    const eps = 0.65;
    const isHorizontal = w >= d;
    const span = isHorizontal ? w : d;
    if (span < 1.8) return;

    let outwardSign = 0;
    if (isHorizontal) {
      if (Math.abs(cz - bf.minZ) < eps && cx >= bf.minX - 0.5 && cx <= bf.maxX + 0.5) {
        outwardSign = -1; // North exterior face (-Z)
      } else if (Math.abs(cz - bf.maxZ) < eps && cx >= bf.minX - 0.5 && cx <= bf.maxX + 0.5) {
        outwardSign = 1; // South exterior face (+Z)
      }
    } else {
      if (Math.abs(cx - bf.minX) < eps && cz >= bf.minZ - 0.5 && cz <= bf.maxZ + 0.5) {
        outwardSign = -1; // West exterior face (-X)
      } else if (Math.abs(cx - bf.maxX) < eps && cz >= bf.minZ - 0.5 && cz <= bf.maxZ + 0.5) {
        outwardSign = 1; // East exterior face (+X)
      }
    }
    if (outwardSign === 0) return;

    const stripLen = Math.max(0.6, span - 0.35);
    const stripY = maxY - 0.28;
    const winY = minY + h * 0.6;
    const winCount = Math.min(4, Math.max(1, Math.floor((span - 0.5) / 2.6)));
    const winSlot = (span - 0.5) / winCount;
    const winSpan = Math.min(1.35, winSlot * 0.58);

    if (isHorizontal) {
      const faceZ = cz + outwardSign * (d / 2 + 0.025);
      // Sleek architectural LED light-strip under exterior eaves
      addScaledBox(root, stripLen, 0.075, 0.05, cx, stripY, faceZ, extLightStripMat, {
        edges: null,
        cast: false,
        receive: false,
      });
      // Recessed glowing exterior window bays
      for (let i = 0; i < winCount; i++) {
        const wx = cx - (span - 0.5) / 2 + winSlot * (i + 0.5);
        addScaledBox(root, winSpan + 0.14, 0.88, 0.06, wx, winY, faceZ, windowFrameMat, {
          edges: null,
          cast: false,
          receive: false,
        });
        addScaledBox(
          root,
          winSpan,
          0.72,
          0.04,
          wx,
          winY,
          faceZ + outwardSign * 0.02,
          windowGlassMat,
          { edges: null, cast: false, receive: false }
        );
      }
    } else {
      const faceX = cx + outwardSign * (w / 2 + 0.025);
      addScaledBox(root, 0.05, 0.075, stripLen, faceX, stripY, cz, extLightStripMat, {
        edges: null,
        cast: false,
        receive: false,
      });
      for (let i = 0; i < winCount; i++) {
        const wz = cz - (span - 0.5) / 2 + winSlot * (i + 0.5);
        addScaledBox(root, 0.06, 0.88, winSpan + 0.14, faceX, winY, wz, windowFrameMat, {
          edges: null,
          cast: false,
          receive: false,
        });
        addScaledBox(
          root,
          0.04,
          0.72,
          winSpan,
          faceX + outwardSign * 0.02,
          winY,
          wz,
          windowGlassMat,
          { edges: null, cast: false, receive: false }
        );
      }
    }
  };

  // 3. Generate walls, cover, pillars, and getaway van directly from sim colliders
  for (const c of map.colliders) {
    const w = c.maxX - c.minX;
    const h = c.maxY - c.minY;
    const d = c.maxZ - c.minZ;
    const cx = (c.minX + c.maxX) / 2;
    const cy = (c.minY + c.maxY) / 2;
    const cz = (c.minZ + c.maxZ) / 2;

    if (c.kind === 'van') {
      const vanGroup = new THREE.Group();
      vanGroup.position.set(cx, cy, cz);
      const vanBody = addScaledBox(vanGroup, w, h, d, 0, 0, 0, vanBodyMat);
      staticVanMesh = vanBody;
      // Windshield visor
      addScaledBox(vanGroup, w * 0.86, 0.55, 0.12, 0, 0.35, -d / 2 - 0.02, windshieldMat, {
        edges: null,
      });
      // Headlights + rear extraction beacon (light up bright green when OnGetawayTriggered fires)
      addScaledBox(vanGroup, 0.45, 0.25, 0.12, -w * 0.32, -0.35, -d / 2 - 0.03, vanLightMat, {
        edges: null,
        cast: false,
      });
      addScaledBox(vanGroup, 0.45, 0.25, 0.12, w * 0.32, -0.35, -d / 2 - 0.03, vanLightMat, {
        edges: null,
        cast: false,
      });
      addScaledBox(vanGroup, 0.9, 0.22, 0.5, 0, h / 2 + 0.12, 0, vanBeaconMat, {
        edges: null,
      });
      // Store group on staticVanMesh.userData so update hides the whole static van cleanly
      staticVanMesh.userData.vanGroup = vanGroup;
      root.add(vanGroup);
      continue;
    }

    if (c.kind === 'soft_wall') {
      const swMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: softWallBaseColor,
          map: concreteTex,
          roughness: 0.88,
          metalness: 0.04,
        })
      );
      const swGroup = new THREE.Group();
      swGroup.position.set(cx, cy, cz);
      const swMesh = addScaledBox(swGroup, w, h, d, 0, 0, 0, swMat, { edges: edgeMatSoftWall });
      // Tactile breach-panel warning trim bars top & bottom
      addScaledBox(swGroup, w + 0.04, 0.1, d + 0.04, 0, h / 2 - 0.05, 0, softWallTrimMat, {
        edges: null,
        cast: false,
      });
      addScaledBox(swGroup, w + 0.04, 0.1, d + 0.04, 0, -h / 2 + 0.05, 0, softWallTrimMat, {
        edges: null,
        cast: false,
      });
      swMesh.userData.softGroup = swGroup;
      root.add(swGroup);
      softWallMeshes.set(c.id, swMesh);
      continue;
    }

    const mat =
      c.kind === 'wall'
        ? wallMat
        : c.kind === 'cover'
          ? coverMat
          : c.kind === 'pillar'
            ? pillarMat
            : perimMat;
    addScaledBox(root, w, h, d, cx, cy, cz, mat);

    // Beveled / stepped architectural top coping cap + baseboard trim line
    const capOverhang = c.kind === 'cover' ? 0.06 : 0.08;
    const capH = c.kind === 'cover' ? 0.075 : 0.095;
    addScaledBox(root, w + capOverhang, capH, d + capOverhang, cx, c.maxY + capH * 0.5, cz, capMat, {
      edges: null,
    });
    if (w > 0.25 && d > 0.25) {
      // Upper chamfered bevel crown step
      addScaledBox(
        root,
        Math.max(0.12, w - 0.06),
        0.045,
        Math.max(0.12, d - 0.06),
        cx,
        c.maxY + capH + 0.022,
        cz,
        capMat,
        { edges: null, cast: false }
      );
    }

    // Crisp baseboard / plinth trim grounding walls & pillars to the grid floor
    if (c.minY <= 0.05) {
      addScaledBox(root, w + 0.04, 0.13, d + 0.04, cx, 0.065, cz, trimMat, {
        edges: null,
        cast: false,
      });
    }

    // Subtle mid-height reveal trim band on pillars & full walls
    if (c.kind === 'pillar' && h >= 2.4) {
      addScaledBox(root, w + 0.06, 0.1, d + 0.06, cx, c.maxY - 0.36, cz, trimMat, {
        edges: null,
        cast: false,
      });
    } else if (c.kind === 'wall') {
      addExteriorAccentsIfBoundary(w, h, d, cx, cz, c.minY, c.maxY);
    }
  }

  // 4. Bright Green Striped Extraction / Getaway Bay (#16a34a) + Emissive Pulsing Perimeter & Ring
  const ez = map.extractionZone;
  const ezW = ez.maxX - ez.minX;
  const ezD = ez.maxZ - ez.minZ;
  const ezMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(ezW, ezD)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: extractionTex,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    )
  );
  ezMesh.rotation.x = -Math.PI / 2;
  ezMesh.position.set((ez.minX + ez.maxX) / 2, 0.02, (ez.minZ + ez.maxZ) / 2);
  root.add(ezMesh);
  const ezPulseRing = buildExtractionPerimeter(ez.minX, ez.maxX, ez.minZ, ez.maxZ);

  // 5. Orange Hinged Doors (#f97316) + Hover Stack-Up Anchor Markers
  const doorVisuals = new Map<string, DoorVisual>();
  const doorHitMeshes: THREE.Object3D[] = [];
  const doorBaseMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.56, metalness: 0.15 })
  );
  const doorEdgeMat = trackMat(new THREE.LineBasicMaterial({ color: 0x7c2d12 }));
  const doorHandleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.7 })
  );
  const invisibleHitMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));
  const stackRingGeo = trackGeo(new THREE.RingGeometry(0.24, 0.36, 16));
  const stackRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf97316,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
    })
  );
  const stackDotGeo = trackGeo(new THREE.CircleGeometry(0.11, 12));
  const stackDotMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xfef08a, side: THREE.DoubleSide })
  );

  for (const d of map.doors) {
    const pivot = new THREE.Group();
    pivot.position.set(d.hingePos.x, 0, d.hingePos.z);

    const pw = d.axis === 'horizontal' ? d.width : d.thickness;
    const pd = d.axis === 'horizontal' ? d.thickness : d.width;
    const panelGeo = trackGeo(new THREE.BoxGeometry(pw, d.height, pd));
    const panelMat = trackMat(doorBaseMat.clone());
    const panel = new THREE.Mesh(panelGeo, panelMat);
    panel.castShadow = true;
    panel.receiveShadow = true;
    panel.position.set(
      d.axis === 'horizontal' ? d.width / 2 : 0,
      d.height / 2,
      d.axis === 'horizontal' ? 0 : d.width / 2
    );
    const pEdges = new THREE.LineSegments(trackGeo(new THREE.EdgesGeometry(panelGeo)), doorEdgeMat);
    panel.add(pEdges);

    // Tactical door push-bar / handle accent
    const barW = d.axis === 'horizontal' ? d.width * 0.58 : d.thickness + 0.06;
    const barD = d.axis === 'horizontal' ? d.thickness + 0.06 : d.width * 0.58;
    addScaledBox(panel, barW, 0.08, barD, 0, -0.08, 0, doorHandleMat, {
      edges: null,
      cast: false,
    });

    pivot.add(panel);
    root.add(pivot);

    // Invisible click/hover hit box centered on doorway for crisp Top-Down interaction
    const hitGeo = trackGeo(
      new THREE.BoxGeometry(
        d.axis === 'horizontal' ? d.width + 0.5 : 1.1,
        d.height + 0.4,
        d.axis === 'horizontal' ? 1.1 : d.width + 0.5
      )
    );
    const hitBox = new THREE.Mesh(hitGeo, invisibleHitMat);
    hitBox.position.set(d.centerPos.x, d.height / 2, d.centerPos.z);
    hitBox.userData.doorId = d.id;
    root.add(hitBox);
    doorHitMeshes.push(hitBox);

    // Stack-up anchor markers (left & right on both sides, visible on hover / aim)
    const stackMarkers = new THREE.Group();
    stackMarkers.visible = false;
    const anchors = [...d.stackAnchors.sideA, ...d.stackAnchors.sideB];
    for (const a of anchors) {
      const ring = new THREE.Mesh(stackRingGeo, stackRingMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(a.x, 0.05, a.z);
      stackMarkers.add(ring);

      const dot = new THREE.Mesh(stackDotGeo, stackDotMat);
      dot.rotation.x = -Math.PI / 2;
      dot.position.set(a.x, 0.055, a.z);
      stackMarkers.add(dot);
    }
    root.add(stackMarkers);

    doorVisuals.set(d.id, { id: d.id, pivot, panel, hitBox, stackMarkers });
  }

  // 6. Bright Green Vault Bag Objective (#22c55e) + Dual Emissive Pulsing Floor Rings
  const vaultBagGroup = new THREE.Group();
  const bagMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x16a34a,
      emissiveIntensity: 0.72,
      roughness: 0.42,
      metalness: 0.18,
    })
  );
  const bagStripMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdcfce7,
      emissive: 0x4ade80,
      emissiveIntensity: 1.9,
      roughness: 0.2,
    })
  );
  const bagGeo = trackGeo(new THREE.BoxGeometry(0.54, 0.42, 0.36));
  const bagMesh = new THREE.Mesh(bagGeo, bagMat);
  bagMesh.castShadow = true;
  bagMesh.receiveShadow = true;
  bagMesh.add(
    new THREE.LineSegments(
      trackGeo(new THREE.EdgesGeometry(bagGeo)),
      trackMat(new THREE.LineBasicMaterial({ color: 0xdcfce7 }))
    )
  );
  // Tactical handle & glowing objective status bar
  addScaledBox(vaultBagGroup, 0.24, 0.08, 0.08, 0, 0.25, 0, capMat, { edges: null });
  addScaledBox(vaultBagGroup, 0.56, 0.06, 0.38, 0, 0.04, 0, bagStripMat, {
    edges: null,
    cast: false,
  });
  vaultBagGroup.add(bagMesh);
  root.add(vaultBagGroup);

  const vaultBagRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const vaultBagRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.54, 0.78, 32)),
    vaultBagRingMat
  );
  vaultBagRing.rotation.x = -Math.PI / 2;
  vaultBagRing.position.set(map.objectiveSpawn.x, 0.04, map.objectiveSpawn.z);
  root.add(vaultBagRing);

  const vaultBagOuterRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const vaultBagOuterRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.84, 0.96, 32)),
    vaultBagOuterRingMat
  );
  vaultBagOuterRing.rotation.x = -Math.PI / 2;
  vaultBagOuterRing.position.set(map.objectiveSpawn.x, 0.038, map.objectiveSpawn.z);
  root.add(vaultBagOuterRing);

  // 7. Dynamic M2 Hot Pursuit Vehicles (Getaway Van + Order Interceptor Cruisers + Normie Traffic)
  const vehicleGroup = new THREE.Group();
  root.add(vehicleGroup);

  const vehWheelGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.58, 0.76));
  const vehWheelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85, metalness: 0.1 })
  );
  const vehCabMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.25 })
  );
  const vehHeadlightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      emissive: 0xfef08a,
      emissiveIntensity: 2.1,
      roughness: 0.1,
    })
  );
  const vehTaillightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.8,
      roughness: 0.15,
    })
  );
  const vehBeaconGreenMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x22c55e,
      emissiveIntensity: 2.0,
      roughness: 0.2,
    })
  );
  const nosFlameGeo = trackGeo(new THREE.ConeGeometry(0.24, 1.5, 8));
  nosFlameGeo.rotateX(Math.PI / 2);
  const nosFlameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );

  const vehicleMeshes = new Map<
    string,
    {
      root: THREE.Group;
      chassis: THREE.Group;
      frontWheels: THREE.Mesh[];
      nosFlames: THREE.Mesh[];
      bodyMat: THREE.MeshStandardMaterial;
      baseColor: number;
      sirenLeft?: THREE.MeshStandardMaterial;
      sirenRight?: THREE.MeshStandardMaterial;
      ownedVehicleMats: THREE.Material[];
    }
  >();

  const ensureVehicleMesh = (v: MatchSnapshot['chase']['vehicles'][number]) => {
    let entry = vehicleMeshes.get(v.id);
    if (entry) return entry;

    const g = new THREE.Group();
    const chassis = new THREE.Group();
    g.add(chassis);

    const ownedVehicleMats: THREE.Material[] = [];
    const isVan = v.kind === 'getaway_van';
    const isCiv = v.kind === 'civilian_traffic';
    const baseColor = isCiv
      ? 0xeab308
      : isVan
        ? v.faction === 'order'
          ? 0x1d4ed8
          : 0xb91c1c
        : 0x2563eb;
    const bodyMat = new THREE.MeshStandardMaterial({
      color: baseColor,
      roughness: 0.36,
      metalness: 0.34,
    });
    ownedVehicleMats.push(bodyMat);

    const bodyH = isVan ? 1.72 : 1.08;
    addScaledBox(chassis, v.width, bodyH, v.length, 0, bodyH / 2 + 0.25, 0, bodyMat);

    // Glossy windshield facing -Z
    addScaledBox(chassis, v.width * 0.84, 0.45, 0.14, 0, bodyH - 0.15, -v.length / 2 - 0.02, windshieldMat, {
      edges: null,
    });

    // Bloom-bright front headlights & red taillights
    for (const sx of [-v.width * 0.34, v.width * 0.34]) {
      addScaledBox(chassis, 0.36, 0.2, 0.1, sx, 0.72, -v.length / 2 - 0.03, vehHeadlightMat, {
        edges: null,
        cast: false,
      });
      addScaledBox(chassis, 0.38, 0.18, 0.1, sx, 0.72, v.length / 2 + 0.03, vehTaillightMat, {
        edges: null,
        cast: false,
      });
    }

    // 4 shadow-casting wheels (front 2 visibly steer with steerAngle)
    const frontWheels: THREE.Mesh[] = [];
    for (const sx of [-v.width * 0.5, v.width * 0.5]) {
      for (const sz of [-v.length * 0.32, v.length * 0.32]) {
        const wh = new THREE.Mesh(vehWheelGeo, vehWheelMat);
        wh.position.set(sx, 0.29, sz);
        wh.castShadow = true;
        wh.receiveShadow = true;
        g.add(wh);
        if (sz < 0) frontWheels.push(wh);
      }
    }

    let sirenLeft: THREE.MeshStandardMaterial | undefined;
    let sirenRight: THREE.MeshStandardMaterial | undefined;
    const nosFlames: THREE.Mesh[] = [];

    if (isVan) {
      addScaledBox(chassis, 0.85, 0.22, 0.45, 0, bodyH + 0.36, 0.2, vehBeaconGreenMat, {
        edges: null,
      });

      // Twin cyan/blue Nitrous exhaust flame cones (glow strongly with UnrealBloomPass!)
      for (const sx of [-0.55, 0.55]) {
        const fl = new THREE.Mesh(nosFlameGeo, nosFlameMat);
        fl.position.set(sx, 0.42, v.length / 2 + 0.7);
        fl.visible = false;
        chassis.add(fl);
        nosFlames.push(fl);
      }
    } else if (isCiv) {
      addScaledBox(chassis, v.width * 0.82, 0.52, v.length * 0.5, 0, bodyH + 0.48, 0.08, vehCabMat);
    } else {
      addScaledBox(chassis, v.width * 0.82, 0.55, v.length * 0.48, 0, bodyH + 0.5, 0.1, vehCabMat);

      sirenLeft = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xef4444,
        emissiveIntensity: 2.2,
        roughness: 0.15,
      });
      sirenRight = new THREE.MeshStandardMaterial({
        color: 0x3b82f6,
        emissive: 0x38bdf8,
        emissiveIntensity: 2.2,
        roughness: 0.15,
      });
      ownedVehicleMats.push(sirenLeft, sirenRight);
      addScaledBox(chassis, 0.55, 0.18, 0.26, -0.34, bodyH + 0.86, 0.05, sirenLeft, {
        edges: null,
        cast: false,
      });
      addScaledBox(chassis, 0.55, 0.18, 0.26, 0.34, bodyH + 0.86, 0.05, sirenRight, {
        edges: null,
        cast: false,
      });
    }

    vehicleGroup.add(g);
    entry = {
      root: g,
      chassis,
      frontWheels,
      nosFlames,
      bodyMat,
      baseColor,
      sirenLeft,
      sirenRight,
      ownedVehicleMats,
    };
    vehicleMeshes.set(v.id, entry);
    return entry;
  };

  const update = (snapshot: MatchSnapshot, hoveredDoorId: string | null, time: number): void => {
    // Active Spectator Blackout: coordinate with lighting.ts rig (or fallback lights)
    const blackout = snapshot.blackoutTimer > 0;
    const graphicsRig = scene.userData?.graphicsRig as GraphicsSceneRig | undefined;

    // Track active focus point for skybox centering & tight shadow frustum tracking
    const chaseVan = snapshot.chase.active
      ? snapshot.chase.vehicles.find((v) => v.kind === 'getaway_van')
      : undefined;
    const focusX = chaseVan ? chaseVan.position.x : 0;
    const focusZ = chaseVan ? chaseVan.position.z : 0;

    skybox.mesh.position.set(focusX, 0, focusZ);
    skybox.mat.uniforms['uBlackout'].value = blackout ? 1.0 : 0.0;

    if (graphicsRig) {
      graphicsRig.setBlackout(blackout);
      graphicsRig.setFocusTarget(focusX, focusZ);
    } else if (fallbackAmbient && fallbackSun) {
      fallbackAmbient.intensity = blackout ? 0.16 : 0.72;
      fallbackSun.intensity = blackout ? 0.18 : 0.9;
    }

    // Pulse extraction zone emissive borders & expanding floor halo rings
    const urgency = snapshot.objective.alarmTriggered || snapshot.getawayEvent?.triggered ? 6.5 : 3.2;
    extractionGlowMat.emissiveIntensity = 1.25 + Math.sin(time * urgency) * 0.55;
    const ezCycle = (time * (urgency * 0.16)) % 1;
    const ezScale = 0.78 + ezCycle * 0.42;
    extractionPulseMat.opacity = (1 - ezCycle) * 0.68;
    ezPulseRing.scale.set(ezScale, ezScale, 1);
    hwyPulseRing.scale.set(ezScale, ezScale, 1);

    // Soft Breachable Walls: hide once blown open, highlight orange when aimed in FPS
    const breachedSet = new Set(snapshot.breachedWallIds);
    for (const [id, mesh] of softWallMeshes.entries()) {
      const intact = !breachedSet.has(id);
      const swGroup = mesh.userData.softGroup as THREE.Group | undefined;
      if (swGroup) swGroup.visible = intact;
      else mesh.visible = intact;
      if (intact) {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        const aimed = snapshot.aimedSoftWallId === id;
        mat.emissive.setHex(aimed ? 0xea580c : 0x000000);
        mat.emissiveIntensity = aimed ? 0.55 : 0;
      }
    }

    // Hide static alley van once dynamic getaway chase van spawns in its place
    if (staticVanMesh) {
      const vanGroup = staticVanMesh.userData.vanGroup as THREE.Group | undefined;
      if (vanGroup) vanGroup.visible = !snapshot.chase.active;
      else staticVanMesh.visible = !snapshot.chase.active;
    }

    // Sweeping Pursuit Chopper + Volumetric Spotlight during M2 Highway Run
    const chopperState = snapshot.chase.chopper;
    const chopperVisible = snapshot.chase.active && Boolean(chopperState?.active);
    chopperSpotRing.visible = snapshot.chase.active;
    chopperBeam.visible = snapshot.chase.active;
    chopperVisual.visible = chopperVisible;
    if (snapshot.chase.active) {
      const sx = chopperState?.active ? chopperState.spotlightTarget.x : snapshot.chase.spotlightPos.x;
      const sz = chopperState?.active ? chopperState.spotlightTarget.z : snapshot.chase.spotlightPos.z;
      chopperSpotRing.position.set(sx, 0.06, sz);
      chopperBeam.position.set(sx, 7.5, sz);
      chopperLight.position.set(sx, 14, sz);
      const isIntercept = snapshot.chase.sequenceBeat === 'CHOPPER_INTERCEPT' || chopperVisible;
      chopperLight.intensity = isIntercept ? 7.5 : 4.2;
      chopperBeamMat.opacity = isIntercept ? 0.12 : 0.07;

      if (chopperVisible && chopperState) {
        chopperVisual.position.set(chopperState.pos.x, chopperState.pos.y, chopperState.pos.z);
        chopperVisual.rotation.y = chopperState.yaw;
        mainRotorGroup.rotation.y = time * 26;
        const sirenRed = Math.sin(time * 18) > 0;
        chopperSirenMat.color.setHex(sirenRed ? 0xef4444 : 0x38bdf8);
        chopperSirenMat.emissive.setHex(sirenRed ? 0xef4444 : 0x38bdf8);
      }
    } else {
      chopperLight.intensity = 0;
    }

    // Sync 3D Highway Launch Ramps (`snapshot.chase.ramps`)
    const activeRamps = snapshot.chase.ramps ?? [];
    for (const r of activeRamps) {
      let rg = rampMeshes.get(r.id);
      if (!rg) {
        rg = new THREE.Group();
        const slopeAngle = Math.atan2(r.height, r.length);
        const slopeLen = Math.hypot(r.length, r.height);
        const deck = addScaledBox(rg, r.width, 0.22, slopeLen, 0, r.height * 0.5, 0, rampDeckMat);
        deck.rotation.x = slopeAngle;
        // Glowing orange launch rails & chevron bars on the ramp incline
        for (const sx of [-r.width * 0.45, r.width * 0.45]) {
          const rail = addScaledBox(rg, 0.24, 0.26, slopeLen, sx, r.height * 0.5 + 0.08, 0, rampChevronMat, {
            edges: null,
            cast: false,
          });
          rail.rotation.x = slopeAngle;
        }
        const tip = addScaledBox(
          rg,
          r.width,
          0.16,
          0.32,
          0,
          r.height + 0.04,
          -r.length * 0.48,
          rampChevronMat,
          { edges: null, cast: false }
        );
        tip.rotation.x = slopeAngle;
        rg.position.set(r.x, 0, r.z);
        rampGroup.add(rg);
        rampMeshes.set(r.id, rg);
      }
      rg.visible = snapshot.chase.active;
    }

    // Sync Heat 3+ Police Roadblocks & Spike Lanes (`snapshot.chase.roadblocks`)
    const activeRoadblocks = snapshot.chase.roadblocks ?? [];
    for (const rb of activeRoadblocks) {
      let rbv = roadblockVisuals.get(rb.id);
      if (!rbv) {
        const grp = new THREE.Group();
        const sirenL = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xef4444,
            emissive: 0xef4444,
            emissiveIntensity: 2.2,
            roughness: 0.15,
          })
        );
        const sirenR = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x38bdf8,
            emissiveIntensity: 2.2,
            roughness: 0.15,
          })
        );
        for (const cr of [rb.leftCruiser, rb.rightCruiser]) {
          const cg = new THREE.Group();
          cg.position.set(cr.x, 0, cr.z);
          cg.rotation.y = cr.yaw;
          addScaledBox(cg, 2.1, 1.05, 4.5, 0, 0.78, 0, rbCruiserMat);
          addScaledBox(cg, 1.75, 0.52, 2.1, 0, 1.54, 0.1, vehCabMat);
          addScaledBox(cg, 0.55, 0.18, 0.26, -0.34, 1.88, 0.05, sirenL, {
            edges: null,
            cast: false,
          });
          addScaledBox(cg, 0.55, 0.18, 0.26, 0.34, 1.88, 0.05, sirenR, {
            edges: null,
            cast: false,
          });
          grp.add(cg);
        }
        const sl = rb.spikeLane;
        const spikeMesh = addScaledBox(
          grp,
          sl.maxX - sl.minX,
          0.14,
          sl.maxZ - sl.minZ,
          (sl.minX + sl.maxX) / 2,
          0.07,
          (sl.minZ + sl.maxZ) / 2,
          rbSpikeMat,
          { edges: null }
        );
        roadblockGroup.add(grp);
        rbv = { group: grp, spikeMesh, sirenL, sirenR };
        roadblockVisuals.set(rb.id, rbv);
      }
      rbv.group.visible = snapshot.chase.active && rb.active;
      rbv.spikeMesh.visible = snapshot.chase.active && rb.active && !rb.spikeLane.triggered;
      if (rbv.group.visible) {
        const phase = Math.sin(time * 18) > 0;
        rbv.sirenL.emissiveIntensity = phase ? 2.5 : 0.1;
        rbv.sirenR.emissiveIntensity = phase ? 0.1 : 2.5;
      }
    }

    // Sync Enforcer Security Cameras & Laser Tripwires
    for (const cam of snapshot.securityCameras) {
      let cm = camMeshes.get(cam.id);
      if (!cm) {
        const g = new THREE.Group();
        addScaledBox(g, 0.32, 0.22, 0.44, 0, 0, 0, camHousingMat, { edges: null });
        addScaledBox(g, 0.14, 0.14, 0.08, 0, 0, -0.24, camLensMat, { edges: null, cast: false });
        const coneMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xf59e0b,
            transparent: true,
            opacity: 0.16,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        const cone = new THREE.Mesh(camConeGeo, coneMat);
        cone.position.y = -cam.position.y + 0.04;
        g.add(cone);
        g.position.set(cam.position.x, cam.position.y, cam.position.z);
        defenseGroup.add(g);
        cm = { root: g, coneMat };
        camMeshes.set(cam.id, cm);
      }
      cm.root.visible = cam.alive && !snapshot.chase.active;
      cm.root.rotation.y = cam.yaw;
      cm.coneMat.color.setHex(cam.alertProgress > 10 ? 0xef4444 : 0xf59e0b);
      cm.coneMat.opacity = cam.alertProgress > 10 ? 0.34 : 0.14;
    }

    for (const laser of snapshot.laserTripwires) {
      let lm = laserMeshes.get(laser.id);
      if (!lm) {
        const dx = laser.end.x - laser.start.x;
        const dz = laser.end.z - laser.start.z;
        const len = Math.hypot(dx, dz);
        lm = addScaledBox(
          defenseGroup,
          0.045,
          0.045,
          len,
          (laser.start.x + laser.end.x) / 2,
          laser.y,
          (laser.start.z + laser.end.z) / 2,
          laserMat,
          { edges: null, cast: false, receive: false }
        );
        lm.rotation.y = Math.atan2(dx, dz);
        laserMeshes.set(laser.id, lm);
      }
      lm.visible = laser.active && !snapshot.chase.active;
    }

    // Sync Spike Strip road hazards on the highway
    for (const sp of snapshot.chase.spikeStrips) {
      let sm = spikeMeshes.get(sp.id);
      if (!sm) {
        const spMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xef4444,
            emissive: 0xef4444,
            emissiveIntensity: 1.4,
            roughness: 0.3,
          })
        );
        sm = addScaledBox(
          spikeGroup,
          sp.maxX - sp.minX,
          0.14,
          sp.maxZ - sp.minZ,
          (sp.minX + sp.maxX) / 2,
          0.07,
          (sp.minZ + sp.maxZ) / 2,
          spMat,
          { edges: null }
        );
        spikeMeshes.set(sp.id, sm);
      }
      sm.visible = snapshot.chase.active && !sp.triggered;
      if (sm.visible) {
        const mat = sm.material as THREE.MeshStandardMaterial;
        const flashHex = Math.sin(time * 12) > 0 ? 0xef4444 : 0xf97316;
        mat.color.setHex(flashHex);
        mat.emissive.setHex(flashHex);
      }
    }

    // Sync dynamic pursuit vehicles
    const activeVehIds = new Set<string>();
    for (const v of snapshot.chase.vehicles) {
      activeVehIds.add(v.id);
      const vm = ensureVehicleMesh(v);
      vm.root.visible = snapshot.chase.active;
      vm.root.position.set(v.position.x, v.position.y, v.position.z);
      vm.root.rotation.y = v.yaw;
      vm.chassis.rotation.z = v.bodyRoll;
      vm.chassis.rotation.x = v.bodyPitch;
      for (const fw of vm.frontWheels) {
        fw.rotation.y = v.steerAngle;
      }
      for (const fl of vm.nosFlames) {
        fl.visible = v.boosting && v.alive;
        if (fl.visible) {
          fl.scale.set(1, 1, 0.85 + Math.sin(time * 42) * 0.35);
        }
      }
      if (!v.alive) {
        vm.bodyMat.color.setHex(0x1f2937);
        vm.bodyMat.emissive.setHex(0x000000);
        vm.bodyMat.emissiveIntensity = 0;
      } else if (v.hitFlashTimer > 0) {
        vm.bodyMat.color.setHex(0xffffff);
        vm.bodyMat.emissive.setHex(0xfef08a);
        vm.bodyMat.emissiveIntensity = 1.2;
      } else {
        vm.bodyMat.color.setHex(vm.baseColor);
        vm.bodyMat.emissive.setHex(0x000000);
        vm.bodyMat.emissiveIntensity = 0;
      }
      if (vm.sirenLeft && vm.sirenRight) {
        const phase = Math.sin(time * 18) > 0;
        const activeSiren = v.sirenOn && v.alive;
        vm.sirenLeft.color.setHex(activeSiren && phase ? 0xef4444 : 0x1e293b);
        vm.sirenLeft.emissive.setHex(activeSiren && phase ? 0xef4444 : 0x000000);
        vm.sirenLeft.emissiveIntensity = activeSiren && phase ? 2.4 : 0;
        vm.sirenRight.color.setHex(activeSiren && !phase ? 0x38bdf8 : 0x1e293b);
        vm.sirenRight.emissive.setHex(activeSiren && !phase ? 0x38bdf8 : 0x000000);
        vm.sirenRight.emissiveIntensity = activeSiren && !phase ? 2.4 : 0;
      }
    }
    for (const [id, vm] of vehicleMeshes.entries()) {
      if (!activeVehIds.has(id)) {
        vehicleGroup.remove(vm.root);
        for (const mt of vm.ownedVehicleMats) mt.dispose();
        vehicleMeshes.delete(id);
      }
    }

    // Update doors swing & hover highlight
    for (const d of snapshot.doors) {
      const vis = doorVisuals.get(d.id);
      if (!vis) continue;
      vis.pivot.rotation.y = computeDoorPivotAngle(d);

      const highlighted = hoveredDoorId === d.id || snapshot.aimedDoorId === d.id;
      vis.stackMarkers.visible = highlighted;
      const mat = vis.panel.material as THREE.MeshStandardMaterial;
      mat.emissive.setHex(highlighted ? 0xea580c : d.breached ? 0x431407 : 0x000000);
      mat.emissiveIntensity = highlighted ? 0.65 : d.breached ? 0.2 : 0;
    }

    // Update Vault Bag visibility and dual pulsing floor rings.
    // Hide the ground vaultBagGroup when a unit is carrying it because unitRenderer renders
    // the articulated carrier backpack (`vis.vaultBagMesh`), preventing duplicate overlapping bags.
    const showGroundBag =
      (snapshot.objective.type === 'vault_bag' ||
        snapshot.objective.type === 'vehicle_escape' ||
        snapshot.objective.type === 'hostage_rescue') &&
      !snapshot.objective.extracted &&
      !snapshot.objective.carrierId;
    vaultBagGroup.visible = showGroundBag;

    if (showGroundBag) {
      const objPos = snapshot.objective.position;
      const bob = Math.sin(time * 3.2) * 0.06;
      vaultBagGroup.position.set(objPos.x, 0.34 + bob, objPos.z);
      vaultBagGroup.rotation.y = time * 1.1;
      vaultBagGroup.scale.setScalar(1.0);
      vaultBagRing.visible = true;
      vaultBagRing.position.set(objPos.x, 0.04, objPos.z);
      const pulse = 1 + Math.sin(time * 4.5) * 0.16;
      vaultBagRing.scale.set(pulse, pulse, 1);

      vaultBagOuterRing.visible = true;
      vaultBagOuterRing.position.set(objPos.x, 0.038, objPos.z);
      const wave = (time * 0.85) % 1;
      const outerScale = 0.85 + wave * 1.15;
      vaultBagOuterRing.scale.set(outerScale, outerScale, 1);
      vaultBagOuterRingMat.opacity = (1 - wave) * 0.65;
    } else {
      vaultBagRing.visible = false;
      vaultBagOuterRing.visible = false;
    }

    // Alarm red beacon pulse
    if (snapshot.objective.alarmTriggered && !snapshot.objective.extracted) {
      alarmLight.intensity = 4.2 + Math.sin(time * 9.0) * 3.5;
    } else {
      alarmLight.intensity = 0;
    }

    // Getaway van lights up when OnGetawayTriggered fires!
    if (snapshot.getawayEvent?.triggered) {
      const flash = Math.sin(time * 14) > 0;
      vanLightMat.color.setHex(0x22c55e);
      vanBeaconMat.color.setHex(flash ? 0x22c55e : 0xfacc15);
    } else {
      vanLightMat.color.setHex(0x475569);
      vanBeaconMat.color.setHex(0x334155);
    }
  };

  const dispose = (): void => {
    scene.remove(root);
    for (const vm of vehicleMeshes.values()) {
      for (const mt of vm.ownedVehicleMats) mt.dispose();
    }
    vehicleMeshes.clear();
    for (const g of ownedGeometries) g.dispose();
    for (const m of ownedMaterials) m.dispose();
    for (const t of ownedTextures) t.dispose();
    ownedGeometries.clear();
    ownedMaterials.clear();
    ownedTextures.clear();
  };

  return {
    root,
    groundPlane,
    doorVisuals,
    doorHitMeshes,
    vaultBagGroup,
    vaultBagRing,
    vanLightMat,
    vanBeaconMat,
    alarmLight,
    update,
    dispose,
  };
}

function computeDoorPivotAngle(d: DoorState): number {
  const rad = d.openFraction * (Math.PI / 2);
  // Horizontal leaf points +X locally; rotating -Y swings toward +Z, +Y swings toward -Z.
  // Vertical leaf points +Z locally; rotating +Y swings toward +X, -Y swings toward -X.
  if (d.axis === 'horizontal') {
    return d.swingDir === -1 ? rad : -rad;
  }
  return d.swingDir === 1 ? rad : -rad;
}
