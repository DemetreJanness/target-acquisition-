import * as THREE from 'three';
import type { DoorState, MapData, MatchSnapshot } from '../sim/types';
import { getHighwayCenterX, getHighwayTangentYaw, HIGHWAY_HALF_WIDTH } from '../sim/vehicles';
import {
  resolveAtmospherePreset,
  type AtmospherePreset,
  type GraphicsSceneRig,
} from './lighting';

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

/** Soft dark gradient apron texture for wall-to-floor & cover-to-floor contact AO shadows */
function createContactAOTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.16, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, 'rgba(2, 6, 23, 0.62)');
  grad.addColorStop(0.6, 'rgba(2, 6, 23, 0.34)');
  grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Subtle muted hazard stripe band for exterior perimeter jersey barriers */
function createHazardStripeTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1f2937';
  ctx.fillRect(0, 0, size, 64);

  ctx.fillStyle = '#d97706';
  for (let i = -64; i < size + 64; i += 44) {
    ctx.beginPath();
    ctx.moveTo(i, 64);
    ctx.lineTo(i + 20, 64);
    ctx.lineTo(i + 44, 0);
    ctx.lineTo(i + 24, 0);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Illuminated green highway gantry signboard texture */
function createHighwaySignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#064e3b';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#ecfdf5';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.fillStyle = '#ecfdf5';
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('METRO EXPWY  //  TUNNEL', 256, 56);
  ctx.fillStyle = '#4ade80';
  ctx.font = 'bold 26px monospace';
  ctx.fillText('▲   BRIDGE ESCAPE   ▲', 256, 96);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSkyboxDome(atmosphere: AtmospherePreset): {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
} {
  const geo = new THREE.SphereGeometry(120, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenithColor: { value: new THREE.Color(atmosphere.skyZenith) },
      uMidColor: { value: new THREE.Color(atmosphere.skyMid) },
      uHorizonColor: { value: new THREE.Color(atmosphere.skyHorizon) },
      uGlowColor: { value: new THREE.Color(atmosphere.skyGlow) },
      uGroundColor: { value: new THREE.Color(atmosphere.skyGround) },
      uSkylineColor: { value: new THREE.Color(atmosphere.skylineColor) },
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
      uniform vec3 uSkylineColor;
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

          // Atmospheric directional sun/moon horizon glow band
          float horizonBand = exp(-h * 8.5);
          float azimuthGlow = 0.5 + 0.5 * dot(normalize(vec2(d.x, d.z) + vec2(0.0001)), normalize(vec2(0.55, -0.83)));
          col += uGlowColor * horizonBand * (0.22 + 0.34 * azimuthGlow);

          // Distant far-horizon city skyline silhouette layered behind the 3D skyline ring
          float ang = atan(d.z, d.x);
          float b1 = step(0.32, fract(ang * 5.2)) * 0.032;
          float b2 = step(0.58, fract(ang * 11.7 + 0.35)) * 0.022;
          float b3 = step(0.72, fract(ang * 19.3 + 0.12)) * 0.014;
          float skyLineH = 0.012 + b1 + b2 + b3;
          float inCity = 1.0 - smoothstep(skyLineH - 0.004, skyLineH + 0.004, h);
          col = mix(col, uSkylineColor, inCity * 0.72);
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

/**
 * Custom GLSL Fresnel Soft-Falloff Volumetric Cone ShaderMaterial:
 * smooth view-angle Fresnel edge fade + vertical height dissipation + subtle dust shimmer
 * so skylight shafts, streetlamp cones, camera scan cones & chopper searchlights have zero hard edges.
 */
function createVolumetricConeMaterial(colorHex: number, opacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vNormalView = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      void main() {
        vec3 n = normalize(vNormalView);
        vec3 v = normalize(vViewPos);
        // Smooth Fresnel edge softness (eliminates sharp cone silhouette edges)
        float fresnel = pow(abs(dot(n, v)), 1.55);
        // Smooth vertical fade at both floor contact (vUv.y=0) and source apex (vUv.y=1)
        float vFade = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
        // Subtle atmospheric dust mote shimmer
        float dust = 0.88 + 0.12 * sin(vUv.y * 16.0 - uTime * 1.4 + vUv.x * 10.0);
        float alpha = fresnel * vFade * dust * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}

/**
 * Generates the grounded CQB architectural compound, map-matched atmosphere & skybox,
 * contact AO shadows, corner pilasters, recessed door frames/lintels, skylight ceiling trusses,
 * exterior streetlamps, distant city skyline silhouette ring, 4-Act Hot Pursuit highway
 * (`CITY -> HIGHWAY -> TUNNEL -> BRIDGE FINALE`), high-contrast 1m/5m floor grid,
 * Vault Bag, and Extraction Bay directly from `MapData`.
 */
export function buildGreyboxWorld(scene: THREE.Scene, map: MapData): WorldVisuals {
  const root = new THREE.Group();
  scene.add(root);

  // Resolve and push map-matched atmosphere mood to lighting.ts (supports any init order)
  const initialRig = scene.userData?.graphicsRig as GraphicsSceneRig | undefined;
  scene.userData.pendingAtmosphere = { archetype: map.archetype, seed: map.seed };
  const atmosphere: AtmospherePreset = initialRig
    ? initialRig.setAtmosphere(map.archetype, map.seed)
    : resolveAtmospherePreset(map.archetype, map.seed);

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
  const unitPlaneGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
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
  let fallbackAmbient: THREE.AmbientLight | null = null;
  let fallbackSun: THREE.DirectionalLight | null = null;
  if (!initialRig) {
    fallbackAmbient = new THREE.AmbientLight(atmosphere.hemiSkyColor, 0.72);
    fallbackAmbient.userData.isFallbackLight = true;
    root.add(fallbackAmbient);

    const fallbackHemi = new THREE.HemisphereLight(
      atmosphere.hemiSkyColor,
      atmosphere.hemiGroundColor,
      0.45
    );
    fallbackHemi.userData.isFallbackLight = true;
    root.add(fallbackHemi);

    fallbackSun = new THREE.DirectionalLight(atmosphere.keyColor, 0.95);
    fallbackSun.position.set(...atmosphere.keyOffset);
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

  const alarmLight = new THREE.PointLight(0xef4444, 0, 28, 1.5);
  alarmLight.position.set(map.objectiveSpawn.x, 3.0, map.objectiveSpawn.z);
  root.add(alarmLight);

  // Skybox gradient dome matched to active atmosphere (tracks focus during highway chase)
  const skybox = createSkyboxDome(atmosphere);
  trackGeo(skybox.mesh.geometry);
  trackMat(skybox.mat);
  root.add(skybox.mesh);

  // Shared PBR surface textures
  const concreteTex = trackTex(createConcreteTexture());
  const asphaltTex = trackTex(createAsphaltTexture());
  const floorTex = trackTex(createFloorGridTexture());
  const extractionTex = trackTex(createExtractionStripeTexture());
  const contactAOTex = trackTex(createContactAOTexture());
  const hazardStripeTex = trackTex(createHazardStripeTexture());
  const highwaySignTex = trackTex(createHighwaySignTexture());

  // Fake Contact AO Shadow Material (grounds every wall, pillar, cover desk & barrier to floor)
  const contactAOMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactAOTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    })
  );
  const addContactAO = (w: number, d: number, cx: number, cz: number, pad = 0.62): void => {
    const ao = new THREE.Mesh(unitPlaneGeo, contactAOMat);
    ao.rotation.x = -Math.PI / 2;
    ao.scale.set(w + pad, d + pad, 1);
    ao.position.set(cx, 0.011, cz);
    root.add(ao);
  };

  // Shared Architectural Materials (steel, trim, glow strips)
  const capMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.52, metalness: 0.3 })
  );
  const steelBaseboardMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x151d2b, roughness: 0.42, metalness: 0.55 })
  );
  const pilasterMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2a3444, roughness: 0.62, metalness: 0.32 })
  );
  const doorFrameMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1a2232, roughness: 0.44, metalness: 0.58 })
  );
  const doorStatusMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xf97316,
      emissiveIntensity: 1.25,
      roughness: 0.25,
    })
  );
  const trussBeamMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.45 })
  );
  const interiorLightBarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: atmosphere.interiorLightColor,
      emissive: atmosphere.interiorLightColor,
      emissiveIntensity: atmosphere.id === 'neon_night' ? 1.7 : 1.3,
      roughness: 0.18,
    })
  );
  const lampPoleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.62 })
  );
  const lampHeadMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: atmosphere.exteriorLampColor,
      emissive: atmosphere.exteriorLampColor,
      emissiveIntensity: 2.1,
      roughness: 0.15,
    })
  );
  const lampPoolGeo = trackGeo(new THREE.CircleGeometry(3.8, 18));
  const lampPoolMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: atmosphere.exteriorLampColor,
      transparent: true,
      opacity: atmosphere.id === 'high_noon' ? 0.04 : 0.12,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  // Shared 3D Volumetric Light Shafts (hidden automatically on 'low' quality!)
  const volumetricDecoGroup = new THREE.Group();
  root.add(volumetricDecoGroup);
  const volumetricConeGeo = trackGeo(new THREE.CylinderGeometry(0.32, 2.35, 1.0, 20, 1, true));
  const streetLampConeMat = trackMat(
    createVolumetricConeMaterial(
      atmosphere.exteriorLampColor,
      atmosphere.id === 'high_noon' ? 0.035 : atmosphere.id === 'neon_night' ? 0.16 : 0.12
    )
  );
  const skylightBeamMat = trackMat(
    createVolumetricConeMaterial(
      atmosphere.keyColor,
      atmosphere.id === 'neon_night' ? 0.075 : 0.13
    )
  );
  const interiorBeamMat = trackMat(
    createVolumetricConeMaterial(atmosphere.interiorLightColor, 0.085)
  );
  const hazardBandMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: hazardStripeTex,
      roughness: 0.72,
      metalness: 0.1,
    })
  );

  // Helper to place an exterior streetlamp pole + glowing fixture + soft floor light pool
  const addStreetLamp = (
    parent: THREE.Object3D,
    x: number,
    z: number,
    armDirX: number,
    armDirZ: number,
    height = 5.4
  ): void => {
    addScaledBox(parent, 0.24, 0.42, 0.24, x, 0.21, z, steelBaseboardMat, { edges: null });
    addScaledBox(parent, 0.12, height, 0.12, x, height * 0.5, z, lampPoleMat, { edges: null });
    const armLen = 1.45;
    const armMidX = x + armDirX * (armLen * 0.5);
    const armMidZ = z + armDirZ * (armLen * 0.5);
    const armW = Math.abs(armDirX) > 0.5 ? armLen : 0.12;
    const armD = Math.abs(armDirZ) > 0.5 ? armLen : 0.12;
    addScaledBox(parent, armW, 0.1, armD, armMidX, height - 0.08, armMidZ, lampPoleMat, {
      edges: null,
      cast: false,
    });
    const headX = x + armDirX * armLen;
    const headZ = z + armDirZ * armLen;
    addScaledBox(parent, 0.48, 0.12, 0.34, headX, height - 0.16, headZ, lampHeadMat, {
      edges: null,
      cast: false,
    });
    const pool = new THREE.Mesh(lampPoolGeo, lampPoolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(headX, 0.022, headZ);
    parent.add(pool);

    // Volumetric warm/cool light cone pouring down from the streetlamp fixture
    const lampCone = new THREE.Mesh(volumetricConeGeo, streetLampConeMat);
    lampCone.scale.set(0.95, height - 0.25, 0.95);
    lampCone.position.set(headX, (height - 0.25) * 0.5, headZ);
    volumetricDecoGroup.add(lampCone);
  };

  // Optional warm exterior yard/streetlamp fill lights (2 lights max; disabled on 'low' quality!)
  const exteriorFillLights: THREE.PointLight[] = [];
  const extLightBaseIntensity =
    atmosphere.id === 'overcast_dawn'
      ? 5.2
      : atmosphere.id === 'neon_night'
        ? 4.6
        : atmosphere.id === 'dusk_metro'
          ? 3.8
          : 1.5;
  const extLightPositions: Array<[number, number, number]> = [
    [-12, 5.2, 16.5],
    [13, 5.2, -16.5],
  ];
  for (const [lx, ly, lz] of extLightPositions) {
    const pl = new THREE.PointLight(atmosphere.exteriorLampColor, extLightBaseIntensity, 28, 1.5);
    pl.position.set(lx, ly, lz);
    root.add(pl);
    exteriorFillLights.push(pl);
  }

  // 0. Outer City Pursuit Street Loop (textured asphalt slab + curved 6-lane interstate + 4-Act Highway!)
  const rb = map.roadBounds;
  const roadW = Math.max(rb.maxX - rb.minX, 92);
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

  // Curved 6-lane dashed highway markings stretching along the 850m sweeping interstate
  const laneYellowMat = trackMat(
    new THREE.LineDashedMaterial({ color: 0xeab308, dashSize: 4.0, gapSize: 2.0 })
  );
  const laneWhiteMat = trackMat(
    new THREE.LineDashedMaterial({ color: 0x94a3b8, dashSize: 3.0, gapSize: 4.5 })
  );
  const makeLaneLine = (offsetX: number, mat: THREE.LineDashedMaterial) => {
    const pts: THREE.Vector3[] = [];
    for (let z = 30; z >= -860; z -= 10) {
      pts.push(new THREE.Vector3(getHighwayCenterX(z) + offsetX, 0.018, z));
    }
    const geo = trackGeo(new THREE.BufferGeometry().setFromPoints(pts));
    const ln = new THREE.Line(geo, mat);
    ln.computeLineDistances();
    root.add(ln);
  };
  makeLaneLine(-0.25, laneYellowMat);
  makeLaneLine(0.25, laneYellowMat);
  makeLaneLine(-8.0, laneWhiteMat);
  makeLaneLine(8.0, laneWhiteMat);
  makeLaneLine(-16.0, laneWhiteMat);
  makeLaneLine(16.0, laneWhiteMat);

  // Sweeping curved highway side guardrails along `getHighwayCenterX(z) ± HIGHWAY_HALF_WIDTH`
  const guardrailMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.62, metalness: 0.35 })
  );
  const railStep = 14;
  for (let z = -44; z >= -848; z -= railStep) {
    const zNext = z - railStep;
    const x0 = getHighwayCenterX(z);
    const x1 = getHighwayCenterX(zNext);
    const midX = (x0 + x1) * 0.5;
    const midZ = (z + zNext) * 0.5;
    const segLen = Math.hypot(x1 - x0, railStep) + 0.35;
    const yaw = Math.atan2(x1 - x0, -railStep);
    for (const side of [-1, 1]) {
      const rail = addScaledBox(
        root,
        0.55,
        1.05,
        segLen,
        midX + side * (HIGHWAY_HALF_WIDTH + 0.4),
        0.52,
        midZ,
        guardrailMat,
        { edges: null, cast: false }
      );
      rail.rotation.y = -yaw;
    }
  }

  // ==================== 4-ACT HOT PURSUIT HIGHWAY ENVIRONMENT ====================
  // Synced cleanly with `vehicles.ts` roadSegments:
  //   ACT 1 CITY (-16..-220) -> ACT 2 HIGHWAY (-220..-460) -> ACT 3 TUNNEL (-460..-680) -> ACT 4 BRIDGE FINALE (-680..-858)
  const skylineBodyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x161f30,
      roughness: 0.86,
      metalness: 0.14,
    })
  );
  const skylineWinWarmMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: atmosphere.windowGlowColor,
      emissive: atmosphere.windowGlowColor,
      emissiveIntensity: 1.1,
      roughness: 0.25,
    })
  );
  const skylineWinCoolMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: atmosphere.trimAccentColor,
      emissive: atmosphere.trimAccentColor,
      emissiveIntensity: 1.05,
      roughness: 0.25,
    })
  );
  const archMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.68, metalness: 0.34 })
  );
  const archSignMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: highwaySignTex,
      emissiveMap: highwaySignTex,
      emissive: 0x4ade80,
      emissiveIntensity: 0.9,
      roughness: 0.3,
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
  const roadMarkerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    })
  );
  const tunnelConcreteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x252f3f,
      map: concreteTex,
      roughness: 0.88,
      metalness: 0.1,
    })
  );
  const sodiumLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf97316,
      emissiveIntensity: 2.0,
      roughness: 0.15,
    })
  );
  const bridgeTowerMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b485c, roughness: 0.56, metalness: 0.48 })
  );
  const bridgeCableMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.38, metalness: 0.72 })
  );
  const bridgeBeaconMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 2.4,
      roughness: 0.15,
    })
  );

  // ACT 1 — CITY (-36 to -216): Flanking lit city building silhouettes & urban streetlamps
  let citySeed = (map.seed * 73 + 911) >>> 0;
  const cityRand = () => {
    citySeed = (citySeed * 1664525 + 1013904223) >>> 0;
    return citySeed / 4294967296;
  };
  for (let z = -38; z >= -214; z -= 24) {
    const roadCx = getHighwayCenterX(z);
    for (const side of [-1, 1]) {
      const bw = 9 + cityRand() * 7;
      const bd = 14 + cityRand() * 7;
      const bh = 12 + cityRand() * 22;
      const bx = roadCx + side * (HIGHWAY_HALF_WIDTH + 6.5 + bw * 0.5);
      addScaledBox(root, bw, bh, bd, bx, bh * 0.5, z, skylineBodyMat, {
        edges: null,
        cast: false,
        receive: false,
      });
      // Lit urban window bands facing the avenue
      const winMat = cityRand() > 0.45 ? skylineWinWarmMat : skylineWinCoolMat;
      const innerFaceX = bx - side * (bw * 0.5 + 0.06);
      const bands = Math.min(4, Math.max(2, Math.floor(bh / 6)));
      for (let b = 0; b < bands; b++) {
        const wy = 4.2 + b * 4.8;
        if (wy > bh - 1.8) break;
        addScaledBox(root, 0.12, 0.75, bd * 0.74, innerFaceX, wy, z, winMat, {
          edges: null,
          cast: false,
          receive: false,
        });
      }
    }
    if (Math.abs(z) % 48 === 38 || Math.abs(z) % 48 === 14) {
      addStreetLamp(root, roadCx - (HIGHWAY_HALF_WIDTH + 0.6), z, 1, 0, 5.8);
      addStreetLamp(root, roadCx + (HIGHWAY_HALF_WIDTH + 0.6), z, -1, 0, 5.8);
    }
  }

  // ACT 2 — HIGHWAY (-220 to -460): Steel gantries, illuminated green highway signboards & reflective road markers
  const hwEdge = HIGHWAY_HALF_WIDTH + 1.2;
  for (let z = -245; z >= -445; z -= 65) {
    const roadCx = getHighwayCenterX(z);
    addScaledBox(root, 1.3, 8.6, 1.4, roadCx - hwEdge, 4.3, z, archMat);
    addScaledBox(root, 1.3, 8.6, 1.4, roadCx + hwEdge, 4.3, z, archMat);
    addScaledBox(root, hwEdge * 2 + 1.4, 1.15, 1.4, roadCx, 8.5, z, archMat);
    // Illuminated highway signboard + under-arch LED speed strips
    addScaledBox(root, 14.5, 2.2, 0.28, roadCx, 7.75, z + 0.82, archSignMat, {
      edges: null,
      cast: false,
    });
    addScaledBox(root, 13.0, 0.14, 0.16, roadCx - 15.2, 7.82, z + 0.74, archStripMat, {
      edges: null,
      cast: false,
    });
    addScaledBox(root, 13.0, 0.14, 0.16, roadCx + 15.2, 7.82, z + 0.74, archStripMat, {
      edges: null,
      cast: false,
    });
  }
  // Reflective amber highway cat's-eye marker posts along barriers
  for (let z = -224; z >= -456; z -= 16) {
    const roadCx = getHighwayCenterX(z);
    addScaledBox(root, 0.18, 0.45, 0.18, roadCx - (HIGHWAY_HALF_WIDTH + 0.4), 1.35, z, roadMarkerMat, {
      edges: null,
      cast: false,
      receive: false,
    });
    addScaledBox(root, 0.18, 0.45, 0.18, roadCx + (HIGHWAY_HALF_WIDTH + 0.4), 1.35, z, roadMarkerMat, {
      edges: null,
      cast: false,
      receive: false,
    });
  }

  // ACT 3 — TUNNEL (-460 to -680): Concrete tunnel ribs + rhythmic glowing sodium tunnel light strips
  for (let z = -464; z >= -676; z -= 18) {
    const roadCx = getHighwayCenterX(z);
    const isPortal = z === -464 || z <= -662;
    const ribDepth = isPortal ? 3.2 : 1.5;
    const tunEdge = HIGHWAY_HALF_WIDTH + 1.4;
    // Heavy side tunnel walls + angled haunches + overhead roof rib
    addScaledBox(root, 2.0, 9.2, ribDepth, roadCx - tunEdge, 4.6, z, tunnelConcreteMat, {
      edges: null,
      cast: false,
    });
    addScaledBox(root, 2.0, 9.2, ribDepth, roadCx + tunEdge, 4.6, z, tunnelConcreteMat, {
      edges: null,
      cast: false,
    });
    addScaledBox(root, tunEdge * 2 + 2.0, 1.5, ribDepth, roadCx, 9.4, z, tunnelConcreteMat, {
      edges: null,
      cast: false,
    });
    // Longitudinal roof side-slats framing the tunnel ceiling (leaves narrow center gap for Top-Down readability)
    if (z > -668) {
      const midCx = getHighwayCenterX(z - 9);
      addScaledBox(root, 12.0, 0.5, 16.5, midCx - 18.0, 9.4, z - 9, tunnelConcreteMat, {
        edges: null,
        cast: false,
        receive: false,
      });
      addScaledBox(root, 12.0, 0.5, 16.5, midCx + 18.0, 9.4, z - 9, tunnelConcreteMat, {
        edges: null,
        cast: false,
        receive: false,
      });
    }
    // Rhythmic glowing warm sodium overhead tunnel light strips & curb markers
    addScaledBox(root, 6.2, 0.18, 0.42, roadCx - 10.5, 8.55, z, sodiumLightMat, {
      edges: null,
      cast: false,
      receive: false,
    });
    addScaledBox(root, 6.2, 0.18, 0.42, roadCx + 10.5, 8.55, z, sodiumLightMat, {
      edges: null,
      cast: false,
      receive: false,
    });
    addScaledBox(root, 0.22, 0.22, 4.2, roadCx - (HIGHWAY_HALF_WIDTH + 0.2), 1.45, z, sodiumLightMat, {
      edges: null,
      cast: false,
      receive: false,
    });
    addScaledBox(root, 0.22, 0.22, 4.2, roadCx + (HIGHWAY_HALF_WIDTH + 0.2), 1.45, z, sodiumLightMat, {
      edges: null,
      cast: false,
      receive: false,
    });
  }

  // ACT 4 — BRIDGE FINALE (-680 to -858): Twin suspension bridge towers + angled cable stays + lit rails
  const bridgeTowerZs = [-724, -804];
  for (const tz of bridgeTowerZs) {
    const roadCx = getHighwayCenterX(tz);
    const brEdge = HIGHWAY_HALF_WIDTH + 2.0;
    const towerH = 38;
    // Left & right monumental bridge pylons
    addScaledBox(root, 2.4, towerH, 2.8, roadCx - brEdge, towerH * 0.5, tz, bridgeTowerMat, {
      edges: null,
      cast: false,
    });
    addScaledBox(root, 2.4, towerH, 2.8, roadCx + brEdge, towerH * 0.5, tz, bridgeTowerMat, {
      edges: null,
      cast: false,
    });
    // Cross-bracing portal beams high above the highway
    addScaledBox(root, brEdge * 2 + 2.4, 2.2, 2.2, roadCx, 15.5, tz, bridgeTowerMat, { edges: null, cast: false });
    addScaledBox(root, brEdge * 2 + 2.4, 2.4, 2.2, roadCx, 29.0, tz, bridgeTowerMat, { edges: null, cast: false });
    // Glowing aviation beacons atop each tower
    addScaledBox(root, 1.1, 0.75, 1.1, roadCx - brEdge, towerH + 0.4, tz, bridgeBeaconMat, {
      edges: null,
      cast: false,
      receive: false,
    });
    addScaledBox(root, 1.1, 0.75, 1.1, roadCx + brEdge, towerH + 0.4, tz, bridgeBeaconMat, {
      edges: null,
      cast: false,
      receive: false,
    });

    // Angled steel cable stays fanning from each pylon down to the bridge deck flanks
    for (const side of [-1, 1]) {
      const anchorX = roadCx + side * (brEdge - 0.4);
      for (const dz of [-34, -22, -12, 12, 22, 34]) {
        const topY = towerH - 2.0 - Math.abs(dz) * 0.14;
        const botY = 2.6;
        const dy = topY - botY;
        const cableLen = Math.hypot(dz, dy);
        const cable = new THREE.Mesh(unitBoxGeo, bridgeCableMat);
        cable.scale.set(0.16, 0.16, cableLen);
        cable.position.set(anchorX, (topY + botY) * 0.5, tz + dz * 0.5);
        cable.lookAt(anchorX, botY, tz + dz);
        root.add(cable);
      }
    }
  }
  // Illuminated cyan bridge rail strips framing the final dash to the Escape Portal
  for (let z = -690; z >= -852; z -= 18) {
    addScaledBox(root, 0.18, 0.16, 12.0, -22.2, 3.05, z, archStripMat, {
      edges: null,
      cast: false,
      receive: false,
    });
    addScaledBox(root, 0.18, 0.16, 12.0, 22.2, 3.05, z, archStripMat, {
      edges: null,
      cast: false,
      receive: false,
    });
  }

  // ==================== DISTANT 3D CITY SKYLINE SILHOUETTE RING ====================
  // Embeds the tactical compound inside a real metropolitan skyline (leaves -Z highway open!)
  const skylineRingGroup = new THREE.Group();
  root.add(skylineRingGroup);
  let ringSeed = (map.seed * 197 + 4099) >>> 0;
  const ringRand = () => {
    ringSeed = (ringSeed * 1664525 + 1013904223) >>> 0;
    return ringSeed / 4294967296;
  };
  const skylineCount = 42;
  for (let i = 0; i < skylineCount; i++) {
    const ang = (i / skylineCount) * Math.PI * 2 + (ringRand() - 0.5) * 0.05;
    const radius = 56 + ringRand() * 34;
    const sx = Math.cos(ang) * radius;
    const sz = Math.sin(ang) * radius;
    // Leave the North (-Z) Hot Pursuit highway corridor clear!
    if (sz < -14 && Math.abs(sx) < 32) continue;

    const sw = 8 + ringRand() * 11;
    const sd = 8 + ringRand() * 11;
    const sh = 14 + ringRand() * 34;
    addScaledBox(skylineRingGroup, sw, sh, sd, sx, sh * 0.5 - 0.5, sz, skylineBodyMat, {
      edges: null,
      cast: false,
      receive: false,
    });

    // Subtle lit window bands / rooftop accent strips on select towers
    if (ringRand() > 0.35) {
      const winMat = ringRand() > 0.5 ? skylineWinWarmMat : skylineWinCoolMat;
      const bandY = sh * (0.45 + ringRand() * 0.35);
      addScaledBox(skylineRingGroup, sw + 0.12, 0.65, sd + 0.12, sx, bandY, sz, winMat, {
        edges: null,
        cast: false,
        receive: false,
      });
    }
    if (sh > 34) {
      addScaledBox(skylineRingGroup, 0.9, 0.6, 0.9, sx, sh + 0.1, sz, bridgeBeaconMat, {
        edges: null,
        cast: false,
        receive: false,
      });
    }
  }

  // Dynamic Spike Strip Hazard Markers on Highway
  const spikeGroup = new THREE.Group();
  root.add(spikeGroup);
  const spikeMeshes = new Map<string, THREE.Mesh>();

  // Enforcer Building Defenses: Security Cameras (3D volumetric scan cones) & Laser Tripwires (with emitter boxes)
  const defenseGroup = new THREE.Group();
  root.add(defenseGroup);
  const camMeshes = new Map<
    string,
    {
      root: THREE.Group;
      coneMat: THREE.MeshBasicMaterial;
      volConeMat: THREE.ShaderMaterial;
    }
  >();
  const laserMeshes = new Map<string, THREE.Object3D>();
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
  // 3D volumetric camera scan cone extending forward along -Z from camera housing
  const camVolConeGeo = trackGeo(new THREE.CylinderGeometry(0.14, 2.3, 6.8, 18, 1, true));
  camVolConeGeo.rotateX(Math.PI / 2);
  const laserMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xff2222,
      emissiveIntensity: 2.2,
      roughness: 0.1,
    })
  );
  const laserFloorClearanceMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );

  // Interactive Security Breaker Box (`snapshot.breakerBox`: amber/yellow status LED -> dark + sparks when disabled!)
  const breakerGroup = new THREE.Group();
  breakerGroup.visible = false;
  const breakerBodyMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.62 })
  );
  const breakerLedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.3,
      roughness: 0.15,
    })
  );
  const breakerSparkMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  addScaledBox(breakerGroup, 0.5, 0.66, 0.24, 0, 0, 0, breakerBodyMat);
  addScaledBox(breakerGroup, 0.38, 0.12, 0.27, 0, 0.18, 0, breakerLedMat, {
    edges: null,
    cast: false,
  });
  addScaledBox(breakerGroup, 0.16, 0.16, 0.28, 0, -0.08, 0, breakerLedMat, {
    edges: null,
    cast: false,
  });
  const breakerSparks: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Mesh(unitBoxGeo, breakerSparkMat);
    sp.scale.set(0.06, 0.06, 0.06);
    sp.visible = false;
    breakerGroup.add(sp);
    breakerSparks.push(sp);
  }
  defenseGroup.add(breakerGroup);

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

  const chopperBeamMat = trackMat(createVolumetricConeMaterial(0xfef9c3, 0.24));
  const chopperBeam = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.55, 5.8, 15.5, 24, 1, true)),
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
  addScaledBox(chopperVisual, 0.14, 0.14, 3.6, -1.05, -0.95, 0, chopperRotorMat, { edges: null });
  addScaledBox(chopperVisual, 0.14, 0.14, 3.6, 1.05, -0.95, 0, chopperRotorMat, { edges: null });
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

  // Glowing Cyan Chevron Nitro Boost Strips (`snapshot.chase.boostPads`)
  const boostPadGroup = new THREE.Group();
  root.add(boostPadGroup);
  const boostPadMeshes = new Map<string, THREE.Group>();
  const boostPadBaseMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x0891b2,
      emissiveIntensity: 0.55,
      roughness: 0.35,
      metalness: 0.5,
    })
  );
  const boostPadChevronMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x22d3ee,
      emissiveIntensity: 2.3,
      roughness: 0.15,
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

    for (const bx of [minX, maxX]) {
      for (const bz of [minZ, maxZ]) {
        addScaledBox(root, 0.22, 0.72, 0.22, bx, 0.36, bz, bollardBodyMat, { edges: null });
        addScaledBox(root, 0.25, 0.18, 0.25, bx, 0.78, bz, extractionGlowMat, {
          edges: null,
          cast: false,
        });
      }
    }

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

  // SW Highway Escape Zone (bright green striped extraction target + glowing Escape Portal arch!)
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
  // Glowing green Escape Portal frame at the end of Bridge Finale
  const portalZ = hwy.maxZ;
  const portalW = hwy.maxX - hwy.minX;
  const portalCx = (hwy.minX + hwy.maxX) / 2;
  addScaledBox(root, 1.4, 9.5, 1.4, hwy.minX, 4.75, portalZ, bridgeTowerMat, { edges: null });
  addScaledBox(root, 1.4, 9.5, 1.4, hwy.maxX, 4.75, portalZ, bridgeTowerMat, { edges: null });
  addScaledBox(root, portalW + 2.4, 1.2, 1.4, portalCx, 9.6, portalZ, bridgeTowerMat, {
    edges: null,
  });
  addScaledBox(root, portalW, 0.35, 0.4, portalCx, 8.9, portalZ + 0.65, extractionGlowMat, {
    edges: null,
    cast: false,
  });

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
  const bfW = bf.maxX - bf.minX;
  const bfD = bf.maxZ - bf.minZ;
  const bfCx = (bf.minX + bf.maxX) / 2;
  const bfCz = (bf.minZ + bf.maxZ) / 2;
  const interiorPad = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(bfW, bfD)),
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
  interiorPad.position.set(bfCx, 0.006, bfCz);
  interiorPad.receiveShadow = true;
  root.add(interiorPad);

  // Overhead Atrium Skylight Truss Beams & Emissive Ceiling Light Bars (casts crisp shadow stripes!)
  const ceilingGroup = new THREE.Group();
  root.add(ceilingGroup);
  const beamSpanX = bfW - 0.6;
  const beamStepZ = 5.4;
  for (let bz = bf.minZ + 2.6; bz <= bf.maxZ - 2.2; bz += beamStepZ) {
    // Structural steel roof rib spanning the interior atrium (thin so Top-Down stays 100% clear)
    addScaledBox(ceilingGroup, beamSpanX, 0.2, 0.24, bfCx, 3.34, bz, trussBeamMat, {
      edges: null,
      cast: true,
      receive: false,
    });
    // Twin overhead emissive ceiling light bars mounted cleanly beneath each truss rib
    for (const side of [-0.26, 0.26]) {
      addScaledBox(
        ceilingGroup,
        Math.min(4.2, bfW * 0.24),
        0.07,
        0.14,
        bfCx + bfW * side,
        3.21,
        bz,
        interiorLightBarMat,
        { edges: null, cast: false, receive: false }
      );
    }
  }
  // Longitudinal skylight cross-purlins casting architectural shadow grid stripes across floor
  for (const px of [bfCx - bfW * 0.28, bfCx, bfCx + bfW * 0.28]) {
    addScaledBox(ceilingGroup, 0.16, 0.14, bfD - 0.8, px, 3.42, bfCz, trussBeamMat, {
      edges: null,
      cast: true,
      receive: false,
    });
  }

  // Richer CQB Map Interiors: Galvanized Steel Overhead HVAC Ducts, Recessed Floor Accent Zones,
  // Wall-Mounted Glowing Security Monitor Panels & Crisp Exterior Curb Sidewalks
  const hvacSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.36, metalness: 0.72 })
  );
  const curbConcreteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b4454, roughness: 0.86, metalness: 0.08 })
  );
  const floorInlayMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.65,
      metalness: 0.14,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    })
  );
  const monitorScreenMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 1.35,
      roughness: 0.14,
      metalness: 0.4,
    })
  );

  // Overhead steel HVAC ductwork running cleanly along interior building flanks
  for (const hx of [bf.minX + 1.3, bf.maxX - 1.3]) {
    addScaledBox(ceilingGroup, 0.56, 0.32, bfD - 1.8, hx, 3.26, bfCz, hvacSteelMat, {
      edges: null,
      cast: false,
      receive: false,
    });
  }

  // Recessed floor accent zones in Vault (around objective) & South Lobby
  const vaultPad = new THREE.Mesh(unitPlaneGeo, floorInlayMat);
  vaultPad.rotation.x = -Math.PI / 2;
  vaultPad.scale.set(5.4, 4.4, 1);
  vaultPad.position.set(map.objectiveSpawn.x, 0.012, map.objectiveSpawn.z);
  root.add(vaultPad);

  const lobbyPad = new THREE.Mesh(unitPlaneGeo, floorInlayMat);
  lobbyPad.rotation.x = -Math.PI / 2;
  lobbyPad.scale.set(Math.min(8.5, bfW * 0.42), 3.6, 1);
  lobbyPad.position.set(bfCx, 0.012, bf.maxZ - 3.2);
  root.add(lobbyPad);

  // Wall-mounted glowing security monitor panels along interior perimeter walls
  for (const [mx, mz, alongX] of [
    [bf.minX + 0.28, bfCz - 2.2, false],
    [bf.maxX - 0.28, bfCz + 2.2, false],
  ] as Array<[number, number, boolean]>) {
    const mw = alongX ? 1.15 : 0.08;
    const md = alongX ? 0.08 : 1.15;
    addScaledBox(root, mw, 0.68, md, mx, 1.72, mz, capMat, { edges: null, cast: false });
    addScaledBox(
      root,
      alongX ? 1.02 : 0.1,
      0.54,
      alongX ? 0.1 : 1.02,
      mx,
      1.72,
      mz,
      monitorScreenMat,
      { edges: null, cast: false, receive: false }
    );
  }

  // Crisp exterior concrete curb sidewalks framing the building footprint
  const curbW = 1.15;
  addScaledBox(root, bfW + curbW * 2, 0.04, curbW, bfCx, 0.02, bf.maxZ + curbW * 0.5, curbConcreteMat, {
    edges: null,
    cast: false,
  });
  addScaledBox(root, bfW + curbW * 2, 0.04, curbW, bfCx, 0.02, bf.minZ - curbW * 0.5, curbConcreteMat, {
    edges: null,
    cast: false,
  });
  addScaledBox(root, curbW, 0.04, bfD, bf.minX - curbW * 0.5, 0.02, bfCz, curbConcreteMat, {
    edges: null,
    cast: false,
  });
  addScaledBox(root, curbW, 0.04, bfD, bf.maxX + curbW * 0.5, 0.02, bfCz, curbConcreteMat, {
    edges: null,
    cast: false,
  });

  // Angled Dusty Atrium Skylight Volumetric Sunbeams + Interior Light Bar Pools (hidden on 'low')
  const sunTiltX = Math.max(-0.34, Math.min(0.34, -atmosphere.keyOffset[2] / Math.max(12, atmosphere.keyOffset[1]) * 0.35));
  const sunTiltZ = Math.max(-0.34, Math.min(0.34, atmosphere.keyOffset[0] / Math.max(12, atmosphere.keyOffset[1]) * 0.35));
  for (const sx of [bfCx - bfW * 0.24, bfCx, bfCx + bfW * 0.24]) {
    const shaft = new THREE.Mesh(volumetricConeGeo, skylightBeamMat);
    shaft.scale.set(1.15, 3.9, 1.15);
    shaft.position.set(sx, 1.75, bfCz);
    shaft.rotation.set(sunTiltX, 0, sunTiltZ);
    volumetricDecoGroup.add(shaft);
  }
  for (const bz of [bf.minZ + 3.2, bf.maxZ - 3.2]) {
    const poolCone = new THREE.Mesh(volumetricConeGeo, interiorBeamMat);
    poolCone.scale.set(0.95, 3.1, 0.95);
    poolCone.position.set(bfCx, 1.55, bz);
    volumetricDecoGroup.add(poolCone);
  }

  // Exterior Compound Streetlamps positioned cleanly outside the compound perimeter (zero nav impact)
  const bMinX = map.bounds.minX;
  const bMaxX = map.bounds.maxX;
  const bMinZ = map.bounds.minZ;
  const bMaxZ = map.bounds.maxZ;
  addStreetLamp(root, bMinX - 1.4, bMaxZ - 2.5, 1, 0, 5.4);
  addStreetLamp(root, bMaxX + 1.4, bMaxZ - 2.5, -1, 0, 5.4);
  addStreetLamp(root, bMinX - 1.4, 0, 1, 0, 5.4);
  addStreetLamp(root, bMaxX + 1.4, 0, -1, 0, 5.4);
  addStreetLamp(root, bMinX - 1.4, bMinZ + 3.0, 1, 0, 5.4);
  addStreetLamp(root, bMaxX + 1.4, bMinZ + 3.0, -1, 0, 5.4);
  addStreetLamp(root, -7.5, bMaxZ + 1.4, 0, -1, 5.4);
  addStreetLamp(root, 7.5, bMaxZ + 1.4, 0, -1, 5.4);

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

  // Building exterior window & emissive light-strip accents (atmosphere-matched!)
  const windowFrameMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.25, metalness: 0.75 })
  );
  const windowGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: atmosphere.windowGlowColor,
      emissive: atmosphere.windowGlowColor,
      emissiveIntensity: atmosphere.id === 'neon_night' ? 1.2 : 0.85,
      roughness: 0.12,
      metalness: 0.65,
    })
  );
  const extLightStripMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: atmosphere.trimAccentColor,
      emissive: atmosphere.trimAccentColor,
      emissiveIntensity: atmosphere.id === 'neon_night' ? 1.95 : 1.4,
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
  const glassMeshes = new Map<string, THREE.Group>();
  const destructibleCoverMeshes = new Map<
    string,
    { group: THREE.Group; mat: THREE.MeshStandardMaterial; baseColor: number }
  >();
  const glassPanelMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xbae6fd,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.16,
      roughness: 0.08,
      metalness: 0.15,
      transparent: true,
      opacity: 0.38,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      depthWrite: false,
    })
  );
  const glassMullionMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.38, metalness: 0.65 })
  );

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
        outwardSign = -1;
      } else if (Math.abs(cz - bf.maxZ) < eps && cx >= bf.minX - 0.5 && cx <= bf.maxX + 0.5) {
        outwardSign = 1;
      }
    } else {
      if (Math.abs(cx - bf.minX) < eps && cz >= bf.minZ - 0.5 && cz <= bf.maxZ + 0.5) {
        outwardSign = -1;
      } else if (Math.abs(cx - bf.maxX) < eps && cz >= bf.minZ - 0.5 && cz <= bf.maxZ + 0.5) {
        outwardSign = 1;
      }
    }
    if (outwardSign === 0) return;

    const stripLen = Math.max(0.6, span - 0.35);
    const stripY = maxY - 0.28;
    const winY = minY + h * 0.6;
    const winCount = Math.min(4, Math.max(1, Math.floor((span - 0.5) / 2.6)));
    const winSlot = (span - 0.5) / winCount;
    const winSpan = Math.min(1.35, winSlot * 0.58);

    const hasRealExteriorGlass = map.colliders.some((c) => c.kind === 'glass');
    if (isHorizontal) {
      const faceZ = cz + outwardSign * (d / 2 + 0.025);
      addScaledBox(root, stripLen, 0.075, 0.05, cx, stripY, faceZ, extLightStripMat, {
        edges: null,
        cast: false,
        receive: false,
      });
      if (!hasRealExteriorGlass) {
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
      }
    } else {
      const faceX = cx + outwardSign * (w / 2 + 0.025);
      addScaledBox(root, 0.05, 0.075, stripLen, faceX, stripY, cz, extLightStripMat, {
        edges: null,
        cast: false,
        receive: false,
      });
      if (!hasRealExteriorGlass) {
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
    }
  };

  // 3. Generate walls, cover, pillars, perimeter barriers & getaway van directly from sim colliders
  for (const c of map.colliders) {
    const w = c.maxX - c.minX;
    const h = c.maxY - c.minY;
    const d = c.maxZ - c.minZ;
    const cx = (c.minX + c.maxX) / 2;
    const cy = (c.minY + c.maxY) / 2;
    const cz = (c.minZ + c.maxZ) / 2;

    if (c.kind === 'van') {
      // Stylized low-poly parked getaway muscle coupe matching the Hot Pursuit escape car!
      const vanGroup = new THREE.Group();
      vanGroup.position.set(cx, 0, cz);
      const carW = Math.min(w, 2.25);
      const carL = Math.min(d, 4.75);
      const vanBody = addScaledBox(vanGroup, carW, 0.62, carL, 0, 0.64, 0, vanBodyMat);
      staticVanMesh = vanBody;
      // Sculpted sloped hood + fastback tinted cabin + rear lip spoiler
      const hood = addScaledBox(vanGroup, carW * 0.88, 0.2, carL * 0.34, 0, 0.96, -carL * 0.27, vanBodyMat, {
        edges: null,
      });
      hood.rotation.x = 0.08;
      addScaledBox(vanGroup, carW * 0.84, 0.56, carL * 0.44, 0, 1.24, 0.18, windshieldMat, {
        edges: null,
      });
      addScaledBox(vanGroup, carW * 0.8, 0.12, carL * 0.34, 0, 1.54, 0.2, vanBodyMat, {
        edges: null,
      });
      addScaledBox(vanGroup, carW * 0.94, 0.1, 0.32, 0, 1.16, carL * 0.46, capMat, {
        edges: null,
      });
      // Headlights & roof extraction beacon (light up bright green when OnGetawayTriggered fires)
      addScaledBox(vanGroup, 0.48, 0.18, 0.12, -carW * 0.33, 0.68, -carL * 0.5 - 0.02, vanLightMat, {
        edges: null,
        cast: false,
      });
      addScaledBox(vanGroup, 0.48, 0.18, 0.12, carW * 0.33, 0.68, -carL * 0.5 - 0.02, vanLightMat, {
        edges: null,
        cast: false,
      });
      addScaledBox(vanGroup, 0.85, 0.16, 0.4, 0, 1.66, 0.15, vanBeaconMat, {
        edges: null,
      });
      // 4 static wheels
      for (const sx of [-carW * 0.49, carW * 0.49]) {
        for (const sz of [-carL * 0.31, carL * 0.31]) {
          addScaledBox(vanGroup, 0.28, 0.66, 0.66, sx, 0.33, sz, capMat, { edges: null });
        }
      }
      staticVanMesh.userData.vanGroup = vanGroup;
      root.add(vanGroup);
      addContactAO(carW, carL, cx, cz, 0.85);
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

    // Destructible tinted reflective architectural glass partitions (`kind === 'glass'`)
    if ((c.kind as string) === 'glass') {
      const glassGroup = new THREE.Group();
      glassGroup.position.set(cx, cy, cz);
      const alongX = w >= d;
      const paneW = alongX ? w : Math.min(0.1, w);
      const paneD = alongX ? Math.min(0.1, d) : d;
      addScaledBox(glassGroup, paneW, h - 0.16, paneD, 0, 0, 0, glassPanelMat, {
        edges: null,
        cast: false,
        receive: false,
      });
      // Dark steel window mullions (top rail, bottom sill, left/right stiles, center divider)
      const mThick = Math.max(0.12, alongX ? d : w);
      addScaledBox(glassGroup, w + 0.04, 0.1, mThick, 0, h / 2 - 0.05, 0, glassMullionMat, {
        edges: null,
      });
      addScaledBox(glassGroup, w + 0.04, 0.12, mThick, 0, -h / 2 + 0.06, 0, glassMullionMat, {
        edges: null,
      });
      const span = alongX ? w : d;
      for (const end of [-0.5, 0, 0.5]) {
        if (end === 0 && span < 2.2) continue;
        const mx = alongX ? end * w : 0;
        const mz = alongX ? 0 : end * d;
        addScaledBox(glassGroup, 0.08, h, 0.08, mx, 0, mz, glassMullionMat, { edges: null });
      }
      root.add(glassGroup);
      glassMeshes.set(c.id, glassGroup);
      continue;
    }

    // Destructible cover blocks get a per-cover material for live battle-damage darkening & hiding
    if (c.kind === 'cover' && (c as typeof c & { destructible?: boolean }).destructible) {
      const dcMat = trackMat(coverMat.clone());
      const dcGroup = new THREE.Group();
      dcGroup.position.set(cx, cy, cz);
      addScaledBox(dcGroup, w, h, d, 0, 0, 0, dcMat);
      addScaledBox(dcGroup, w + 0.06, 0.075, d + 0.06, 0, h / 2 + 0.037, 0, capMat, {
        edges: null,
      });
      root.add(dcGroup);
      if (c.minY <= 0.05) addContactAO(w, d, cx, cz, 0.52);
      destructibleCoverMeshes.set(c.id, { group: dcGroup, mat: dcMat, baseColor: 0x3b4453 });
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

    // Wall-to-floor & cover-to-floor contact AO shadow apron
    if (c.minY <= 0.05) {
      addContactAO(w, d, cx, cz, c.kind === 'cover' ? 0.52 : 0.68);
    }

    // Beveled / stepped architectural top coping cap
    const capOverhang = c.kind === 'cover' ? 0.06 : 0.08;
    const capH = c.kind === 'cover' ? 0.075 : 0.095;
    addScaledBox(root, w + capOverhang, capH, d + capOverhang, cx, c.maxY + capH * 0.5, cz, capMat, {
      edges: null,
    });
    if (w > 0.25 && d > 0.25) {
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

    // Steel baseboard plinth grounding walls, pillars & cover blocks
    if (c.minY <= 0.05) {
      addScaledBox(root, w + 0.05, 0.15, d + 0.05, cx, 0.075, cz, steelBaseboardMat, {
        edges: null,
        cast: false,
      });
    }

    // Architectural corner pilasters along wall & perimeter spans + hazard jersey-barrier bands
    if (c.kind === 'wall' || c.kind === 'perimeter') {
      const alongX = w >= d;
      const span = alongX ? w : d;
      const thick = alongX ? d : w;
      if (span >= 1.4 && h >= 2.2) {
        const pilSize = thick + 0.1;
        // End-cap structural pilasters
        for (const endSign of [-1, 1]) {
          const px = alongX ? cx + endSign * (w * 0.5 - 0.12) : cx;
          const pz = alongX ? cz : cz + endSign * (d * 0.5 - 0.12);
          addScaledBox(root, pilSize, h + 0.06, pilSize, px, cy + 0.03, pz, pilasterMat, {
            edges: null,
            cast: false,
          });
        }
        // Intermediate structural ribs on long walls (> 5.2m)
        if (span >= 5.2) {
          const segs = Math.floor(span / 4.8);
          for (let s = 1; s < segs; s++) {
            const frac = s / segs - 0.5;
            const px = alongX ? cx + frac * w : cx;
            const pz = alongX ? cz : cz + frac * d;
            addScaledBox(root, pilSize, h + 0.04, pilSize, px, cy + 0.02, pz, pilasterMat, {
              edges: null,
              cast: false,
            });
          }
        }
      }

      if (c.kind === 'perimeter') {
        // Jersey barrier lower chamfered foot + subtle hazard stripe band along outer perimeter
        addScaledBox(root, w + 0.14, 0.34, d + 0.14, cx, 0.17, cz, perimMat, {
          edges: null,
          cast: false,
        });
        addScaledBox(root, w + 0.06, 0.18, d + 0.06, cx, 0.56, cz, hazardBandMat, {
          edges: null,
          cast: false,
        });
      } else {
        addExteriorAccentsIfBoundary(w, h, d, cx, cz, c.minY, c.maxY);
      }
    } else if (c.kind === 'pillar' && h >= 2.4) {
      addScaledBox(root, w + 0.08, 0.14, d + 0.08, cx, c.maxY - 0.36, cz, steelBaseboardMat, {
        edges: null,
        cast: false,
      });
    } else if (c.kind === 'cover') {
      // Subtle jersey-barrier hazard accent strip on exterior staging cover blocks
      if (cz > bf.maxZ + 0.5 || cz < bf.minZ - 0.5 || cx < bf.minX - 0.5 || cx > bf.maxX + 0.5) {
        addScaledBox(root, w + 0.04, 0.14, d + 0.04, cx, c.maxY - 0.2, cz, hazardBandMat, {
          edges: null,
          cast: false,
        });
      }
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

  // 5. Orange Hinged Doors (#f97316) + Recessed Steel Door Frames/Lintels + 3D LOS Aim Highlights
  const doorVisuals = new Map<string, DoorVisual>();
  const doorHighlightExtras = new Map<
    string,
    {
      trimMat: THREE.MeshStandardMaterial;
      stackRingMat: THREE.MeshBasicMaterial;
      stackPegMat: THREE.MeshBasicMaterial;
      stackAnchorsGroup: THREE.Group;
    }
  >();
  const doorHitMeshes: THREE.Object3D[] = [];
  const doorBaseMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.56, metalness: 0.15 })
  );
  const doorEdgeMat = trackMat(new THREE.LineBasicMaterial({ color: 0x7c2d12 }));
  const doorHandleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.7 })
  );
  const invisibleHitMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));
  const stackRingGeo = trackGeo(new THREE.RingGeometry(0.24, 0.38, 20));
  const stackDotGeo = trackGeo(new THREE.CircleGeometry(0.11, 12));
  const stackDotMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xe0f2fe, side: THREE.DoubleSide })
  );

  const doorGlassBaseMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xbfe9ff,
      emissive: 0x0c4a6e,
      emissiveIntensity: 0.18,
      roughness: 0.08,
      metalness: 0.1,
      transparent: true,
      opacity: 0.44,
      clearcoat: 1.0,
    })
  );
  const doorWoodBaseMat = doorBaseMat;
  const doorMetalBaseMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.36, metalness: 0.72 })
  );
  const doorBreachBarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 0.85,
      roughness: 0.3,
      metalness: 0.4,
    })
  );

  for (const d of map.doors) {
    const doorMatType = (d as DoorState & { doorMaterial?: 'glass' | 'wood' | 'metal' }).doorMaterial ?? 'wood';
    const pivot = new THREE.Group();
    pivot.position.set(d.hingePos.x, 0, d.hingePos.z);

    const pw = d.axis === 'horizontal' ? d.width : d.thickness;
    const pd = d.axis === 'horizontal' ? d.thickness : d.width;
    const panelGeo = trackGeo(new THREE.BoxGeometry(pw, d.height, pd));
    const baseMat =
      doorMatType === 'glass'
        ? doorGlassBaseMat
        : doorMatType === 'metal'
          ? doorMetalBaseMat
          : doorWoodBaseMat;
    const panelMat = trackMat(baseMat.clone());
    const panel = new THREE.Mesh(panelGeo, panelMat);
    panel.castShadow = doorMatType !== 'glass';
    panel.receiveShadow = true;
    panel.position.set(
      d.axis === 'horizontal' ? d.width / 2 : 0,
      d.height / 2,
      d.axis === 'horizontal' ? 0 : d.width / 2
    );
    const pEdges = new THREE.LineSegments(trackGeo(new THREE.EdgesGeometry(panelGeo)), doorEdgeMat);
    panel.add(pEdges);

    // Material-specific architectural detailing (glass stiles, wood breach trim, metal rivets & orange breach bar)
    const barW = d.axis === 'horizontal' ? d.width * 0.62 : d.thickness + 0.06;
    const barD = d.axis === 'horizontal' ? d.thickness + 0.06 : d.width * 0.62;
    if (doorMatType === 'glass') {
      const stileThick = 0.09;
      if (d.axis === 'horizontal') {
        addScaledBox(panel, d.width, stileThick, d.thickness + 0.04, 0, d.height * 0.5 - stileThick * 0.5, 0, doorFrameMat, { edges: null, cast: false });
        addScaledBox(panel, d.width, stileThick, d.thickness + 0.04, 0, -d.height * 0.5 + stileThick * 0.5, 0, doorFrameMat, { edges: null, cast: false });
        addScaledBox(panel, stileThick, d.height, d.thickness + 0.04, -d.width * 0.5 + stileThick * 0.5, 0, 0, doorBreachBarMat, { edges: null, cast: false });
        addScaledBox(panel, stileThick, d.height, d.thickness + 0.04, d.width * 0.5 - stileThick * 0.5, 0, 0, doorBreachBarMat, { edges: null, cast: false });
      } else {
        addScaledBox(panel, d.thickness + 0.04, stileThick, d.width, 0, d.height * 0.5 - stileThick * 0.5, 0, doorFrameMat, { edges: null, cast: false });
        addScaledBox(panel, d.thickness + 0.04, stileThick, d.width, 0, -d.height * 0.5 + stileThick * 0.5, 0, doorFrameMat, { edges: null, cast: false });
        addScaledBox(panel, d.thickness + 0.04, d.height, stileThick, 0, 0, -d.width * 0.5 + stileThick * 0.5, doorBreachBarMat, { edges: null, cast: false });
        addScaledBox(panel, d.thickness + 0.04, d.height, stileThick, 0, 0, d.width * 0.5 - stileThick * 0.5, doorBreachBarMat, { edges: null, cast: false });
      }
      addScaledBox(panel, barW, 0.06, barD, 0, -0.06, 0, doorHandleMat, { edges: null, cast: false });
    } else if (doorMatType === 'metal') {
      // Heavy steel security door with bright orange breach bar + reinforcement rivet bands
      addScaledBox(panel, barW, 0.11, barD, 0, -0.08, 0, doorBreachBarMat, { edges: null, cast: false });
      for (const ry of [-0.62, 0.58]) {
        const ribW = d.axis === 'horizontal' ? d.width * 0.86 : d.thickness + 0.045;
        const ribD = d.axis === 'horizontal' ? d.thickness + 0.045 : d.width * 0.86;
        addScaledBox(panel, ribW, 0.07, ribD, 0, ry, 0, doorHandleMat, { edges: null, cast: false });
      }
    } else {
      // Warm tactical wood door with orange breach trim + push-bar
      addScaledBox(panel, barW, 0.08, barD, 0, -0.08, 0, doorHandleMat, { edges: null, cast: false });
      const trimW = d.axis === 'horizontal' ? d.width * 0.92 : d.thickness + 0.035;
      const trimD = d.axis === 'horizontal' ? d.thickness + 0.035 : d.width * 0.92;
      addScaledBox(panel, trimW, 0.06, trimD, 0, d.height * 0.36, 0, doorBreachBarMat, { edges: null, cast: false });
    }

    pivot.add(panel);
    root.add(pivot);

    // Per-door emissive frame trim material (illuminates bright cyan/amber when aimed up to 28m in FPS!)
    const doorTrimMat = trackMat(doorStatusMat.clone());

    // Recessed architectural steel door frame jambs & overhead lintel header (pure visual, zero collision change)
    const frameDepth = Math.max(0.46, d.thickness + 0.24);
    const jambThick = 0.12;
    const lintelH = Math.max(0.24, 3.2 - d.height);
    const lintelY = d.height + lintelH * 0.5;
    if (d.axis === 'horizontal') {
      const leftX = d.centerPos.x - d.width * 0.5 - jambThick * 0.45;
      const rightX = d.centerPos.x + d.width * 0.5 + jambThick * 0.45;
      addScaledBox(root, jambThick, d.height + lintelH, frameDepth, leftX, (d.height + lintelH) * 0.5, d.centerPos.z, doorFrameMat, {
        edges: null,
      });
      addScaledBox(root, jambThick, d.height + lintelH, frameDepth, rightX, (d.height + lintelH) * 0.5, d.centerPos.z, doorFrameMat, {
        edges: null,
      });
      addScaledBox(root, d.width + jambThick * 2, lintelH, frameDepth, d.centerPos.x, lintelY, d.centerPos.z, doorFrameMat, {
        edges: null,
      });
      // Illuminated lintel bar + twin vertical jamb accent trims (visible from across courtyard/lobby!)
      addScaledBox(root, d.width + 0.12, 0.075, frameDepth + 0.06, d.centerPos.x, d.height + 0.08, d.centerPos.z, doorTrimMat, {
        edges: null,
        cast: false,
      });
      addScaledBox(root, 0.045, d.height, frameDepth + 0.05, leftX, d.height * 0.5, d.centerPos.z, doorTrimMat, {
        edges: null,
        cast: false,
      });
      addScaledBox(root, 0.045, d.height, frameDepth + 0.05, rightX, d.height * 0.5, d.centerPos.z, doorTrimMat, {
        edges: null,
        cast: false,
      });
    } else {
      const topZ = d.centerPos.z - d.width * 0.5 - jambThick * 0.45;
      const botZ = d.centerPos.z + d.width * 0.5 + jambThick * 0.45;
      addScaledBox(root, frameDepth, d.height + lintelH, jambThick, d.centerPos.x, (d.height + lintelH) * 0.5, topZ, doorFrameMat, {
        edges: null,
      });
      addScaledBox(root, frameDepth, d.height + lintelH, jambThick, d.centerPos.x, (d.height + lintelH) * 0.5, botZ, doorFrameMat, {
        edges: null,
      });
      addScaledBox(root, frameDepth, lintelH, d.width + jambThick * 2, d.centerPos.x, lintelY, d.centerPos.z, doorFrameMat, {
        edges: null,
      });
      addScaledBox(root, frameDepth + 0.06, 0.075, d.width + 0.12, d.centerPos.x, d.height + 0.08, d.centerPos.z, doorTrimMat, {
        edges: null,
        cast: false,
      });
      addScaledBox(root, frameDepth + 0.05, d.height, 0.045, d.centerPos.x, d.height * 0.5, topZ, doorTrimMat, {
        edges: null,
        cast: false,
      });
      addScaledBox(root, frameDepth + 0.05, d.height, 0.045, d.centerPos.x, d.height * 0.5, botZ, doorTrimMat, {
        edges: null,
        cast: false,
      });
    }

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

    // Stack-up anchor markers (floor rings + subtle vertical holographic pegs visible at 28m in FPS!)
    const stackMarkers = new THREE.Group();
    stackMarkers.visible = false;
    const perDoorStackRingMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const perDoorStackPegMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const anchors = [...d.stackAnchors.sideA, ...d.stackAnchors.sideB];
    for (const a of anchors) {
      const ring = new THREE.Mesh(stackRingGeo, perDoorStackRingMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(a.x, 0.055, a.z);
      stackMarkers.add(ring);

      const dot = new THREE.Mesh(stackDotGeo, stackDotMat);
      dot.rotation.x = -Math.PI / 2;
      dot.position.set(a.x, 0.06, a.z);
      stackMarkers.add(dot);

      // Subtle vertical beacon post so stack-up spots read cleanly at eye level from 28m in FPS
      addScaledBox(stackMarkers, 0.055, 0.65, 0.055, a.x, 0.34, a.z, perDoorStackPegMat, {
        edges: null,
        cast: false,
        receive: false,
      });
    }
    root.add(stackMarkers);

    doorVisuals.set(d.id, { id: d.id, pivot, panel, hitBox, stackMarkers });
    doorHighlightExtras.set(d.id, {
      trimMat: doorTrimMat,
      stackRingMat: perDoorStackRingMat,
      stackPegMat: perDoorStackPegMat,
      stackAnchorsGroup: stackMarkers,
    });
  }

  // 5b. Pooled 3D Captain Order Beacons (golden-cyan chevron pillar + pulsing floor target ring)
  const captainBeaconGroup = new THREE.Group();
  root.add(captainBeaconGroup);
  const beaconInnerRingGeo = trackGeo(new THREE.RingGeometry(0.42, 0.62, 28));
  const beaconPulseRingGeo = trackGeo(new THREE.RingGeometry(0.68, 0.82, 28));
  const beaconPillarGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.14, 3.8, 12, 1, true));
  const beaconChevronGeo = trackGeo(new THREE.ConeGeometry(0.28, 0.5, 4));
  beaconChevronGeo.rotateX(Math.PI); // Point cleanly downward toward the target spot

  interface CaptainBeaconVisual {
    root: THREE.Group;
    innerRing: THREE.Mesh;
    pulseRing: THREE.Mesh;
    pillar: THREE.Mesh;
    chevron: THREE.Mesh;
    innerRingMat: THREE.MeshBasicMaterial;
    pulseRingMat: THREE.MeshBasicMaterial;
    pillarMat: THREE.MeshBasicMaterial;
    chevronMat: THREE.MeshStandardMaterial;
  }
  const captainBeaconPool: CaptainBeaconVisual[] = [];

  const getCaptainBeacon = (index: number): CaptainBeaconVisual => {
    let b = captainBeaconPool[index];
    if (b) return b;

    const grp = new THREE.Group();
    const innerRingMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const pulseRingMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const pillarMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const chevronMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xfacc15,
        emissiveIntensity: 2.2,
        roughness: 0.2,
        metalness: 0.35,
      })
    );

    const innerRing = new THREE.Mesh(beaconInnerRingGeo, innerRingMat);
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.055;
    grp.add(innerRing);

    const pulseRing = new THREE.Mesh(beaconPulseRingGeo, pulseRingMat);
    pulseRing.rotation.x = -Math.PI / 2;
    pulseRing.position.y = 0.052;
    grp.add(pulseRing);

    const pillar = new THREE.Mesh(beaconPillarGeo, pillarMat);
    pillar.position.y = 1.9;
    grp.add(pillar);

    const chevron = new THREE.Mesh(beaconChevronGeo, chevronMat);
    chevron.position.y = 2.2;
    grp.add(chevron);

    grp.visible = false;
    captainBeaconGroup.add(grp);
    b = {
      root: grp,
      innerRing,
      pulseRing,
      pillar,
      chevron,
      innerRingMat,
      pulseRingMat,
      pillarMat,
      chevronMat,
    };
    captainBeaconPool[index] = b;
    return b;
  };

  // 5c. Pooled 3D Tactical Ping Beacons (`snapshot.pings`: Red enemy, Amber breach, Cyan move)
  const pingBeaconGroup = new THREE.Group();
  root.add(pingBeaconGroup);
  const pingDiamondGeo = trackGeo(new THREE.OctahedronGeometry(0.24, 0));
  const pingStemGeo = trackGeo(new THREE.CylinderGeometry(0.025, 0.025, 1.45, 6));

  interface PingBeaconVisual {
    root: THREE.Group;
    diamond: THREE.Mesh;
    stem: THREE.Mesh;
    ring: THREE.Mesh;
    diamondMat: THREE.MeshStandardMaterial;
    stemMat: THREE.MeshBasicMaterial;
    ringMat: THREE.MeshBasicMaterial;
  }
  const pingBeaconPool: PingBeaconVisual[] = [];

  const getPingBeacon = (index: number): PingBeaconVisual => {
    let pb = pingBeaconPool[index];
    if (pb) return pb;

    const grp = new THREE.Group();
    const diamondMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 2.2,
        roughness: 0.18,
        metalness: 0.3,
        transparent: true,
        opacity: 1,
      })
    );
    const stemMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const ringMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );

    const diamond = new THREE.Mesh(pingDiamondGeo, diamondMat);
    diamond.position.y = 1.65;
    grp.add(diamond);

    const stem = new THREE.Mesh(pingStemGeo, stemMat);
    stem.position.y = 0.78;
    grp.add(stem);

    const ring = new THREE.Mesh(beaconPulseRingGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.055;
    grp.add(ring);

    grp.visible = false;
    pingBeaconGroup.add(grp);
    pb = { root: grp, diamond, stem, ring, diamondMat, stemMat, ringMat };
    pingBeaconPool[index] = pb;
    return pb;
  };

  // 5d. Sleek Wheeled 3D Tactical Recon Drone (`snapshot.reconState`)
  const reconDroneGroup = new THREE.Group();
  reconDroneGroup.visible = false;
  const droneBodyMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.65 })
  );
  const droneLensMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xff2222,
      emissiveIntensity: 2.6,
      roughness: 0.1,
    })
  );
  addScaledBox(reconDroneGroup, 0.32, 0.11, 0.38, 0, 0.14, 0, droneBodyMat, { edges: null });
  addScaledBox(reconDroneGroup, 0.18, 0.08, 0.08, 0, 0.15, -0.2, droneLensMat, {
    edges: null,
    cast: false,
  });
  // Twin side wheels + rear mini-antennae
  for (const sx of [-0.21, 0.21]) {
    addScaledBox(reconDroneGroup, 0.09, 0.22, 0.22, sx, 0.11, 0, capMat, { edges: null });
    addScaledBox(reconDroneGroup, 0.022, 0.28, 0.022, sx * 0.5, 0.3, 0.14, droneBodyMat, {
      edges: null,
      cast: false,
    });
  }
  root.add(reconDroneGroup);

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

  // 7. Dynamic M2 Hot Pursuit Stylized Low-Poly Vehicles
  //    (Getaway Fastback Coupe + Enforcer Interceptor Cruisers + Varied Normie Commuter Traffic)
  const vehicleGroup = new THREE.Group();
  root.add(vehicleGroup);

  // Shared cylindrical tire + silver alloy rim + visible rotating spoke geometries
  const vehTireGeo = trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.28, 14));
  vehTireGeo.rotateZ(Math.PI / 2);
  const vehRimGeo = trackGeo(new THREE.CylinderGeometry(0.21, 0.21, 0.3, 10));
  vehRimGeo.rotateZ(Math.PI / 2);
  const vehSpokeGeo = trackGeo(new THREE.BoxGeometry(0.315, 0.34, 0.06));
  const vehBeamGeo = trackGeo(new THREE.PlaneGeometry(2.1, 8.2));
  vehBeamGeo.rotateX(-Math.PI / 2);

  // Soft radial glow/smoke canvas texture for car underglow, engine damage smoke & rearSmoke clouds
  const vehGlowCanvas = document.createElement('canvas');
  vehGlowCanvas.width = 64;
  vehGlowCanvas.height = 64;
  const vgc = vehGlowCanvas.getContext('2d')!;
  const vgGrad = vgc.createRadialGradient(32, 32, 4, 32, 32, 30);
  vgGrad.addColorStop(0, 'rgba(255,255,255,0.92)');
  vgGrad.addColorStop(0.5, 'rgba(255,255,255,0.42)');
  vgGrad.addColorStop(1, 'rgba(255,255,255,0)');
  vgc.fillStyle = vgGrad;
  vgc.fillRect(0, 0, 64, 64);
  const vehSoftTex = trackTex(new THREE.CanvasTexture(vehGlowCanvas));
  vehSoftTex.colorSpace = THREE.SRGBColorSpace;

  const vehUnderglowRedMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: vehSoftTex,
      color: 0xef4444,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const vehUnderglowBlueMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: vehSoftTex,
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const vehDamageSmokeMat = trackMat(
    new THREE.SpriteMaterial({
      map: vehSoftTex,
      color: 0x1e293b,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    })
  );
  const vehDamageSparkMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const playerInterceptorRoofMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 2.2,
      roughness: 0.15,
    })
  );

  // Pooled billowing white/grey Rear Smoke Screen clouds (`chase.rearSmokes`)
  const rearSmokeGroup = new THREE.Group();
  root.add(rearSmokeGroup);
  const rearSmokeMatLight = trackMat(
    new THREE.SpriteMaterial({
      map: vehSoftTex,
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    })
  );
  const rearSmokeMatMid = trackMat(
    new THREE.SpriteMaterial({
      map: vehSoftTex,
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    })
  );
  const rearSmokePool: Array<{ group: THREE.Group; sprites: THREE.Sprite[] }> = [];
  const getRearSmokeCluster = (idx: number) => {
    let cl = rearSmokePool[idx];
    if (cl) return cl;
    const grp = new THREE.Group();
    const sprites: THREE.Sprite[] = [];
    for (let i = 0; i < 5; i++) {
      const sp = new THREE.Sprite(i % 2 === 0 ? rearSmokeMatLight : rearSmokeMatMid);
      grp.add(sp);
      sprites.push(sp);
    }
    grp.visible = false;
    rearSmokeGroup.add(grp);
    cl = { group: grp, sprites };
    rearSmokePool[idx] = cl;
    return cl;
  };

  // Shared glowing floor navigation chevron geometry (Roadblock passable gap + CQB Extraction guide)
  const guideChevronGeo = trackGeo(new THREE.ConeGeometry(0.7, 1.35, 3));
  guideChevronGeo.rotateX(-Math.PI / 2); // Tip points along -Z on the floor

  const vehTireMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.9, metalness: 0.08 })
  );
  const vehRimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.22, metalness: 0.88 })
  );
  const vehTrimDarkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.55, metalness: 0.35 })
  );
  const vehChromeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.18, metalness: 0.92 })
  );
  const vehBullbarMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.68 })
  );
  const vehCabMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.32, metalness: 0.22 })
  );
  const vehHeadlightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      emissive: 0xfef08a,
      emissiveIntensity: 2.3,
      roughness: 0.1,
    })
  );
  const vehHeadlightBeamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfef9c3,
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const vehTaillightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.9,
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
  const nosFlameGeo = trackGeo(new THREE.ConeGeometry(0.24, 1.7, 8));
  nosFlameGeo.rotateX(Math.PI / 2);
  const nosCoreGeo = trackGeo(new THREE.ConeGeometry(0.13, 1.15, 8));
  nosCoreGeo.rotateX(Math.PI / 2);
  const nosFlameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const nosCoreMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfdba74,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const gapGuideMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const extractChevronMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );

  // Subtle glowing green floor directional chevrons guiding players from rear building exit -> Extraction Bay
  const ezCenterX = (ez.minX + ez.maxX) * 0.5;
  const ezCenterZ = (ez.minZ + ez.maxZ) * 0.5;
  let nearestExitDoor = map.doors[0];
  let bestExitDist = Infinity;
  for (const d of map.doors) {
    if (!d.isExterior) continue;
    const dist = Math.hypot(d.centerPos.x - ezCenterX, d.centerPos.z - ezCenterZ);
    if (dist < bestExitDist) {
      bestExitDist = dist;
      nearestExitDoor = d;
    }
  }
  const extractGuideChevrons: THREE.Mesh[] = [];
  if (nearestExitDoor && bestExitDist > 2.2) {
    const startX = nearestExitDoor.centerPos.x;
    const startZ = nearestExitDoor.centerPos.z;
    const dx = ezCenterX - startX;
    const dz = ezCenterZ - startZ;
    const steps = Math.min(5, Math.max(3, Math.floor(bestExitDist / 2.2)));
    const guideYaw = Math.atan2(-dx, -dz);
    for (let i = 1; i <= steps; i++) {
      const frac = i / (steps + 1);
      const chev = new THREE.Mesh(guideChevronGeo, extractChevronMat);
      chev.scale.set(0.75, 0.08, 0.75);
      chev.position.set(startX + dx * frac, 0.032, startZ + dz * frac);
      chev.rotation.y = guideYaw;
      root.add(chev);
      extractGuideChevrons.push(chev);
    }
  }

  // Helper: creates a crisp rotating wheel assembly (tire + silver alloy rim + cross-spoke)
  const createWheelAssembly = (): { steerPivot: THREE.Group; spinGroup: THREE.Group } => {
    const steerPivot = new THREE.Group();
    const spinGroup = new THREE.Group();
    const tire = new THREE.Mesh(vehTireGeo, vehTireMat);
    tire.castShadow = true;
    tire.receiveShadow = true;
    const rim = new THREE.Mesh(vehRimGeo, vehRimMat);
    const spokeA = new THREE.Mesh(vehSpokeGeo, vehTrimDarkMat);
    const spokeB = new THREE.Mesh(vehSpokeGeo, vehTrimDarkMat);
    spokeB.rotation.x = Math.PI / 2;
    spinGroup.add(tire, rim, spokeA, spokeB);
    steerPivot.add(spinGroup);
    return { steerPivot, spinGroup };
  };

  // Helper: populates an aggressive Enforcer Police Interceptor silhouette (used for both chasers & roadblocks!)
  const populatePoliceInterceptor = (
    chassis: THREE.Group,
    w: number,
    l: number,
    bodyMat: THREE.Material,
    sirenL: THREE.Material,
    sirenR: THREE.Material,
    taillightMat: THREE.Material,
    includeHeadlightBeams: boolean
  ): void => {
    // Low muscular cruiser lower hull + side skirts
    addScaledBox(chassis, w, 0.56, l * 0.96, 0, 0.58, 0, bodyMat);
    addScaledBox(chassis, w + 0.06, 0.14, l * 0.62, 0, 0.34, 0.02, vehTrimDarkMat, { edges: null });
    // White Enforcer patrol side doors & roof livery panels
    addScaledBox(chassis, w + 0.03, 0.44, l * 0.38, 0, 0.62, 0.04, vehCabMat, { edges: null });
    // Sloped hood + rear trunk deck
    const hood = addScaledBox(chassis, w * 0.9, 0.18, l * 0.3, 0, 0.88, -l * 0.3, bodyMat, {
      edges: null,
    });
    hood.rotation.x = 0.06;
    addScaledBox(chassis, w * 0.9, 0.16, l * 0.24, 0, 0.87, l * 0.34, bodyMat, { edges: null });
    // Dark tinted greenhouse cabin + crisp white roof cap
    addScaledBox(chassis, w * 0.84, 0.46, l * 0.44, 0, 1.12, 0.08, windshieldMat, { edges: null });
    addScaledBox(chassis, w * 0.78, 0.1, l * 0.34, 0, 1.38, 0.09, vehCabMat, { edges: null });
    // Heavy front steel push-bar / bullbar
    addScaledBox(chassis, w * 0.62, 0.1, 0.16, 0, 0.74, -l * 0.52, vehBullbarMat, { edges: null });
    addScaledBox(chassis, w * 0.66, 0.12, 0.18, 0, 0.48, -l * 0.53, vehBullbarMat, { edges: null });
    for (const bx of [-w * 0.22, w * 0.22]) {
      addScaledBox(chassis, 0.11, 0.46, 0.18, bx, 0.6, -l * 0.52, vehBullbarMat, { edges: null });
    }
    // Flashing front grille red/blue strobes behind bullbar
    addScaledBox(chassis, 0.26, 0.1, 0.08, -w * 0.14, 0.62, -l * 0.5, sirenR, {
      edges: null,
      cast: false,
    });
    addScaledBox(chassis, 0.26, 0.1, 0.08, w * 0.14, 0.62, -l * 0.5, sirenL, {
      edges: null,
      cast: false,
    });
    // Side wing mirrors
    for (const sx of [-w * 0.54, w * 0.54]) {
      addScaledBox(chassis, 0.18, 0.11, 0.14, sx, 0.96, -l * 0.08, vehTrimDarkMat, { edges: null });
    }
    // Subtle electric blue team underglow beneath active Interceptors
    if (includeHeadlightBeams) {
      const glow = new THREE.Mesh(unitPlaneGeo, vehUnderglowBlueMat);
      glow.rotation.x = -Math.PI / 2;
      glow.scale.set(w * 1.35, l * 1.12, 1);
      glow.position.set(0, 0.042, 0);
      chassis.add(glow);
    }
    // Roof-mounted red/blue LED lightbar housing
    addScaledBox(chassis, 1.24, 0.08, 0.32, 0, 1.46, 0.06, vehTrimDarkMat, { edges: null });
    addScaledBox(chassis, 0.54, 0.16, 0.26, -0.32, 1.54, 0.06, sirenL, { edges: null, cast: false });
    addScaledBox(chassis, 0.54, 0.16, 0.26, 0.32, 1.54, 0.06, sirenR, { edges: null, cast: false });
    // Bright headlights & red taillights
    for (const sx of [-w * 0.35, w * 0.35]) {
      addScaledBox(chassis, 0.38, 0.16, 0.1, sx, 0.66, -l * 0.49, vehHeadlightMat, {
        edges: null,
        cast: false,
      });
      addScaledBox(chassis, 0.42, 0.16, 0.1, sx, 0.68, l * 0.49, taillightMat, {
        edges: null,
        cast: false,
      });
    }
    if (includeHeadlightBeams) {
      const beam = new THREE.Mesh(vehBeamGeo, vehHeadlightBeamMat);
      beam.position.set(0, 0.05, -l * 0.5 - 4.0);
      chassis.add(beam);
    }
  };

  const vehicleMeshes = new Map<
    string,
    {
      root: THREE.Group;
      chassis: THREE.Group;
      frontWheelPivots: THREE.Group[];
      wheelSpinners: THREE.Group[];
      wheelSpinAngle: number;
      nosFlames: THREE.Group[];
      damageFxGroup: THREE.Group;
      damageSmokes: THREE.Sprite[];
      damageSparks: THREE.Mesh[];
      playerInterceptorBadge?: THREE.Group;
      bodyMat: THREE.MeshPhysicalMaterial;
      taillightMat: THREE.MeshStandardMaterial;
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
    const isPlayerCar = v.kind === 'getaway_van';
    const isCiv = v.kind === 'civilian_traffic';

    // Deterministic civilian traffic body style & warm yellow-amber Normie shade
    let idHash = 0;
    for (let i = 0; i < v.id.length; i++) idHash = (idHash * 31 + v.id.charCodeAt(i)) >>> 0;
    const civColors = [0xeab308, 0xfacc15, 0xd97706];
    const baseColor = isCiv
      ? civColors[idHash % civColors.length]
      : isPlayerCar
        ? v.faction === 'order'
          ? 0x1d4ed8
          : 0xb91c1c
        : 0x1d4ed8;

    // Sharp metallic automotive clearcoat sheen on all car bodies
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: baseColor,
      roughness: isPlayerCar ? 0.2 : isCiv ? 0.34 : 0.24,
      metalness: isPlayerCar ? 0.58 : isCiv ? 0.28 : 0.52,
      clearcoat: isCiv ? 0.45 : 0.88,
      clearcoatRoughness: 0.14,
    });
    const taillightMat = vehTaillightMat.clone();
    ownedVehicleMats.push(bodyMat, taillightMat);

    const w = v.width;
    const l = v.length;

    // 4 distinct cylindrical tires + silver alloy rims + rotating spokes
    const frontWheelPivots: THREE.Group[] = [];
    const wheelSpinners: THREE.Group[] = [];
    for (const sx of [-w * 0.49, w * 0.49]) {
      for (const sz of [-l * 0.31, l * 0.31]) {
        const wh = createWheelAssembly();
        wh.steerPivot.position.set(sx, 0.36, sz);
        g.add(wh.steerPivot);
        wheelSpinners.push(wh.spinGroup);
        if (sz < 0) frontWheelPivots.push(wh.steerPivot);
      }
    }

    // Engine damage smoke & hood electrical sparks (visible below 45% HP or wrecked!)
    const damageFxGroup = new THREE.Group();
    damageFxGroup.position.set(0, 0.96, -l * 0.32);
    damageFxGroup.visible = false;
    const damageSmokes: THREE.Sprite[] = [];
    for (let i = 0; i < 3; i++) {
      const sp = new THREE.Sprite(vehDamageSmokeMat);
      damageFxGroup.add(sp);
      damageSmokes.push(sp);
    }
    const damageSparks: THREE.Mesh[] = [];
    for (let i = 0; i < 2; i++) {
      const spark = new THREE.Mesh(unitBoxGeo, vehDamageSparkMat);
      spark.scale.set(0.08, 0.08, 0.08);
      damageFxGroup.add(spark);
      damageSparks.push(spark);
    }
    chassis.add(damageFxGroup);

    let sirenLeft: THREE.MeshStandardMaterial | undefined;
    let sirenRight: THREE.MeshStandardMaterial | undefined;
    let playerInterceptorBadge: THREE.Group | undefined;
    const nosFlames: THREE.Group[] = [];

    if (isPlayerCar) {
      // 1. Sleek Stylized Tactical Muscle / Fastback Coupe
      // Wide muscular lower chassis + front carbon splitter + side rocker skirts
      addScaledBox(chassis, w * 1.02, 0.56, l * 0.96, 0, 0.62, 0, bodyMat);
      addScaledBox(chassis, w * 1.06, 0.12, 0.55, 0, 0.34, -l * 0.48, vehTrimDarkMat, { edges: null });
      addScaledBox(chassis, w * 1.05, 0.14, l * 0.58, 0, 0.34, 0.02, vehTrimDarkMat, { edges: null });
      // Sculpted sloped front hood + dark intake cowl scoop
      const hood = addScaledBox(chassis, w * 0.9, 0.18, l * 0.35, 0, 0.93, -l * 0.27, bodyMat, {
        edges: null,
      });
      hood.rotation.x = 0.09;
      addScaledBox(chassis, w * 0.38, 0.1, l * 0.18, 0, 1.03, -l * 0.24, vehTrimDarkMat, {
        edges: null,
      });
      // Dark tinted fastback greenhouse cabin + sloped windshield + painted roof cap
      addScaledBox(chassis, w * 0.84, 0.48, l * 0.42, 0, 1.16, 0.18, windshieldMat, { edges: null });
      const frontGlass = addScaledBox(
        chassis,
        w * 0.82,
        0.44,
        0.16,
        0,
        1.14,
        -l * 0.04,
        windshieldMat,
        { edges: null }
      );
      frontGlass.rotation.x = -0.45;
      const rearSlope = addScaledBox(
        chassis,
        w * 0.82,
        0.12,
        l * 0.28,
        0,
        1.16,
        l * 0.34,
        windshieldMat,
        { edges: null }
      );
      rearSlope.rotation.x = 0.34;
      addScaledBox(chassis, w * 0.8, 0.1, l * 0.3, 0, 1.43, 0.16, bodyMat, { edges: null });
      // Green roof extraction beacon bar
      addScaledBox(chassis, 0.82, 0.12, 0.28, 0, 1.53, 0.16, vehBeaconGreenMat, {
        edges: null,
        cast: false,
      });
      // Aggressive rear deck lip spoiler on twin uprights
      addScaledBox(chassis, w * 0.96, 0.09, 0.34, 0, 1.18, l * 0.45, vehTrimDarkMat, { edges: null });
      addScaledBox(chassis, 0.1, 0.26, 0.2, -w * 0.34, 1.03, l * 0.44, vehTrimDarkMat, { edges: null });
      addScaledBox(chassis, 0.1, 0.26, 0.2, w * 0.34, 1.03, l * 0.44, vehTrimDarkMat, { edges: null });
      // Dual emissive LED headlights + subtle forward asphalt light beam
      for (const sx of [-w * 0.35, w * 0.35]) {
        addScaledBox(chassis, 0.46, 0.15, 0.1, sx, 0.68, -l * 0.49, vehHeadlightMat, {
          edges: null,
          cast: false,
        });
      }
      const beam = new THREE.Mesh(vehBeamGeo, vehHeadlightBeamMat);
      beam.position.set(0, 0.05, -l * 0.5 - 4.1);
      chassis.add(beam);
      // Wide glowing red LED full-width brake lightbar across rear fascia
      addScaledBox(chassis, w * 0.88, 0.16, 0.1, 0, 0.72, l * 0.49, taillightMat, {
        edges: null,
        cast: false,
      });
      // Rear aero diffuser with vertical carbon fins + side wing mirrors + crimson/blue team underglow
      addScaledBox(chassis, w * 0.86, 0.22, 0.18, 0, 0.41, l * 0.49, vehTrimDarkMat, { edges: null });
      for (const fx of [-w * 0.22, 0, w * 0.22]) {
        addScaledBox(chassis, 0.06, 0.2, 0.24, fx, 0.38, l * 0.51, vehTrimDarkMat, { edges: null });
      }
      for (const sx of [-w * 0.55, w * 0.55]) {
        addScaledBox(chassis, 0.2, 0.11, 0.15, sx, 0.98, -l * 0.06, bodyMat, { edges: null });
      }
      const underglow = new THREE.Mesh(
        unitPlaneGeo,
        v.faction === 'order' ? vehUnderglowBlueMat : vehUnderglowRedMat
      );
      underglow.rotation.x = -Math.PI / 2;
      underglow.scale.set(w * 1.4, l * 1.15, 1);
      underglow.position.set(0, 0.042, 0);
      chassis.add(underglow);
      for (const sx of [-0.52, 0.52]) {
        addScaledBox(chassis, 0.22, 0.16, 0.22, sx, 0.4, l * 0.52, vehChromeMat, { edges: null });
        const flameGrp = new THREE.Group();
        const outerFl = new THREE.Mesh(nosFlameGeo, nosFlameMat);
        const innerFl = new THREE.Mesh(nosCoreGeo, nosCoreMat);
        innerFl.position.z = -0.22;
        flameGrp.add(outerFl, innerFl);
        flameGrp.position.set(sx, 0.4, l * 0.54 + 0.72);
        flameGrp.visible = false;
        chassis.add(flameGrp);
        nosFlames.push(flameGrp);
      }
    } else if (isCiv) {
      // 3. Varied Normie Commuter Traffic Silhouettes (Sedan / SUV / Van)
      const civStyle = idHash % 3;
      // Front & rear dark bumpers
      addScaledBox(chassis, w * 1.02, 0.2, 0.2, 0, 0.42, -l * 0.48, vehTrimDarkMat, { edges: null });
      addScaledBox(chassis, w * 1.02, 0.2, 0.2, 0, 0.42, l * 0.48, vehTrimDarkMat, { edges: null });

      if (civStyle === 0) {
        // Commuter Sedan
        addScaledBox(chassis, w, 0.56, l * 0.94, 0, 0.62, 0, bodyMat);
        addScaledBox(chassis, w * 0.86, 0.48, l * 0.46, 0, 1.12, 0.08, windshieldMat, { edges: null });
        addScaledBox(chassis, w * 0.82, 0.1, l * 0.36, 0, 1.38, 0.08, bodyMat, { edges: null });
      } else if (civStyle === 1) {
        // Compact Urban SUV with roof rails
        addScaledBox(chassis, w, 0.68, l * 0.94, 0, 0.68, 0, bodyMat);
        addScaledBox(chassis, w * 0.88, 0.56, l * 0.62, 0, 1.26, 0.24, windshieldMat, { edges: null });
        addScaledBox(chassis, w * 0.86, 0.12, l * 0.56, 0, 1.56, 0.24, bodyMat, { edges: null });
        for (const rx of [-w * 0.36, w * 0.36]) {
          addScaledBox(chassis, 0.07, 0.07, l * 0.5, rx, 1.65, 0.24, vehTrimDarkMat, { edges: null });
        }
      } else {
        // Boxy Normie Delivery/Commuter Van
        addScaledBox(chassis, w, 0.78, l * 0.94, 0, 0.74, 0, bodyMat);
        addScaledBox(chassis, w * 0.92, 0.52, l * 0.78, 0, 1.34, 0.08, windshieldMat, { edges: null });
        addScaledBox(chassis, w * 0.92, 0.2, l * 0.78, 0, 1.64, 0.08, vehCabMat, { edges: null });
      }

      // Warm front headlights & bright red rear taillights (high visibility at speed!)
      for (const sx of [-w * 0.34, w * 0.34]) {
        addScaledBox(chassis, 0.36, 0.18, 0.1, sx, 0.68, -l * 0.48, vehHeadlightMat, {
          edges: null,
          cast: false,
        });
        addScaledBox(chassis, 0.4, 0.2, 0.1, sx, 0.7, l * 0.48, taillightMat, {
          edges: null,
          cast: false,
        });
      }
    } else {
      // 2. Aggressive Enforcer Police Interceptor Cruiser
      sirenLeft = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xef4444,
        emissiveIntensity: 2.4,
        roughness: 0.15,
      });
      sirenRight = new THREE.MeshStandardMaterial({
        color: 0x3b82f6,
        emissive: 0x38bdf8,
        emissiveIntensity: 2.4,
        roughness: 0.15,
      });
      ownedVehicleMats.push(sirenLeft, sirenRight);
      populatePoliceInterceptor(chassis, w, l, bodyMat, sirenLeft, sirenRight, taillightMat, true);

      // Extra-bright roof command stripe & beacon shown when an Enforcer human player drives this Interceptor!
      playerInterceptorBadge = new THREE.Group();
      addScaledBox(playerInterceptorBadge, 0.26, 0.06, l * 0.32, 0, 1.44, 0.1, playerInterceptorRoofMat, {
        edges: null,
        cast: false,
      });
      addScaledBox(playerInterceptorBadge, 1.32, 0.09, 0.16, 0, 1.66, 0.06, playerInterceptorRoofMat, {
        edges: null,
        cast: false,
      });
      playerInterceptorBadge.visible = false;
      chassis.add(playerInterceptorBadge);
    }

    vehicleGroup.add(g);
    entry = {
      root: g,
      chassis,
      frontWheelPivots,
      wheelSpinners,
      wheelSpinAngle: 0,
      nosFlames,
      damageFxGroup,
      damageSmokes,
      damageSparks,
      playerInterceptorBadge,
      bodyMat,
      taillightMat,
      baseColor,
      sirenLeft,
      sirenRight,
      ownedVehicleMats,
    };
    vehicleMeshes.set(v.id, entry);
    return entry;
  };

  // Scratch colors for smooth alarm ceiling light strobe modulation (zero per-frame allocations)
  const baseInteriorLightColor = new THREE.Color(atmosphere.interiorLightColor);
  const alarmStrobeRed = new THREE.Color(0xef4444);
  let lastUpdateTime = 0;

  const update = (snapshot: MatchSnapshot, hoveredDoorId: string | null, time: number): void => {
    const dt = lastUpdateTime > 0 ? Math.min(0.05, Math.max(0.001, time - lastUpdateTime)) : 0.016;
    lastUpdateTime = time;
    const blackout = snapshot.blackoutTimer > 0;
    const alarmActive = snapshot.objective.alarmTriggered && !snapshot.objective.extracted;
    const graphicsRig = scene.userData?.graphicsRig as GraphicsSceneRig | undefined;
    const isLowQuality = graphicsRig?.getQuality() === 'low';

    // Pulse CQB Extraction directional floor chevrons (subtle normally, bright when bag grabbed / alarm!)
    const carryingOrAlarm = Boolean(snapshot.objective.carrierId) || alarmActive;
    extractChevronMat.opacity = snapshot.chase.active
      ? 0
      : carryingOrAlarm
        ? 0.55 + 0.35 * Math.sin(time * 6.5)
        : 0.22 + 0.12 * Math.sin(time * 2.8);
    for (let i = 0; i < extractGuideChevrons.length; i++) {
      const wave = 0.72 + 0.18 * Math.sin(time * 6.0 - i * 0.9);
      extractGuideChevrons[i].scale.set(wave, 0.08, wave);
    }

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
      graphicsRig.setAlarm(alarmActive && !snapshot.chase.active);
      graphicsRig.setFocusTarget(focusX, focusZ);
    } else if (fallbackAmbient && fallbackSun) {
      fallbackAmbient.intensity = blackout ? 0.16 : 0.72;
      fallbackSun.intensity = blackout ? 0.18 : 0.95;
    }

    // Exterior streetlamp fill lights stay lit during alarm (disabled on 'low' quality & during chase)
    const extIntensity =
      isLowQuality || snapshot.chase.active
        ? 0
        : blackout
          ? extLightBaseIntensity * 0.25
          : extLightBaseIntensity;
    for (const pl of exteriorFillLights) {
      pl.intensity = extIntensity;
    }

    // Update volumetric shaft visibility (disabled on 'low' & during blackout) + animated dust shimmer
    volumetricDecoGroup.visible = !isLowQuality && !blackout && !snapshot.chase.active;
    if (volumetricDecoGroup.visible) {
      streetLampConeMat.uniforms['uTime'].value = time;
      skylightBeamMat.uniforms['uTime'].value = time;
      interiorBeamMat.uniforms['uTime'].value = time;
      const intCol = interiorBeamMat.uniforms['uColor'].value as THREE.Color;
      if (alarmActive) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 9.0);
        intCol.copy(baseInteriorLightColor).lerp(alarmStrobeRed, 0.75 + pulse * 0.25);
        interiorBeamMat.uniforms['uOpacity'].value = 0.08 + pulse * 0.12;
      } else {
        intCol.copy(baseInteriorLightColor);
        interiorBeamMat.uniforms['uOpacity'].value = 0.085;
      }
    }

    // Interior ceiling light bars shift into pulsing crimson emergency strobes on Alarm!
    if (blackout) {
      interiorLightBarMat.color.setHex(0x1e293b);
      interiorLightBarMat.emissive.setHex(0x000000);
      interiorLightBarMat.emissiveIntensity = 0;
    } else if (alarmActive) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 9.0);
      interiorLightBarMat.color.copy(baseInteriorLightColor).lerp(alarmStrobeRed, 0.7 + pulse * 0.3);
      interiorLightBarMat.emissive.copy(alarmStrobeRed);
      interiorLightBarMat.emissiveIntensity = 0.6 + pulse * 2.1;
    } else {
      interiorLightBarMat.color.copy(baseInteriorLightColor);
      interiorLightBarMat.emissive.copy(baseInteriorLightColor);
      interiorLightBarMat.emissiveIntensity = atmosphere.id === 'neon_night' ? 1.7 : 1.3;
    }

    // Pulse extraction zone emissive borders & expanding floor halo rings
    const urgency = alarmActive || snapshot.getawayEvent?.triggered ? 6.5 : 3.2;
    extractionGlowMat.emissiveIntensity = 1.25 + Math.sin(time * urgency) * 0.55;
    const ezCycle = (time * (urgency * 0.16)) % 1;
    const ezScale = 0.78 + ezCycle * 0.42;
    extractionPulseMat.opacity = (1 - ezCycle) * 0.68;
    ezPulseRing.scale.set(ezScale, ezScale, 1);
    hwyPulseRing.scale.set(ezScale, ezScale, 1);

    // Soft Breachable Walls, Destructible Glass & Breakable Cover sync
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
    for (const [id, grp] of glassMeshes.entries()) {
      grp.visible = !breachedSet.has(id);
    }
    const colliderDmgMap = snapshot.colliderDamage;
    for (const [id, dc] of destructibleCoverMeshes.entries()) {
      const intact = !breachedSet.has(id);
      dc.group.visible = intact;
      const dmg = colliderDmgMap?.[id];
      if (intact && dmg && dmg.maxHp > 0) {
        const ratio = Math.max(0.15, Math.min(1, dmg.hp / dmg.maxHp));
        dc.mat.color.setHex(dc.baseColor).multiplyScalar(0.45 + 0.55 * ratio);
        dc.mat.emissive.setHex(ratio < 0.65 ? 0x451a03 : 0x000000);
        dc.mat.emissiveIntensity = ratio < 0.65 ? (1 - ratio) * 0.55 : 0;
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
      const sx = chopperState?.active
        ? chopperState.spotlightTarget.x
        : snapshot.chase.spotlightPos.x;
      const sz = chopperState?.active
        ? chopperState.spotlightTarget.z
        : snapshot.chase.spotlightPos.z;
      chopperSpotRing.position.set(sx, 0.06, sz);
      chopperBeam.position.set(sx, 7.5, sz);
      chopperLight.position.set(sx, 14, sz);
      const isIntercept = snapshot.chase.sequenceBeat === 'CHOPPER_INTERCEPT' || chopperVisible;
      chopperLight.intensity = isLowQuality ? 0 : isIntercept ? 7.5 : 4.2;
      chopperBeamMat.uniforms['uOpacity'].value = isIntercept ? 0.34 : 0.2;
      chopperBeamMat.uniforms['uTime'].value = time;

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
        for (const sx of [-r.width * 0.45, r.width * 0.45]) {
          const rail = addScaledBox(
            rg,
            0.24,
            0.26,
            slopeLen,
            sx,
            r.height * 0.5 + 0.08,
            0,
            rampChevronMat,
            { edges: null, cast: false }
          );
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

    // Sync Glowing Cyan Chevron Nitro Boost Strips (`snapshot.chase.boostPads`)
    boostPadChevronMat.emissiveIntensity = 1.9 + Math.sin(time * 7.5) * 0.55;
    const activeBoostPads = snapshot.chase.boostPads ?? [];
    for (const bp of activeBoostPads) {
      let bpg = boostPadMeshes.get(bp.id);
      if (!bpg) {
        bpg = new THREE.Group();
        addScaledBox(bpg, bp.width, 0.05, bp.length, 0, 0.025, 0, boostPadBaseMat, {
          edges: null,
          cast: false,
          receive: false,
        });
        for (const cz of [-bp.length * 0.28, 0, bp.length * 0.28]) {
          const leftWing = addScaledBox(
            bpg,
            bp.width * 0.42,
            0.06,
            0.42,
            -bp.width * 0.16,
            0.055,
            cz + 0.22,
            boostPadChevronMat,
            { edges: null, cast: false, receive: false }
          );
          leftWing.rotation.y = 0.48;
          const rightWing = addScaledBox(
            bpg,
            bp.width * 0.42,
            0.06,
            0.42,
            bp.width * 0.16,
            0.055,
            cz + 0.22,
            boostPadChevronMat,
            { edges: null, cast: false, receive: false }
          );
          rightWing.rotation.y = -0.48;
        }
        for (const sx of [-bp.width * 0.48, bp.width * 0.48]) {
          addScaledBox(bpg, 0.14, 0.08, bp.length, sx, 0.045, 0, boostPadChevronMat, {
            edges: null,
            cast: false,
            receive: false,
          });
        }
        bpg.position.set(bp.x, 0, bp.z);
        bpg.rotation.y = -getHighwayTangentYaw(bp.z);
        boostPadGroup.add(bpg);
        boostPadMeshes.set(bp.id, bpg);
      }
      bpg.visible = snapshot.chase.active;
    }

    // Sync Heat 3+ Police Roadblocks & Spike Lanes (`snapshot.chase.roadblocks`)
    const activeRoadblocks = snapshot.chase.roadblocks ?? [];
    for (const rbEntry of activeRoadblocks) {
      let rbv = roadblockVisuals.get(rbEntry.id);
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
        for (const cr of [rbEntry.leftCruiser, rbEntry.rightCruiser]) {
          const cg = new THREE.Group();
          cg.position.set(cr.x, 0, cr.z);
          cg.rotation.y = cr.yaw;
          populatePoliceInterceptor(cg, 2.1, 4.5, rbCruiserMat, sirenL, sirenR, vehTaillightMat, false);
          for (const sx of [-1.02, 1.02]) {
            for (const sz of [-1.38, 1.38]) {
              const wh = createWheelAssembly();
              wh.steerPivot.position.set(sx, 0.36, sz);
              cg.add(wh.steerPivot);
            }
          }
          grp.add(cg);
        }
        // Bright glowing green floor chevron lane guide right through the passable roadblock gap!
        const gapCx = (rbEntry.gapMinX + rbEntry.gapMaxX) * 0.5;
        const gapW = Math.max(2.2, rbEntry.gapMaxX - rbEntry.gapMinX - 0.8);
        for (const dz of [24, 15, 6, -4]) {
          const chev = new THREE.Mesh(guideChevronGeo, gapGuideMat);
          chev.scale.set(Math.min(2.6, gapW * 0.42), 0.1, 2.2);
          chev.position.set(gapCx, 0.055, rbEntry.z + dz);
          grp.add(chev);
        }
        // Glowing green side lane edge strips framing the safe passable gap
        for (const gx of [rbEntry.gapMinX + 0.25, rbEntry.gapMaxX - 0.25]) {
          addScaledBox(grp, 0.22, 0.06, 28, gx, 0.04, rbEntry.z + 10, extractionGlowMat, {
            edges: null,
            cast: false,
            receive: false,
          });
        }
        const sl = rbEntry.spikeLane;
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
        roadblockVisuals.set(rbEntry.id, rbv);
      }
      rbv.group.visible = snapshot.chase.active && rbEntry.active;
      rbv.spikeMesh.visible = snapshot.chase.active && rbEntry.active && !rbEntry.spikeLane.triggered;
      if (rbv.group.visible) {
        const phase = Math.sin(time * 18) > 0;
        rbv.sirenL.emissiveIntensity = phase ? 2.5 : 0.1;
        rbv.sirenR.emissiveIntensity = phase ? 0.1 : 2.5;
      }
    }

    // Sync Enforcer Security Cameras (bolder housings + 3D volumetric scan cones) & Laser Tripwires
    for (const cam of snapshot.securityCameras) {
      let cm = camMeshes.get(cam.id);
      if (!cm) {
        const g = new THREE.Group();
        addScaledBox(g, 0.44, 0.3, 0.58, 0, 0, 0, camHousingMat, { edges: null });
        addScaledBox(g, 0.22, 0.2, 0.1, 0, 0, -0.32, camLensMat, { edges: null, cast: false });
        const coneMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.14,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        const cone = new THREE.Mesh(camConeGeo, coneMat);
        cone.position.y = -cam.position.y + 0.04;
        g.add(cone);

        // 3D Fresnel Volumetric Camera Scan Cone extending forward along -Z
        const volConeMat = trackMat(createVolumetricConeMaterial(0x38bdf8, 0.24));
        const volCone = new THREE.Mesh(camVolConeGeo, volConeMat);
        volCone.position.set(0, -0.45, -3.55);
        volCone.rotation.x = 0.18;
        g.add(volCone);

        g.position.set(cam.position.x, cam.position.y, cam.position.z);
        defenseGroup.add(g);
        cm = { root: g, coneMat, volConeMat };
        camMeshes.set(cam.id, cm);
      }
      cm.root.visible = cam.alive && !snapshot.chase.active;
      cm.root.rotation.y = cam.yaw;
      const detectProg =
        (cam as typeof cam & { detectProgress?: number }).detectProgress ??
        cam.alertProgress / 100;
      const scanHex =
        detectProg >= 0.72 ? 0xef4444 : detectProg > 0.04 ? 0xf59e0b : 0x38bdf8;
      cm.coneMat.color.setHex(scanHex);
      cm.coneMat.opacity = detectProg >= 0.72 ? 0.34 : detectProg > 0.04 ? 0.24 : 0.13;
      (cm.volConeMat.uniforms['uColor'].value as THREE.Color).setHex(scanHex);
      cm.volConeMat.uniforms['uOpacity'].value =
        detectProg >= 0.72 ? 0.42 : detectProg > 0.04 ? 0.32 : 0.2;
      cm.volConeMat.uniforms['uTime'].value = time;
    }

    for (const laser of snapshot.laserTripwires) {
      let lm = laserMeshes.get(laser.id);
      if (!lm) {
        const grp = new THREE.Group();
        const dx = laser.end.x - laser.start.x;
        const dz = laser.end.z - laser.start.z;
        const len = Math.hypot(dx, dz);
        const midX = (laser.start.x + laser.end.x) / 2;
        const midZ = (laser.start.z + laser.end.z) / 2;
        const yaw = Math.atan2(dx, dz);

        // Glowing red tripwire beam at crouch/slide-under height (0.95m)
        const beam = addScaledBox(grp, 0.042, 0.042, len, midX, laser.y, midZ, laserMat, {
          edges: null,
          cast: false,
          receive: false,
        });
        beam.rotation.y = yaw;

        // Twin bold shootable/disarmable wall-mounted Laser Emitter Boxes with bright glowing red lenses
        for (const pt of [laser.start, laser.end]) {
          addScaledBox(grp, 0.26, 0.3, 0.26, pt.x, laser.y, pt.z, camHousingMat, { edges: null });
          addScaledBox(grp, 0.3, 0.13, 0.3, pt.x, laser.y, pt.z, camLensMat, {
            edges: null,
            cast: false,
          });
        }

        // Subtle cyan floor clearance guide directly beneath beam (signals crouch/slide-under gap!)
        const floorCue = addScaledBox(grp, 0.08, 0.02, Math.max(0.4, len - 0.3), midX, 0.025, midZ, laserFloorClearanceMat, {
          edges: null,
          cast: false,
          receive: false,
        });
        floorCue.rotation.y = yaw;

        defenseGroup.add(grp);
        lm = grp;
        laserMeshes.set(laser.id, lm);
      }
      lm.visible = laser.active && !snapshot.chase.active;
    }

    // Sync Interactive Security Breaker Box (`snapshot.breakerBox`)
    const breaker = (
      snapshot as MatchSnapshot & {
        breakerBox?: { position: { x: number; y: number; z: number }; disabled: boolean; cooldown: number };
      }
    ).breakerBox;
    breakerGroup.visible = Boolean(breaker && !snapshot.chase.active);
    if (breaker && breakerGroup.visible) {
      breakerGroup.position.set(breaker.position.x, breaker.position.y, breaker.position.z);
      if (breaker.disabled) {
        breakerLedMat.color.setHex(0x1f2937);
        breakerLedMat.emissive.setHex(0x000000);
        breakerLedMat.emissiveIntensity = 0;
        for (let i = 0; i < breakerSparks.length; i++) {
          const sp = breakerSparks[i];
          sp.visible = Math.sin(time * 26 + i * 2.9) > 0.45;
          if (sp.visible) {
            sp.position.set(
              Math.sin(time * 31 + i * 4) * 0.28,
              Math.cos(time * 23 + i * 3) * 0.32,
              0.18 + Math.abs(Math.sin(time * 19 + i)) * 0.14
            );
          }
        }
      } else {
        const pulse = 0.5 + 0.5 * Math.sin(time * 5.0);
        breakerLedMat.color.setHex(0xfacc15);
        breakerLedMat.emissive.setHex(0xf59e0b);
        breakerLedMat.emissiveIntensity = 1.6 + pulse * 1.1;
        for (const sp of breakerSparks) sp.visible = false;
      }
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

    // Sync dynamic pursuit vehicles (smooth wheel spin, planted roll, damage smoke/sparks & player Interceptor badge)
    const chaseExt = snapshot.chase as MatchSnapshot['chase'] & {
      playerVehicleId?: string;
      rearSmokes?: Array<{ x: number; y: number; z: number }>;
    };
    const activeVehIds = new Set<string>();
    for (const v of snapshot.chase.vehicles) {
      activeVehIds.add(v.id);
      const vm = ensureVehicleMesh(v);
      vm.root.visible = snapshot.chase.active;
      vm.root.position.set(v.position.x, v.position.y, v.position.z);
      vm.root.rotation.y = v.yaw;
      // Gentle, planted chassis roll & pitch (damped so turns feel weighty, never wobbly)
      const clampedRoll = Math.max(-0.14, Math.min(0.14, v.bodyRoll * 0.65));
      const clampedPitch = Math.max(-0.1, Math.min(0.1, v.bodyPitch * 0.6));
      vm.chassis.rotation.z = clampedRoll;
      vm.chassis.rotation.x = clampedPitch;

      // Steer front wheel pivots around Y & spin all 4 cylindrical wheels smoothly with v.speed
      vm.wheelSpinAngle -= (v.speed * dt) / 0.36;
      for (const fp of vm.frontWheelPivots) {
        fp.rotation.y = v.steerAngle;
      }
      for (const sp of vm.wheelSpinners) {
        sp.rotation.x = vm.wheelSpinAngle;
      }

      // Differentiate player-driven Enforcer Interceptor cleanly
      if (vm.playerInterceptorBadge) {
        vm.playerInterceptorBadge.visible = Boolean(
          chaseExt.playerVehicleId && v.id === chaseExt.playerVehicleId && v.alive
        );
      }

      // Visible dark engine smoke & flickering hood sparks when any vehicle drops below 45% HP!
      const damagedOrWrecked = !v.alive || v.health < v.maxHealth * 0.45;
      vm.damageFxGroup.visible = snapshot.chase.active && damagedOrWrecked;
      if (vm.damageFxGroup.visible) {
        for (let i = 0; i < vm.damageSmokes.length; i++) {
          const cycle = (time * 1.65 + i / vm.damageSmokes.length) % 1;
          const sp = vm.damageSmokes[i];
          sp.position.set(
            Math.sin(time * 4 + i * 2.1) * 0.24,
            cycle * 1.75,
            cycle * 0.9
          );
          const sc = 0.55 + cycle * 1.45;
          sp.scale.set(sc, sc, 1);
        }
        for (let i = 0; i < vm.damageSparks.length; i++) {
          const spark = vm.damageSparks[i];
          spark.visible = v.alive && Math.sin(time * 28 + i * 3.7) > 0.35;
          if (spark.visible) {
            spark.position.set(
              Math.sin(time * 34 + i * 5) * 0.42,
              0.15 + Math.abs(Math.cos(time * 26 + i)) * 0.45,
              Math.cos(time * 29 + i * 2) * 0.28
            );
          }
        }
      }

      // Flare brake lightbar brightly when drifting or braking
      const brakingOrDrifting = v.drifting || v.bodyPitch < -0.025;
      vm.taillightMat.emissiveIntensity = !v.alive ? 0 : brakingOrDrifting ? 3.4 : 1.75;

      // Twin layered cyan/amber NOS exhaust flame cones
      for (const fl of vm.nosFlames) {
        fl.visible = v.boosting && v.alive;
        if (fl.visible) {
          const pulse = 0.88 + Math.sin(time * 42) * 0.28;
          fl.scale.set(1.0 + Math.sin(time * 30) * 0.08, 1.0, pulse);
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
        vm.sirenLeft.emissiveIntensity = activeSiren && phase ? 2.6 : 0;
        vm.sirenRight.color.setHex(activeSiren && !phase ? 0x38bdf8 : 0x1e293b);
        vm.sirenRight.emissive.setHex(activeSiren && !phase ? 0x38bdf8 : 0x000000);
        vm.sirenRight.emissiveIntensity = activeSiren && !phase ? 2.6 : 0;
      }
    }
    for (const [id, vm] of vehicleMeshes.entries()) {
      if (!activeVehIds.has(id)) {
        vehicleGroup.remove(vm.root);
        for (const mt of vm.ownedVehicleMats) mt.dispose();
        vehicleMeshes.delete(id);
      }
    }

    // Sync billowing Getaway Rear Smoke Screen countermeasure clouds (`chase.rearSmokes`)
    const rearSmokes = snapshot.chase.active ? (chaseExt.rearSmokes ?? []) : [];
    for (let i = 0; i < rearSmokes.length; i++) {
      const pos = rearSmokes[i];
      const cl = getRearSmokeCluster(i);
      cl.group.visible = true;
      cl.group.position.set(pos.x, Math.max(0.4, pos.y), pos.z);
      for (let j = 0; j < cl.sprites.length; j++) {
        const sp = cl.sprites[j];
        const ang = (j / cl.sprites.length) * Math.PI * 2 + time * 0.7;
        const rad = j === 0 ? 0.25 : 1.45;
        sp.position.set(
          Math.cos(ang) * rad,
          0.95 + (j % 2) * 0.65 + Math.sin(time * 2.2 + j) * 0.2,
          Math.sin(ang) * rad
        );
        const sc = (j === 0 ? 4.4 : 3.6) + Math.sin(time * 1.8 + j) * 0.4;
        sp.scale.set(sc, sc, 1);
      }
    }
    for (let i = rearSmokes.length; i < rearSmokePool.length; i++) {
      rearSmokePool[i].group.visible = false;
    }

    // Update doors swing & bright 3D LOS aim/hover highlight (cyan/amber glowing frame trim + stack markers)
    for (const d of snapshot.doors) {
      const vis = doorVisuals.get(d.id);
      if (!vis) continue;
      vis.pivot.rotation.y = computeDoorPivotAngle(d);
      const dExt = d as DoorState & { doorMaterial?: 'glass' | 'wood' | 'metal'; hp?: number };
      vis.panel.visible = !(dExt.doorMaterial === 'glass' && dExt.hp !== undefined && dExt.hp <= 0);

      const isAimed = snapshot.aimedDoorId === d.id;
      const isHovered = hoveredDoorId === d.id;
      const highlighted = isHovered || isAimed;
      vis.stackMarkers.visible = highlighted;

      const mat = vis.panel.material as THREE.MeshStandardMaterial;
      if (highlighted) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 8.5);
        mat.emissive.setHex(isAimed ? 0xf59e0b : 0xea580c);
        mat.emissiveIntensity = 0.62 + pulse * 0.38;
      } else {
        mat.emissive.setHex(d.breached ? 0x431407 : 0x000000);
        mat.emissiveIntensity = d.breached ? 0.2 : 0;
      }

      const extra = doorHighlightExtras.get(d.id);
      if (extra) {
        if (highlighted) {
          const pulse = 0.5 + 0.5 * Math.sin(time * 9.0);
          const accentHex = isAimed ? 0x38bdf8 : 0xfb923c;
          extra.trimMat.color.setHex(accentHex);
          extra.trimMat.emissive.setHex(accentHex);
          extra.trimMat.emissiveIntensity = 1.9 + pulse * 0.95;
          extra.stackRingMat.color.setHex(accentHex);
          extra.stackRingMat.opacity = 0.72 + pulse * 0.26;
          extra.stackPegMat.color.setHex(accentHex);
          extra.stackPegMat.opacity = 0.38 + pulse * 0.34;
        } else {
          extra.trimMat.color.setHex(0xf97316);
          extra.trimMat.emissive.setHex(0xf97316);
          extra.trimMat.emissiveIntensity = 0.75;
        }
      }
    }

    // Hide ground Vault Bag while carried (unitRenderer renders carrier backpack)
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
    if (alarmActive && !isLowQuality) {
      alarmLight.intensity = 4.5 + Math.sin(time * 9.0) * 3.8;
    } else {
      alarmLight.intensity = 0;
    }

    // Sync 3D Captain Order Beacons targeting the local player (non-intrusive golden-cyan chevron pillar + ring)
    const activeOrders = !snapshot.chase.active
      ? (snapshot.captainOrders ?? []).filter(
          (o) => o.targetUnitId === snapshot.commanderId && o.status !== 'declined'
        )
      : [];
    for (let i = 0; i < activeOrders.length; i++) {
      const order = activeOrders[i];
      const b = getCaptainBeacon(i);
      const doorTarget = order.doorId
        ? snapshot.doors.find((d) => d.id === order.doorId)
        : undefined;
      const bx = doorTarget ? doorTarget.centerPos.x : order.position.x;
      const bz = doorTarget ? doorTarget.centerPos.z : order.position.z;

      b.root.visible = true;
      b.root.position.set(bx, 0, bz);

      const isRoger = order.status === 'roger';
      const primaryHex = isRoger ? 0x4ade80 : 0xfacc15;
      const accentHex = isRoger ? 0x22c55e : 0x38bdf8;

      const innerPulse = 1 + Math.sin(time * 5.2) * 0.14;
      b.innerRing.scale.set(innerPulse, innerPulse, 1);
      b.innerRingMat.color.setHex(primaryHex);

      const wave = (time * 0.95 + i * 0.3) % 1;
      const outerScale = 0.85 + wave * 1.25;
      b.pulseRing.scale.set(outerScale, outerScale, 1);
      b.pulseRingMat.color.setHex(accentHex);
      b.pulseRingMat.opacity = (1 - wave) * 0.72;

      b.pillarMat.color.setHex(accentHex);
      b.pillarMat.opacity = 0.22 + 0.12 * Math.sin(time * 5.0);

      b.chevron.position.y = 2.15 + Math.sin(time * 4.4) * 0.2;
      b.chevron.rotation.y = time * 2.1;
      b.chevronMat.color.setHex(primaryHex);
      b.chevronMat.emissive.setHex(primaryHex);
      b.chevronMat.emissiveIntensity = 1.9 + 0.55 * Math.sin(time * 6.0);
    }
    for (let i = activeOrders.length; i < captainBeaconPool.length; i++) {
      captainBeaconPool[i].root.visible = false;
    }

    // Sync 3D Tactical Ping Beacons (`snapshot.pings`: enemy=red, breach=amber, move=cyan)
    const activePings = snapshot.pings ?? [];
    for (let i = 0; i < activePings.length; i++) {
      const ping = activePings[i];
      const pb = getPingBeacon(i);
      pb.root.visible = true;
      pb.root.position.set(ping.position.x, Math.max(0, ping.position.y * 0.15), ping.position.z);

      const hex =
        ping.kind === 'enemy' ? 0xef4444 : ping.kind === 'breach' ? 0xf59e0b : 0x38bdf8;
      const rem = Math.max(0, ping.duration - ping.age);
      const fade = rem < 1.2 ? rem / 1.2 : 1;

      pb.diamondMat.color.setHex(hex);
      pb.diamondMat.emissive.setHex(hex);
      pb.diamondMat.emissiveIntensity = (1.8 + 0.6 * Math.sin(time * 8 + i)) * fade;
      pb.diamondMat.opacity = fade;
      pb.diamond.position.y = 1.65 + Math.sin(time * 5.2 + i) * 0.14;
      pb.diamond.rotation.y = time * 2.6 + i;

      pb.stemMat.color.setHex(hex);
      pb.stemMat.opacity = 0.52 * fade;

      const wave = (time * 1.15 + i * 0.25) % 1;
      const ringScale = 0.65 + wave * 1.35;
      pb.ring.scale.set(ringScale, ringScale, 1);
      pb.ringMat.color.setHex(hex);
      pb.ringMat.opacity = (1 - wave) * 0.85 * fade;
    }
    for (let i = activePings.length; i < pingBeaconPool.length; i++) {
      pingBeaconPool[i].root.visible = false;
    }

    // Sync 3D Recon Drone mesh when active in planning phase (`snapshot.reconState`)
    const recon = snapshot.reconState;
    const showDrone = Boolean(recon?.active && recon.mode === 'drone' && !snapshot.chase.active);
    reconDroneGroup.visible = showDrone;
    if (showDrone && recon) {
      reconDroneGroup.position.set(recon.dronePos.x, 0, recon.dronePos.z);
      reconDroneGroup.rotation.y = recon.droneYaw;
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
    rampMeshes.clear();
    roadblockVisuals.clear();
    doorHighlightExtras.clear();
    captainBeaconPool.length = 0;
    pingBeaconPool.length = 0;
    rearSmokePool.length = 0;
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
