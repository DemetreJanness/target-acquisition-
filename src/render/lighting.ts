import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface GraphicsController {
  render(dt: number): void;
  setQuality(q: GraphicsQuality): void;
  getQuality(): GraphicsQuality;
  resize(w: number, h: number): void;
  dispose(): void;
}

/**
 * Internal scene bridge attached to `scene.userData.graphicsRig` so worldBuilder
 * can modulate lighting during blackout events and track the shadow frustum
 * along the 850m Hot Pursuit highway without duplicating lights or changing main.ts.
 */
export interface GraphicsSceneRig {
  setBlackout(active: boolean): void;
  setFocusTarget(x: number, z: number): void;
}

const KEY_OFFSET = new THREE.Vector3(20, 38, 18);
const SHADOW_HALF_EXTENT = 28;

const BASE_HEMI_INTENSITY = 0.88;
const BASE_KEY_INTENSITY = 2.05;
const BASE_RIM_INTENSITY = 0.34;
const BLACKOUT_HEMI_INTENSITY = 0.16;
const BLACKOUT_KEY_INTENSITY = 0.24;
const BLACKOUT_RIM_INTENSITY = 0.08;

/**
 * Configures renderer color pipeline (ACES Filmic tone mapping + sRGB output),
 * hemisphere fill + PCFSoft shadow-casting key light + subtle rim light,
 * subtle distance fog, and quality-tiered post-processing:
 * - 'low'    : no post-processing, no shadows, fast direct renderer.render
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

  const hemiLight = new THREE.HemisphereLight(0xc7dcf7, 0x1e293b, BASE_HEMI_INTENSITY);
  lightGroup.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff5e6, BASE_KEY_INTENSITY);
  keyLight.position.copy(KEY_OFFSET);
  keyLight.target.position.set(0, 0, 0);
  keyLight.shadow.camera.near = 4;
  keyLight.shadow.camera.far = 96;
  keyLight.shadow.camera.left = -SHADOW_HALF_EXTENT;
  keyLight.shadow.camera.right = SHADOW_HALF_EXTENT;
  keyLight.shadow.camera.top = SHADOW_HALF_EXTENT;
  keyLight.shadow.camera.bottom = -SHADOW_HALF_EXTENT;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.03;
  lightGroup.add(keyLight);
  lightGroup.add(keyLight.target);

  // Subtle cool backlight rim so shaded walls & units keep strong silhouettes
  const rimLight = new THREE.DirectionalLight(0x60a5fa, BASE_RIM_INTENSITY);
  rimLight.position.set(-22, 18, -24);
  rimLight.castShadow = false;
  lightGroup.add(rimLight);

  // Subtle distance fog — starts beyond top-down view distances (68m) so planning view
  // stays razor-sharp while distant horizon / highway gantries blend softly into twilight.
  const fog = new THREE.Fog(0x0f172a, 68, 260);
  scene.fog = fog;

  // 3. Mutable pipeline state
  let currentQuality: GraphicsQuality = quality;
  let disposed = false;
  let blackoutActive = false;
  let blackoutBlend = 0;
  let shadowMapSize = 1024;
  let focusX = 0;
  let focusZ = 0;

  const initSize = renderer.getSize(new THREE.Vector2());
  let viewportW = Math.max(1, Math.floor(initSize.x || window.innerWidth || 1280));
  let viewportH = Math.max(1, Math.floor(initSize.y || window.innerHeight || 720));

  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let fxaaPass: ShaderPass | null = null;
  let smaaPass: SMAAPass | null = null;
  let outputPass: OutputPass | null = null;
  let renderPass: RenderPass | null = null;

  const getPixelRatioForQuality = (q: GraphicsQuality): number => {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    if (q === 'low') return Math.min(dpr, 1.0);
    if (q === 'medium') return Math.min(dpr, 1.5);
    return Math.min(dpr, 2.0);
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
    if (q === 'low') return;

    const pr = renderer.getPixelRatio();
    const effW = Math.max(1, Math.floor(viewportW * pr));
    const effH = Math.max(1, Math.floor(viewportH * pr));

    composer = new EffectComposer(renderer);
    composer.setPixelRatio(pr);
    composer.setSize(viewportW, viewportH);

    renderPass = new RenderPass(scene, camera);
    composer.addPass(renderPass);

    // Gentle HDR bloom so muzzle flashes, NOS cones, beacons, and extraction rings glow
    // without washing out tactical faction silhouettes or floor grid readability.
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

    // Apply ACES tone mapping + Linear -> sRGB conversion
    outputPass = new OutputPass();
    composer.addPass(outputPass);

    if (q === 'high') {
      smaaPass = new SMAAPass(effW, effH);
      composer.addPass(smaaPass);
    } else {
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
    keyLight.position.set(sx + KEY_OFFSET.x, KEY_OFFSET.y, sz + KEY_OFFSET.z);
    keyLight.target.updateMatrixWorld();
  };

  const applyQuality = (q: GraphicsQuality, forceRebuild = false): void => {
    const prevShadows = renderer.shadowMap.enabled;
    currentQuality = q;

    const pr = getPixelRatioForQuality(q);
    renderer.setPixelRatio(pr);
    renderer.setSize(viewportW, viewportH, false);

    const enableShadows = q !== 'low';
    renderer.shadowMap.enabled = enableShadows;
    keyLight.castShadow = enableShadows;

    const nextMapSize = q === 'high' ? 2048 : 1024;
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

  // Expose scene hook for worldBuilder blackout & shadow-frustum tracking
  const sceneRig: GraphicsSceneRig = {
    setBlackout(active: boolean) {
      blackoutActive = active;
    },
    setFocusTarget(x: number, z: number) {
      focusX = x;
      focusZ = z;
      updateKeyShadowTransform();
    },
  };
  scene.userData.graphicsRig = sceneRig;

  // Initial configuration
  applyQuality(quality, true);

  return {
    render(dt: number): void {
      if (disposed) return;

      const safeDt = Math.min(0.1, Math.max(0, dt || 0.016));
      const targetBlackout = blackoutActive ? 1 : 0;
      if (Math.abs(blackoutBlend - targetBlackout) > 0.002) {
        blackoutBlend += (targetBlackout - blackoutBlend) * Math.min(1, safeDt * 10);
      } else {
        blackoutBlend = targetBlackout;
      }

      hemiLight.intensity =
        BASE_HEMI_INTENSITY + (BLACKOUT_HEMI_INTENSITY - BASE_HEMI_INTENSITY) * blackoutBlend;
      keyLight.intensity =
        BASE_KEY_INTENSITY + (BLACKOUT_KEY_INTENSITY - BASE_KEY_INTENSITY) * blackoutBlend;
      rimLight.intensity =
        BASE_RIM_INTENSITY + (BLACKOUT_RIM_INTENSITY - BASE_RIM_INTENSITY) * blackoutBlend;
      fog.color.setHex(blackoutBlend > 0.5 ? 0x050811 : 0x0f172a);

      if (composer && currentQuality !== 'low') {
        composer.render(safeDt);
      } else {
        renderer.render(scene, camera);
      }
    },

    setQuality(q: GraphicsQuality): void {
      if (disposed) return;
      if (q === currentQuality && (q === 'low' || composer !== null)) return;
      applyQuality(q, false);
    },

    getQuality(): GraphicsQuality {
      return currentQuality;
    },

    resize(w: number, h: number): void {
      if (disposed) return;
      viewportW = Math.max(1, Math.floor(w));
      viewportH = Math.max(1, Math.floor(h));
      const pr = getPixelRatioForQuality(currentQuality);
      renderer.setPixelRatio(pr);
      renderer.setSize(viewportW, viewportH, false);

      if (composer) {
        composer.setPixelRatio(pr);
        composer.setSize(viewportW, viewportH);
      }
      if (bloomPass) {
        bloomPass.resolution.set(viewportW, viewportH);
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
