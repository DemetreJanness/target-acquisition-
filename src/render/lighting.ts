import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import type { LocationArchetype } from '../sim/types';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface GraphicsAdvancedOptions {
  resolutionScale?: number;
  shadowQuality?: 'off' | 'medium' | 'high';
  bloomEnabled?: boolean;
  volumetricsEnabled?: boolean;
  antiAliasing?: 'off' | 'fxaa' | 'smaa';
  brightness?: number;
}

export type AtmosphereId = 'dusk_metro' | 'overcast_dawn' | 'neon_night' | 'high_noon';

export interface AtmospherePreset {
  id: AtmosphereId;
  label: string;
  keyColor: number;
  keyIntensity: number;
  keyOffset: [number, number, number];
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  rimColor: number;
  rimIntensity: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  exposure: number;
  skyZenith: number;
  skyMid: number;
  skyHorizon: number;
  skyGlow: number;
  skyGround: number;
  skylineColor: number;
  exteriorLampColor: number;
  interiorLightColor: number;
  trimAccentColor: number;
  windowGlowColor: number;
}

const ATMOSPHERE_PRESETS: Record<AtmosphereId, AtmospherePreset> = {
  // Bank, Penthouse, Embassy, Office — indigo-amber twilight, warm golden low-angle sun, cool cyan skylight fill
  dusk_metro: {
    id: 'dusk_metro',
    label: 'DUSK METRO',
    keyColor: 0xffd296,
    keyIntensity: 2.15,
    keyOffset: [28, 25, 22],
    hemiSkyColor: 0x93c5fd,
    hemiGroundColor: 0x1e293b,
    hemiIntensity: 0.88,
    rimColor: 0x38bdf8,
    rimIntensity: 0.42,
    fogColor: 0x151e34,
    fogNear: 70,
    fogFar: 270,
    exposure: 1.07,
    skyZenith: 0x090f24,
    skyMid: 0x1d2b52,
    skyHorizon: 0x6b4c5e,
    skyGlow: 0xf59e0b,
    skyGround: 0x0c1324,
    skylineColor: 0x0a1020,
    exteriorLampColor: 0xfde68a,
    interiorLightColor: 0xe0f2fe,
    trimAccentColor: 0x38bdf8,
    windowGlowColor: 0xfbbf24,
  },
  // Warehouse, Cargo, Shipyard, Hangar — cool slate-blue overcast dawn, silver-white sun, warm industrial yard floodlights
  overcast_dawn: {
    id: 'overcast_dawn',
    label: 'OVERCAST DAWN',
    keyColor: 0xe2ecfa,
    keyIntensity: 1.9,
    keyOffset: [20, 34, 24],
    hemiSkyColor: 0xb8cde4,
    hemiGroundColor: 0x263142,
    hemiIntensity: 1.02,
    rimColor: 0x93c5fd,
    rimIntensity: 0.34,
    fogColor: 0x1d283a,
    fogNear: 68,
    fogFar: 245,
    exposure: 1.05,
    skyZenith: 0x172438,
    skyMid: 0x2d415c,
    skyHorizon: 0x5d728a,
    skyGlow: 0x94b8d8,
    skyGround: 0x111827,
    skylineColor: 0x101827,
    exteriorLampColor: 0xfbbf24,
    interiorLightColor: 0xf1f5f9,
    trimAccentColor: 0xf59e0b,
    windowGlowColor: 0xf59e0b,
  },
  // Club, Casino, Lab, Subway — midnight sky, crisp moonlight key, high-contrast interior & neon trim strips
  neon_night: {
    id: 'neon_night',
    label: 'NEON NIGHT OPS',
    keyColor: 0xb8d4ff,
    keyIntensity: 1.78,
    keyOffset: [-22, 34, 18],
    hemiSkyColor: 0x6d98d8,
    hemiGroundColor: 0x131b2c,
    hemiIntensity: 0.78,
    rimColor: 0x818cf8,
    rimIntensity: 0.48,
    fogColor: 0x090e1d,
    fogNear: 66,
    fogFar: 255,
    exposure: 1.08,
    skyZenith: 0x030712,
    skyMid: 0x0c1630,
    skyHorizon: 0x1e2c54,
    skyGlow: 0x6366f1,
    skyGround: 0x050814,
    skylineColor: 0x060a16,
    exteriorLampColor: 0x67e8f9,
    interiorLightColor: 0xcffafe,
    trimAccentColor: 0x22d3ee,
    windowGlowColor: 0x38bdf8,
  },
  // Motel, Mansion, Compound, Resort — bright high-noon sun, crisp shadows, subtle warm haze
  high_noon: {
    id: 'high_noon',
    label: 'HIGH-NOON SUN',
    keyColor: 0xfff8eb,
    keyIntensity: 2.35,
    keyOffset: [16, 46, 14],
    hemiSkyColor: 0xdbeafe,
    hemiGroundColor: 0x334155,
    hemiIntensity: 1.05,
    rimColor: 0xfde68a,
    rimIntensity: 0.28,
    fogColor: 0x28384d,
    fogNear: 78,
    fogFar: 295,
    exposure: 1.04,
    skyZenith: 0x153564,
    skyMid: 0x2f6099,
    skyHorizon: 0x89aac7,
    skyGlow: 0xfef3c7,
    skyGround: 0x1b2638,
    skylineColor: 0x17253a,
    exteriorLampColor: 0xfef08a,
    interiorLightColor: 0xffffff,
    trimAccentColor: 0xfb923c,
    windowGlowColor: 0x7dd3fc,
  },
};

// Curated seed-to-atmosphere overrides for the 25-map MAP_CATALOG
const SEED_ATMOSPHERE_MAP: Record<number, AtmosphereId> = {
  // Dusk Metro / Twilight (Bank, Penthouse, Embassy, Courthouse, Gallery, Exchange)
  404: 'dusk_metro', // VAULT BANK
  207: 'dusk_metro', // PENTHOUSE SUITE
  777: 'dusk_metro', // FINANCIAL EXCHANGE
  121: 'dusk_metro', // ART GALLERY
  188: 'dusk_metro', // EMBASSY COMPOUND
  258: 'dusk_metro', // COURTHOUSE
  // Overcast Tactical Dawn (Warehouse, Cargo, Depot, Terminal, Train Yard, Cold Storage, Radio Tower)
  101: 'overcast_dawn', // DOCKSIDE WAREHOUSE
  215: 'overcast_dawn', // CARGO FREIGHTER
  229: 'overcast_dawn', // AIRPORT TERMINAL
  271: 'overcast_dawn', // ARMORED DEPOT
  303: 'overcast_dawn', // TRAIN YARD
  351: 'overcast_dawn', // RADIO TOWER
  389: 'overcast_dawn', // COLD STORAGE
  // Neon Night Ops (Nightclub, Casino, Lab, Subway, Data Center, Biotech, Black Site)
  108: 'neon_night', // SUBWAY CONCOURSE
  114: 'neon_night', // DATA CENTER
  135: 'neon_night', // NIGHTCLUB VIP
  162: 'neon_night', // UNDERGROUND LAB
  176: 'neon_night', // CASINO FLOOR
  286: 'neon_night', // BIOTECH VAULT
  368: 'neon_night', // BLACK SITE
  // High-Noon Sun (Motel, Villa, Mall, Precinct, Hospital)
  512: 'high_noon', // ROADSIDE MOTEL
  149: 'high_noon', // POLICE PRECINCT
  244: 'high_noon', // HOSPITAL WING
  319: 'high_noon', // LUXURY VILLA
  334: 'high_noon', // MALL ATRIUM
};

export function resolveAtmospherePreset(
  archetype: LocationArchetype,
  seed: number
): AtmospherePreset {
  const mapped = SEED_ATMOSPHERE_MAP[seed];
  if (mapped) return ATMOSPHERE_PRESETS[mapped];

  // Deterministic fallback for custom seeds weighted by archetype
  const hash = Math.abs(Math.imul(seed | 0, 2654435761)) >>> 0;
  switch (archetype) {
    case 'dockside_warehouse':
      return hash % 4 === 0 ? ATMOSPHERE_PRESETS.neon_night : ATMOSPHERE_PRESETS.overcast_dawn;
    case 'penthouse_suite':
      return hash % 3 === 0 ? ATMOSPHERE_PRESETS.neon_night : ATMOSPHERE_PRESETS.dusk_metro;
    case 'roadside_motel':
      return hash % 3 === 0 ? ATMOSPHERE_PRESETS.neon_night : ATMOSPHERE_PRESETS.high_noon;
    case 'vault_bank':
    default:
      return hash % 4 === 0 ? ATMOSPHERE_PRESETS.high_noon : ATMOSPHERE_PRESETS.dusk_metro;
  }
}

export interface GraphicsController {
  render(dt: number): void;
  setQuality(q: GraphicsQuality): void;
  applyOptions(opts: GraphicsAdvancedOptions): void;
  getQuality(): GraphicsQuality;
  setAtmosphere(archetype: LocationArchetype, seed: number): AtmospherePreset;
  resize(w: number, h: number): void;
  dispose(): void;
}

/**
 * Internal scene bridge attached to `scene.userData.graphicsRig` so worldBuilder
 * can select map-matched atmospheres, drive pulsing crimson emergency alarm lighting,
 * modulate blackout dimming, and track the shadow frustum along the 850m Hot Pursuit highway
 * without duplicating lights or requiring any edits to main.ts.
 */
export interface GraphicsSceneRig {
  setAtmosphere(archetype: LocationArchetype, seed: number): AtmospherePreset;
  setBlackout(active: boolean): void;
  setAlarm(active: boolean): void;
  setFocusTarget(x: number, z: number): void;
  getQuality(): GraphicsQuality;
}

const SHADOW_HALF_EXTENT = 28;
const BLACKOUT_HEMI_INTENSITY = 0.16;
const BLACKOUT_KEY_INTENSITY = 0.24;
const BLACKOUT_RIM_INTENSITY = 0.08;

/**
 * Custom GPU screen-space Volumetric Atmosphere & God-Ray Scattering ShaderPass.
 * Projects the key sun/moon light onto screen UV space and samples radial light shafts,
 * adding subtle atmospheric depth tint, cinematic vignette, and crisp contrast grading.
 */
const VolumetricAtmosphereShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.75) },
    uSunColor: { value: new THREE.Color(0xffd296) },
    uScatterStrength: { value: 0.22 },
    uVignetteStrength: { value: 0.24 },
    uSamples: { value: 8.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uSunScreenPos;
    uniform vec3 uSunColor;
    uniform float uScatterStrength;
    uniform float uVignetteStrength;
    uniform float uSamples;
    varying vec2 vUv;

    void main() {
      vec4 baseSample = texture2D(tDiffuse, vUv);
      vec3 col = baseSample.rgb;

      // GPU screen-space radial god-ray scattering toward key sun/moon screen position
      if (uScatterStrength > 0.002) {
        vec2 delta = (vUv - uSunScreenPos) * (0.48 / max(4.0, uSamples));
        vec2 sampleUv = vUv;
        float illuminationDecay = 1.0;
        vec3 rays = vec3(0.0);

        for (int i = 0; i < 12; i++) {
          if (float(i) >= uSamples) break;
          sampleUv -= delta;
          vec2 clampedUv = clamp(sampleUv, vec2(0.001), vec2(0.999));
          vec3 s = texture2D(tDiffuse, clampedUv).rgb;
          float lum = dot(s, vec3(0.2126, 0.7152, 0.0722));
          float brightMask = smoothstep(0.62, 1.35, lum);
          rays += s * brightMask * illuminationDecay;
          illuminationDecay *= 0.86;
        }
        rays /= max(4.0, uSamples);
        float sunDist = length(vUv - uSunScreenPos);
        float radialFalloff = exp(-sunDist * 1.45);
        col += rays * uSunColor * (uScatterStrength * (0.55 + 0.85 * radialFalloff));
      }

      // Subtle atmospheric cinematic vignette (preserves center tactical readability)
      vec2 centered = vUv - 0.5;
      float vig = 1.0 - dot(centered, centered) * uVignetteStrength;
      col *= clamp(vig, 0.72, 1.0);

      gl_FragColor = vec4(col, baseSample.a);
    }
  `,
};

/**
 * Configures renderer color pipeline (ACES Filmic tone mapping + sRGB output),
 * dynamic map-matched atmospheres, hemisphere fill + PCFSoft shadow-casting key light + rim light,
 * pulsing crimson alarm modulation, subtle distance fog, and quality-tiered post-processing:
 * - 'low'    : no post-processing, no shadows, no extra lights, fast direct renderer.render
 * - 'medium' : 1024 PCFSoft shadows + EffectComposer (gentle UnrealBloom + OutputPass + FXAA)
 * - 'high'   : 2048 PCFSoft shadows + EffectComposer (UnrealBloom + OutputPass + SMAA)
 */
export function setupGraphics(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  quality: GraphicsQuality = 'medium'
): GraphicsController {
  // 1. Color management & filmic tone mapping
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // Disable any fallback lights created by worldBuilder before setupGraphics ran
  scene.traverse((obj) => {
    if (obj.userData?.isFallbackLight) {
      obj.visible = false;
      if (obj instanceof THREE.Light) {
        obj.intensity = 0;
        obj.castShadow = false;
      }
    }
  });

  // 2. Scene lighting rig (attached to a dedicated group for clean disposal)
  const lightGroup = new THREE.Group();
  lightGroup.name = '__graphics_lighting_rig__';
  scene.add(lightGroup);

  let preset: AtmospherePreset = ATMOSPHERE_PRESETS.dusk_metro;
  const keyOffset = new THREE.Vector3(...preset.keyOffset);

  const hemiLight = new THREE.HemisphereLight(
    preset.hemiSkyColor,
    preset.hemiGroundColor,
    preset.hemiIntensity
  );
  lightGroup.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(preset.keyColor, preset.keyIntensity);
  keyLight.position.copy(keyOffset);
  keyLight.target.position.set(0, 0, 0);
  keyLight.shadow.camera.near = 4;
  keyLight.shadow.camera.far = 104;
  keyLight.shadow.camera.left = -SHADOW_HALF_EXTENT;
  keyLight.shadow.camera.right = SHADOW_HALF_EXTENT;
  keyLight.shadow.camera.top = SHADOW_HALF_EXTENT;
  keyLight.shadow.camera.bottom = -SHADOW_HALF_EXTENT;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.03;
  lightGroup.add(keyLight);
  lightGroup.add(keyLight.target);

  // Subtle cool/warm rim backlight so shaded walls & units keep strong silhouettes
  const rimLight = new THREE.DirectionalLight(preset.rimColor, preset.rimIntensity);
  rimLight.position.set(-22, 18, -24);
  rimLight.castShadow = false;
  lightGroup.add(rimLight);

  // Subtle distance fog — starts beyond top-down view distances so planning view stays crisp
  const fog = new THREE.Fog(preset.fogColor, preset.fogNear, preset.fogFar);
  scene.fog = fog;

  // Reusable color scratch objects (zero per-frame allocations)
  const baseHemiSky = new THREE.Color(preset.hemiSkyColor);
  const baseHemiGround = new THREE.Color(preset.hemiGroundColor);
  const baseRimColor = new THREE.Color(preset.rimColor);
  const baseFogColor = new THREE.Color(preset.fogColor);
  const alarmCrimson = new THREE.Color(0xef4444);
  const alarmDarkRed = new THREE.Color(0x7f1d1d);
  const blackoutFogColor = new THREE.Color(0x050811);

  // 3. Mutable pipeline state
  let currentQuality: GraphicsQuality = quality;
  let resolutionScale = 1.0;
  let shadowMode: 'off' | 'medium' | 'high' = quality === 'low' ? 'off' : quality;
  let bloomEnabled = quality !== 'low';
  let volumetricsEnabled = quality !== 'low';
  let aaMode: 'off' | 'fxaa' | 'smaa' = quality === 'low' ? 'off' : quality === 'high' ? 'smaa' : 'fxaa';
  let brightnessMult = 1.0;
  let disposed = false;
  let blackoutActive = false;
  let blackoutBlend = 0;
  let alarmActive = false;
  let alarmBlend = 0;
  let elapsed = 0;
  let shadowMapSize = 1024;
  let focusX = 0;
  let focusZ = 0;

  const initSize = renderer.getSize(new THREE.Vector2());
  let viewportW = Math.max(1, Math.floor(initSize.x || window.innerWidth || 1280));
  let viewportH = Math.max(1, Math.floor(initSize.y || window.innerHeight || 720));

  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let volumetricPass: ShaderPass | null = null;
  let fxaaPass: ShaderPass | null = null;
  let smaaPass: SMAAPass | null = null;
  let outputPass: OutputPass | null = null;
  let renderPass: RenderPass | null = null;

  const tmpSunWorld = new THREE.Vector3();
  const tmpSunDir = new THREE.Vector3();
  const tmpCamDir = new THREE.Vector3();
  const tmpCamPos = new THREE.Vector3();

  const getPixelRatioForQuality = (q: GraphicsQuality): number => {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const baseCap = q === 'low' ? 1.0 : q === 'medium' ? 1.5 : 2.0;
    const scaled = Math.min(dpr, baseCap) * resolutionScale;
    return Math.max(0.5, Math.min(2.5, scaled));
  };

  const disposeComposer = (): void => {
    if (renderPass) {
      renderPass.dispose();
      renderPass = null;
    }
    if (bloomPass) {
      bloomPass.dispose();
      bloomPass = null;
    }
    if (volumetricPass) {
      volumetricPass.dispose();
      volumetricPass = null;
    }
    if (outputPass) {
      outputPass.dispose();
      outputPass = null;
    }
    if (fxaaPass) {
      fxaaPass.dispose();
      fxaaPass = null;
    }
    if (smaaPass) {
      smaaPass.dispose();
      smaaPass = null;
    }
    if (composer) {
      composer.dispose();
      composer = null;
    }
  };

  const syncFxaaResolution = (): void => {
    if (!fxaaPass) return;
    const pr = renderer.getPixelRatio();
    const res = fxaaPass.material.uniforms['resolution']?.value as THREE.Vector2 | undefined;
    if (res) {
      res.set(1 / Math.max(1, viewportW * pr), 1 / Math.max(1, viewportH * pr));
    }
  };

  const buildComposer = (q: GraphicsQuality): void => {
    disposeComposer();
    const needsPost = bloomEnabled || volumetricsEnabled || aaMode !== 'off';
    if (!needsPost) return;

    const pr = renderer.getPixelRatio();
    const effW = Math.max(1, Math.floor(viewportW * pr));
    const effH = Math.max(1, Math.floor(viewportH * pr));

    composer = new EffectComposer(renderer);
    composer.setPixelRatio(pr);
    composer.setSize(viewportW, viewportH);

    renderPass = new RenderPass(scene, camera);
    composer.addPass(renderPass);

    if (bloomEnabled) {
      const bloomStrength = q === 'high' ? 0.36 : 0.28;
      const bloomRadius = q === 'high' ? 0.40 : 0.32;
      const bloomThreshold = q === 'high' ? 0.86 : 0.90;
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(viewportW, viewportH),
        bloomStrength,
        bloomRadius,
        bloomThreshold
      );
      composer.addPass(bloomPass);
    }

    if (volumetricsEnabled) {
      volumetricPass = new ShaderPass(VolumetricAtmosphereShader);
      volumetricPass.material.uniforms['uSamples'].value = q === 'high' ? 12.0 : 7.0;
      volumetricPass.material.uniforms['uSunColor'].value.setHex(preset.skyGlow);
      composer.addPass(volumetricPass);
    }

    outputPass = new OutputPass();
    composer.addPass(outputPass);

    if (aaMode === 'smaa') {
      smaaPass = new SMAAPass(effW, effH);
      composer.addPass(smaaPass);
    } else if (aaMode === 'fxaa') {
      fxaaPass = new ShaderPass(FXAAShader);
      syncFxaaResolution();
      composer.addPass(fxaaPass);
    }
  };

  const markSceneMaterialsDirty = (): void => {
    scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.material) return;
      if (Array.isArray(m.material)) {
        for (const mt of m.material) mt.needsUpdate = true;
      } else {
        m.material.needsUpdate = true;
      }
    });
  };

  const updateKeyShadowTransform = (): void => {
    // Snap focus target to shadow texel grid so shadows never shimmer while driving
    const worldSpan = SHADOW_HALF_EXTENT * 2;
    const texelSize = worldSpan / Math.max(256, shadowMapSize);
    const sx = Math.round(focusX / texelSize) * texelSize;
    const sz = Math.round(focusZ / texelSize) * texelSize;
    keyLight.target.position.set(sx, 0, sz);
    keyLight.position.set(sx + keyOffset.x, keyOffset.y, sz + keyOffset.z);
    keyLight.target.updateMatrixWorld();
  };

  const applyAtmospherePreset = (next: AtmospherePreset): AtmospherePreset => {
    preset = next;
    keyOffset.set(next.keyOffset[0], next.keyOffset[1], next.keyOffset[2]);
    keyLight.color.setHex(next.keyColor);
    baseHemiSky.setHex(next.hemiSkyColor);
    baseHemiGround.setHex(next.hemiGroundColor);
    baseRimColor.setHex(next.rimColor);
    baseFogColor.setHex(next.fogColor);

    hemiLight.color.copy(baseHemiSky);
    hemiLight.groundColor.copy(baseHemiGround);
    rimLight.color.copy(baseRimColor);
    fog.color.copy(baseFogColor);
    fog.near = next.fogNear;
    fog.far = next.fogFar;
    renderer.toneMappingExposure = preset.exposure * brightnessMult;

    if (scene.background instanceof THREE.Color) {
      scene.background.setHex(next.skyZenith);
    }
    updateKeyShadowTransform();
    return preset;
  };

  const applyQuality = (q: GraphicsQuality, forceRebuild = false): void => {
    const prevShadows = renderer.shadowMap.enabled;
    currentQuality = q;

    const pr = getPixelRatioForQuality(q);
    renderer.setPixelRatio(pr);
    renderer.setSize(viewportW, viewportH, true);
    renderer.toneMappingExposure = preset.exposure * brightnessMult;

    const enableShadows = shadowMode !== 'off';
    renderer.shadowMap.enabled = enableShadows;
    keyLight.castShadow = enableShadows;

    const nextMapSize = shadowMode === 'high' ? 2048 : 1024;
    if (enableShadows && (shadowMapSize !== nextMapSize || !keyLight.shadow.map)) {
      shadowMapSize = nextMapSize;
      keyLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
      if (keyLight.shadow.map) {
        keyLight.shadow.map.dispose();
        keyLight.shadow.map = null;
      }
      keyLight.shadow.needsUpdate = true;
    }

    if (prevShadows !== enableShadows && !forceRebuild) {
      markSceneMaterialsDirty();
    }

    buildComposer(q);
    updateKeyShadowTransform();
  };

  const setAtmosphere = (archetype: LocationArchetype, seed: number): AtmospherePreset => {
    return applyAtmospherePreset(resolveAtmospherePreset(archetype, seed));
  };

  // Expose scene hook for worldBuilder atmosphere sync, alarm strobes, blackout & shadow tracking
  const sceneRig: GraphicsSceneRig = {
    setAtmosphere,
    setBlackout(active: boolean) {
      blackoutActive = active;
    },
    setAlarm(active: boolean) {
      alarmActive = active;
    },
    setFocusTarget(x: number, z: number) {
      focusX = x;
      focusZ = z;
      updateKeyShadowTransform();
    },
    getQuality() {
      return currentQuality;
    },
  };
  scene.userData.graphicsRig = sceneRig;

  // If worldBuilder ran BEFORE setupGraphics and recorded map metadata, adopt its mood immediately
  const pendingMap = scene.userData.pendingAtmosphere as
    | { archetype: LocationArchetype; seed: number }
    | undefined;
  if (pendingMap) {
    setAtmosphere(pendingMap.archetype, pendingMap.seed);
  }

  // Initial configuration
  applyQuality(quality, true);

  return {
    render(dt: number): void {
      if (disposed) return;

      const safeDt = Math.min(0.1, Math.max(0, dt || 0.016));
      elapsed += safeDt;

      // Smooth blackout transition
      const targetBlackout = blackoutActive ? 1 : 0;
      if (Math.abs(blackoutBlend - targetBlackout) > 0.002) {
        blackoutBlend += (targetBlackout - blackoutBlend) * Math.min(1, safeDt * 10);
      } else {
        blackoutBlend = targetBlackout;
      }

      // Smooth crimson emergency alarm strobe transition
      const targetAlarm = alarmActive && !blackoutActive ? 1 : 0;
      if (Math.abs(alarmBlend - targetAlarm) > 0.002) {
        alarmBlend += (targetAlarm - alarmBlend) * Math.min(1, safeDt * 5);
      } else {
        alarmBlend = targetAlarm;
      }

      const alarmPulse = alarmBlend > 0.005 ? (0.5 + 0.5 * Math.sin(elapsed * 8.5)) * alarmBlend : 0;

      // Blend hemisphere & rim colors gently toward crimson emergency strobes while keeping key readable
      hemiLight.color.copy(baseHemiSky).lerp(alarmCrimson, alarmPulse * 0.42);
      hemiLight.groundColor.copy(baseHemiGround).lerp(alarmDarkRed, alarmPulse * 0.52);
      rimLight.color.copy(baseRimColor).lerp(alarmCrimson, alarmPulse * 0.85);

      const hemiBase = preset.hemiIntensity * (1 - alarmPulse * 0.14);
      const keyBase = preset.keyIntensity * (1 - alarmBlend * 0.12);
      const rimBase = preset.rimIntensity + alarmPulse * 0.65;

      hemiLight.intensity = hemiBase + (BLACKOUT_HEMI_INTENSITY - hemiBase) * blackoutBlend;
      keyLight.intensity = keyBase + (BLACKOUT_KEY_INTENSITY - keyBase) * blackoutBlend;
      rimLight.intensity = rimBase + (BLACKOUT_RIM_INTENSITY - rimBase) * blackoutBlend;

      fog.color
        .copy(baseFogColor)
        .lerp(alarmDarkRed, alarmPulse * 0.16)
        .lerp(blackoutFogColor, blackoutBlend);

      // Update GPU Volumetric Atmosphere god-ray screen projection & scattering intensity
      if (volumetricPass && volumetricsEnabled) {
        camera.getWorldPosition(tmpCamPos);
        camera.getWorldDirection(tmpCamDir);
        tmpSunDir.copy(keyOffset).normalize();
        tmpSunWorld.copy(tmpCamPos).addScaledVector(tmpSunDir, 120);
        tmpSunWorld.project(camera);

        const uSunPos = volumetricPass.material.uniforms['uSunScreenPos'].value as THREE.Vector2;
        uSunPos.set(tmpSunWorld.x * 0.5 + 0.5, tmpSunWorld.y * 0.5 + 0.5);

        const facingSun = Math.max(0, Math.min(1, (tmpCamDir.dot(tmpSunDir) + 0.2) / 0.85));
        const moodBase =
          preset.id === 'dusk_metro'
            ? 0.28
            : preset.id === 'high_noon'
              ? 0.22
              : preset.id === 'overcast_dawn'
                ? 0.16
                : 0.14;
        const qualityMult = currentQuality === 'high' ? 1.15 : 0.9;
        volumetricPass.material.uniforms['uScatterStrength'].value =
          moodBase * qualityMult * facingSun * (1 - blackoutBlend * 0.85);
        const uSunCol = volumetricPass.material.uniforms['uSunColor'].value as THREE.Color;
        uSunCol.setHex(preset.skyGlow).lerp(alarmCrimson, alarmPulse * 0.45);
        volumetricPass.material.uniforms['uVignetteStrength'].value =
          0.22 + blackoutBlend * 0.25 + alarmPulse * 0.1;
      }

      if (composer) {
        composer.render(safeDt);
      } else {
        renderer.render(scene, camera);
      }
    },

    setQuality(q: GraphicsQuality): void {
      if (disposed) return;
      shadowMode = q === 'low' ? 'off' : q;
      bloomEnabled = q !== 'low';
      volumetricsEnabled = q !== 'low';
      aaMode = q === 'low' ? 'off' : q === 'high' ? 'smaa' : 'fxaa';
      applyQuality(q, false);
    },

    applyOptions(opts: GraphicsAdvancedOptions): void {
      if (disposed) return;
      let changed = false;
      if (typeof opts.resolutionScale === 'number' && Math.abs(opts.resolutionScale - resolutionScale) > 0.001) {
        resolutionScale = Math.max(0.5, Math.min(1.5, opts.resolutionScale));
        changed = true;
      }
      if (opts.shadowQuality && opts.shadowQuality !== shadowMode) {
        shadowMode = opts.shadowQuality;
        changed = true;
      }
      if (typeof opts.bloomEnabled === 'boolean' && opts.bloomEnabled !== bloomEnabled) {
        bloomEnabled = opts.bloomEnabled;
        changed = true;
      }
      if (typeof opts.volumetricsEnabled === 'boolean' && opts.volumetricsEnabled !== volumetricsEnabled) {
        volumetricsEnabled = opts.volumetricsEnabled;
        changed = true;
      }
      if (opts.antiAliasing && opts.antiAliasing !== aaMode) {
        aaMode = opts.antiAliasing;
        changed = true;
      }
      if (typeof opts.brightness === 'number' && Math.abs(opts.brightness - brightnessMult) > 0.001) {
        brightnessMult = Math.max(0.75, Math.min(1.4, opts.brightness));
        renderer.toneMappingExposure = preset.exposure * brightnessMult;
      }
      if (changed) {
        applyQuality(currentQuality, false);
      }
    },

    getQuality(): GraphicsQuality {
      return currentQuality;
    },

    setAtmosphere,

    resize(w: number, h: number): void {
      if (disposed) return;
      viewportW = Math.max(1, Math.floor(w));
      viewportH = Math.max(1, Math.floor(h));
      const pr = getPixelRatioForQuality(currentQuality);
      renderer.setPixelRatio(pr);
      renderer.setSize(viewportW, viewportH, true);

      if (composer) {
        composer.setPixelRatio(pr);
        composer.setSize(viewportW, viewportH);
      }
      if (bloomPass) {
        bloomPass.resolution.set(viewportW, viewportH);
      }
      if (smaaPass) {
        smaaPass.setSize(Math.max(1, Math.floor(viewportW * pr)), Math.max(1, Math.floor(viewportH * pr)));
      }
      syncFxaaResolution();
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      disposeComposer();
      if (keyLight.shadow.map) {
        keyLight.shadow.map.dispose();
        keyLight.shadow.map = null;
      }
      scene.remove(lightGroup);
      if (scene.fog === fog) {
        scene.fog = null;
      }
      if (scene.userData.graphicsRig === sceneRig) {
        delete scene.userData.graphicsRig;
      }
    },
  };
}
