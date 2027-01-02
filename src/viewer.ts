import * as THREE from 'three';
import { TrackballControls } from 'three/addons/controls/TrackballControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { COMPILE_TIMEOUT_MS, MAX_SOURCE_BYTES, MAX_STL_BYTES, safeName } from './shared.js';
import type { CompileResult } from './shared.js';
import { CompileProgress, formatElapsed } from './compile-progress.js';
import { applyModuleVisibility, findModules } from './scad-modules.js';
import type { ScadModule } from './scad-modules.js';
import { ParamsPanel } from './params-panel.js';
import { findParameters, resetParameters } from './scad-params.js';
import { applyUrlParameters, compactModelUrl, hasCompressedSourceHash, hasSourceHash, modelUrlParameters, sourceFromHash, syncModelUrl } from './model-url.js';
import type { UrlModel } from './model-url.js';
import { objectMeshes } from './export-parts.js';
import { portablePartSource } from './scad-parts.js';
import { export3mf, export3mfObjects } from './export-3mf.js';
import { createPrintPlate } from './print-plate.js';

declare const BUILD_VERSION: string;

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const viewport = $('#viewport');
const compileIndicator = $('#compile-indicator');
const compileProgress = $<HTMLProgressElement>('#compile-progress');
const compileElapsed = $('#compile-elapsed');
const compileHint = $('#compile-hint');
const status = $('#status');
const errorBox = $('#error');
const exportButton = $<HTMLButtonElement>('#export');
const export3mfButton = $<HTMLButtonElement>('#export-3mf');
const parts3mfButton = $<HTMLButtonElement>('#export-parts-3mf');
const partsStatus = $('#parts-export-status');
let compiledMesh: { positions: Float32Array; colors: Float32Array; components: Uint32Array[]; names: string[]; namedParts: boolean; hasColors: boolean } | undefined;
let objects: Array<{ name: string; visible: boolean; included: boolean }> = [];
const fitButton = $<HTMLButtonElement>('#fit');
const cancelButton = $<HTMLButtonElement>('#cancel');
const sourceEditor = $<HTMLTextAreaElement>('#source');
const renderButton = $<HTMLButtonElement>('#render');
const saveSourceButton = $<HTMLButtonElement>('#save-source');
const copyLinkButton = $<HTMLButtonElement>('#copy-compact-link');
const compactLink = $<HTMLTextAreaElement>('#compact-link');
const compactLinkStatus = $('#compact-link-status');
let compactLinkRevision = 0;
function clearCompactLink() {
  ++compactLinkRevision;
  compactLink.hidden = true;
  compactLink.value = '';
  compactLinkStatus.textContent = '';
}
const rotateModel = $<HTMLInputElement>('#rotate-model');
const resetParamsButton = $<HTMLButtonElement>('#reset-params');
let originalSource = '';
const paramsPanel = new ParamsPanel($('#params'), source => {
  sourceEditor.value = source;
  updateModelUrl();
  refreshModules(true);
  renderSource();
});
const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
function selectTab(id: string) {
  for (const tab of tabs) {
    const selected = tab.id === id;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    $(`#${tab.getAttribute('aria-controls')}`).hidden = !selected;
  }
  $('.panel-content').scrollTop = 0;
}
for (const tab of tabs) {
  tab.onclick = () => selectTab(tab.id);
  tab.onkeydown = event => {
    const visible = tabs.filter(button => !button.hidden);
    const index = visible.indexOf(tab);
    let next: number;
    if (event.key === 'ArrowRight') next = (index + 1) % visible.length;
    else if (event.key === 'ArrowLeft') next = (index + visible.length - 1) % visible.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = visible.length - 1;
    else return;
    event.preventDefault();
    selectTab(visible[next].id);
    visible[next].focus();
  };
}
let modules: ScadModule[] = [];
const hiddenModules = new Set<number>();
let outlineSource = '';
let fetchController: AbortController | undefined;
const embedded = new URLSearchParams(location.search).has('embedded');
let urlModel: UrlModel | undefined;
let urlSource = '';
const shareHint = document.createElement('p');
shareHint.className = 'panel-hint';
shareHint.hidden = true;
$('#params').before(shareHint);
function updateModelUrl() {
  if (embedded) return;
  clearCompactLink();
  urlSource = sourceEditor.value;
  const url = syncModelUrl(new URL(location.href), urlModel, sourceEditor.value);
  if (url.href !== location.href) history.replaceState(history.state, '', url);
  shareHint.hidden = !sourceEditor.value;
  shareHint.textContent = hasSourceHash(url.hash)
    ? 'Copy the address bar URL to share this source and its parameter values.'
    : url.searchParams.has('open') ? 'Copy the address bar URL to share these parameter values.'
    : 'Open a sample or a model URL to share parameter values in the address bar. Download .scad to share local source edits.';
}
const channel = location.hash.slice(1);
let parentOrigin: string | undefined;
let canExport = !embedded;
let exportPending = false;
let stl: ArrayBuffer | undefined;
let threeMf: ArrayBuffer | undefined;
let name = 'model.scad';
let worker: Worker | undefined;
let timer: number | undefined;
let progressTimer: number | undefined;
const COMPILE_HINT_MS = 20_000;
let loadRevision = 0;
let mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | undefined;
let originalColors: Float32Array | undefined;
let triangleLines: THREE.LineSegments<THREE.WireframeGeometry, THREE.LineBasicMaterial> | undefined;
let renderer: THREE.WebGLRenderer | undefined;
let controls: TrackballControls | undefined;
let composer: EffectComposer | undefined;
let cavityShading: GTAOPass | undefined;
let edgePass: ShaderPass | undefined;
let needsRender = true;
let camera: THREE.PerspectiveCamera;
let scene: THREE.Scene;
// Carries the model and print plate, so they always rotate as one.
const turntable = new THREE.Group();
const sceneLights: Array<{ light: THREE.DirectionalLight; direction: THREE.Vector3 }> = [];
let grainTexture: THREE.DataTexture | undefined;
const grainToggle = $<HTMLInputElement>('#grain');
const edgesToggle = $<HTMLInputElement>('#edges');
const renderMode = $<HTMLSelectElement>('#render-mode');
const shadowsToggle = $<HTMLInputElement>('#shadows');
const printPlateToggle = $<HTMLInputElement>('#print-plate');
const printPlateSize = $('#print-plate-size');
let printPlate: ReturnType<typeof createPrintPlate> | undefined;
const bodyColor = $<HTMLInputElement>('#body-color');
const cutColor = $<HTMLInputElement>('#cut-color');
const backgroundColor = $<HTMLInputElement>('#background-color');
const previewColorInputs = [bodyColor, cutColor, backgroundColor];
const defaultBodyColor = new THREE.Color(bodyColor.defaultValue);
const defaultCutColor = new THREE.Color(cutColor.defaultValue);
const animateLights = $<HTMLInputElement>('#animate-lights');
const viewSettings = $<HTMLFormElement>('#view-settings');
const viewInputs = [rotateModel, animateLights, renderMode, edgesToggle, grainToggle, shadowsToggle, printPlateToggle, ...previewColorInputs];
const lightOrbitAxis = new THREE.Vector3(0, 0, 1);
let lightRotation = 0;
let lightingRadius = 1;
let lastFrameTime: number | undefined;

function viewStorageKey(input: HTMLInputElement | HTMLSelectElement) {
  return `chat-scad:view:${input.id}`;
}

function resetViewDefaults() {
  viewSettings.reset();
  // Respect reduced motion when the user hasn't set an animation preference.
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) animateLights.checked = rotateModel.checked = false;
}

function restoreViewPreferences() {
  resetViewDefaults();
  try {
    for (const input of viewInputs) {
      const saved = localStorage.getItem(viewStorageKey(input));
      if (saved === null) continue;
      if (input instanceof HTMLSelectElement) {
        if (Array.from(input.options).some(option => option.value === saved)) input.value = saved;
      } else if (input.type === 'checkbox') {
        if (saved === 'true' || saved === 'false') input.checked = saved === 'true';
      } else if (/^#[0-9a-f]{6}$/i.test(saved)) {
        input.value = saved;
      }
    }
  } catch { /* Storage can be unavailable in an embedded viewer or blocked by the browser. */ }
}

for (const input of viewInputs) {
  input.addEventListener('change', () => {
    const value = input instanceof HTMLInputElement && input.type === 'checkbox' ? String(input.checked) : input.value;
    try { localStorage.setItem(viewStorageKey(input), value); }
    catch { /* The controls still work for the open viewer. */ }
  });
}

function clearViewPreferences(inputs: typeof viewInputs) {
  try { for (const input of inputs) localStorage.removeItem(viewStorageKey(input)); }
  catch { /* The controls still reset for the open viewer. */ }
}

function surfaceGrain(): THREE.DataTexture {
  if (grainTexture) return grainTexture;
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  let seed = 7391;
  for (let i = 0; i < pixels.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 0xffffffff;
    pixels[i] = Math.round(80 + noise * 96); // Fine surface height.
    pixels[i + 1] = noise > 0.975 ? 85 : Math.round(205 + noise * 50); // Sparse brighter flecks.
    pixels[i + 2] = 255;
    pixels[i + 3] = 255;
  }
  grainTexture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  grainTexture.wrapS = grainTexture.wrapT = THREE.RepeatWrapping;
  grainTexture.magFilter = THREE.LinearFilter;
  grainTexture.minFilter = THREE.LinearMipmapLinearFilter;
  grainTexture.generateMipmaps = true;
  grainTexture.anisotropy = Math.min(renderer?.capabilities.getMaxAnisotropy() ?? 1, 4);
  grainTexture.needsUpdate = true;
  return grainTexture;
}
function applyGrain() {
  if (!mesh) return;
  const texture = grainToggle.checked ? surfaceGrain() : null;
  mesh.material.bumpMap = texture;
  mesh.material.roughnessMap = texture;
  mesh.material.needsUpdate = true;
  needsRender = true;
}
grainToggle.onchange = applyGrain;
function applyEdges() {
  if (edgePass) edgePass.enabled = edgesToggle.checked && renderMode.value !== 'wireframe';
  needsRender = true;
}
edgesToggle.onchange = applyEdges;
function applyAppearance() {
  const wireframe = renderMode.value === 'wireframe';
  const shadedWireframe = renderMode.value === 'shaded-wireframe';
  const noShadows = !shadowsToggle.checked;
  const shadows = !noShadows && !wireframe;
  if (mesh) {
    mesh.material.wireframe = wireframe;
    // Push filled triangles back slightly so their overlay lines do not flicker.
    mesh.material.polygonOffset = shadedWireframe;
    mesh.material.polygonOffsetFactor = mesh.material.polygonOffsetUnits = 1;
    if (shadedWireframe && !triangleLines) {
      triangleLines = new THREE.LineSegments(new THREE.WireframeGeometry(mesh.geometry),
        new THREE.LineBasicMaterial({ color: 0x101923, toneMapped: false }));
      mesh.add(triangleLines);
    }
    if (triangleLines) triangleLines.visible = shadedWireframe;
    mesh.castShadow = mesh.receiveShadow = shadows;
    mesh.material.needsUpdate = true;
  }
  if (renderer) {
    renderer.shadowMap.enabled = shadows;
    renderer.shadowMap.needsUpdate = true;
  }
  if (cavityShading) {
    // Keep normals/depth current for edges even when occlusion is turned off.
    cavityShading.enabled = !wireframe;
    cavityShading.blendIntensity = noShadows ? 0 : 0.75;
  }
  applyEdges();
}
renderMode.onchange = applyAppearance;
shadowsToggle.onchange = applyAppearance;
function applyPreviewColors() {
  if (!mesh || !originalColors) return;
  const sourceColors = originalColors;
  const colors = mesh.geometry.getAttribute('color');
  const body = new THREE.Color(bodyColor.value);
  const cut = new THREE.Color(cutColor.value);
  const matches = (offset: number, color: THREE.Color) => Math.abs(sourceColors[offset] - color.r) < 0.000001
    && Math.abs(sourceColors[offset + 1] - color.g) < 0.000001
    && Math.abs(sourceColors[offset + 2] - color.b) < 0.000001;
  for (let i = 0; i < colors.count; i++) {
    const offset = i * 3;
    const replacement = matches(offset, defaultBodyColor) ? body : matches(offset, defaultCutColor) ? cut : undefined;
    colors.setXYZ(i, replacement?.r ?? sourceColors[offset], replacement?.g ?? sourceColors[offset + 1], replacement?.b ?? sourceColors[offset + 2]);
  }
  colors.needsUpdate = true;
  needsRender = true;
}
bodyColor.oninput = cutColor.oninput = applyPreviewColors;
function applyBackgroundColor() {
  viewport.style.setProperty('--preview-background', backgroundColor.value);
}
backgroundColor.oninput = applyBackgroundColor;
$('#reset-colors').onclick = () => {
  for (const input of previewColorInputs) input.value = input.defaultValue;
  clearViewPreferences(previewColorInputs);
  applyPreviewColors();
  applyBackgroundColor();
};
animateLights.onchange = () => { needsRender = true; };
rotateModel.onchange = () => { needsRender = true; };

function positionPrintPlate() {
  if (printPlate) printPlate.mesh.position.z = mesh?.geometry.boundingBox?.min.z ?? 0;
}

function updatePrintPlate() {
  const visible = printPlateToggle.checked;
  if (visible && !printPlate) {
    const style = getComputedStyle(viewport);
    printPlate = createPrintPlate(style.getPropertyValue('--print-plate-surface').trim(), style.getPropertyValue('--print-plate-edge').trim());
    turntable.add(printPlate.mesh);
  }
  if (printPlate) printPlate.mesh.visible = visible;
  printPlateSize.hidden = !visible;
  positionPrintPlate();
  fitButton.disabled = !mesh && !visible;
  needsRender = true;
}
printPlateToggle.onchange = updatePrintPlate;
$('#reset-view').onclick = () => {
  const plateWasVisible = printPlateToggle.checked;
  resetViewDefaults();
  clearViewPreferences(viewInputs);
  applyGrain();
  applyAppearance();
  applyPreviewColors();
  applyBackgroundColor();
  if (!printPlateToggle.disabled && plateWasVisible !== printPlateToggle.checked) updatePrintPlate();
};

function positionLights() {
  for (const { light, direction } of sceneLights) {
    light.position.copy(direction).applyAxisAngle(lightOrbitAxis, lightRotation).multiplyScalar(lightingRadius);
  }
  if (renderer) renderer.shadowMap.needsUpdate = true;
}

function sizeLighting(radius: number) {
  // Lights are anchored to the model's coordinate system, never to the camera.
  lightingRadius = radius;
  for (const { light, direction } of sceneLights) {
    light.shadow.normalBias = radius * 0.001;
    const shadowCamera = light.shadow.camera;
    shadowCamera.left = shadowCamera.bottom = -radius * 1.1;
    shadowCamera.right = shadowCamera.top = radius * 1.1;
    shadowCamera.near = radius * 0.01;
    shadowCamera.far = radius * 12;
    shadowCamera.updateProjectionMatrix();
  }
  positionLights();
}

function showError(error: unknown) {
  errorBox.textContent = error instanceof Error ? error.message : String(error);
  errorBox.hidden = false;
  selectTab('source-tab');
}
function send(payload: Record<string, unknown>, transfer: Transferable[] = []) {
  // Some MCP hosts give their app an opaque origin. The random per-view channel
  // and exact WindowProxy check bind this exchange when targetOrigin is '*'.
  window.parent.postMessage({ ...payload, channel }, parentOrigin && parentOrigin !== 'null' ? parentOrigin : '*', transfer);
}

function initializeScene() {
  scene = new THREE.Scene();
  scene.add(turntable);
  camera = new THREE.PerspectiveCamera(40, 1, 0.01, 10000);
  camera.up.set(0, 0, 1); // OpenSCAD uses Z up.
  camera.position.set(1, -1, Math.SQRT2); // 45° elevation and diagonal azimuth.
  // The viewport supplies the background so the selected color bypasses tone mapping.
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  viewport.append(renderer.domElement);
  controls = new TrackballControls(camera, renderer.domElement);
  controls.dynamicDampingFactor = 0.5;
  controls.addEventListener('change', () => { needsRender = true; });
  const light = new THREE.HemisphereLight(0xe7f0ff, 0x8798ab, 0.7);
  light.position.set(0, 0, 100);
  scene.add(light);
  const key = new THREE.DirectionalLight(0xffffff, 3.2);
  const underside = new THREE.DirectionalLight(0xe8f3ff, 3);
  sceneLights.push({ light: key, direction: new THREE.Vector3(-4, -1, 1.5) },
    { light: underside, direction: new THREE.Vector3(3, 4, -1.5) });
  for (const { light } of sceneLights) {
    light.castShadow = true;
    light.shadow.intensity = 0.8; // Keep 20% of direct light in the deepest shadow.
    light.shadow.mapSize.set(2048, 2048);
    light.shadow.bias = -0.0003;
    scene.add(light, light.target);
  }
  scene.add(camera);
  sizeLighting(1);
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  cavityShading = new GTAOPass(scene, camera);
  cavityShading.blendIntensity = 0.75; // Occlusion can darken, but never fully black out, a surface.
  cavityShading.updateGtaoMaterial({ radius: 1, thickness: 2, scale: 3, samples: 32, distanceExponent: 1.5 });
  cavityShading.updatePdMaterial({ radius: 4 });
  composer.addPass(cavityShading);
  // Read the untextured surface normals, so rounded ridges are visible without
  // outlining grain or the coplanar triangles used to construct a flat face.
  edgePass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null }, tNormal: { value: null },
      tDepth: { value: null }, resolution: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D tDiffuse, tNormal, tDepth;
      uniform vec2 resolution;
      varying vec2 vUv;
      void main() {
        vec4 color = texture2D(tDiffuse, vUv);
        if (texture2D(tDepth, vUv).r >= 1.0) { gl_FragColor = color; return; }
        vec2 dx = vec2(1.0 / resolution.x, 0.0), dy = vec2(0.0, 1.0 / resolution.y);
        float crease = max(length(texture2D(tNormal, vUv + dx).rgb - texture2D(tNormal, vUv - dx).rgb),
                           length(texture2D(tNormal, vUv + dy).rgb - texture2D(tNormal, vUv - dy).rgb));
        float depthEdge = max(abs(texture2D(tDepth, vUv + dx).r - texture2D(tDepth, vUv - dx).r),
                              abs(texture2D(tDepth, vUv + dy).r - texture2D(tDepth, vUv - dy).r));
        float edge = max(smoothstep(0.025, 0.09, crease), smoothstep(0.0001, 0.0005, depthEdge));
        gl_FragColor = vec4(color.rgb * (1.0 - 0.65 * edge), color.a);
      }`,
  });
  // ShaderPass clones its initial uniforms; render-target textures must instead
  // remain references to GTAO's live buffers.
  edgePass.uniforms.tNormal.value = cavityShading.normalTexture;
  edgePass.uniforms.tDepth.value = cavityShading.depthTexture;
  composer.addPass(edgePass);
  applyAppearance();
  // Convert the model color before multiplying it by pixel coverage for the canvas.
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D tDiffuse;
      varying vec2 vUv;
      void main() {
        vec4 color = texture2D(tDiffuse, vUv);
        gl_FragColor = vec4(color.rgb / max(color.a, 0.0001), color.a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb *= color.a;
      }`,
  }));
  const resize = () => {
    if (!renderer) return;
    const width = Math.max(1, viewport.clientWidth);
    const height = Math.max(1, viewport.clientHeight);
    renderer.setSize(width, height, false);
    controls?.handleResize();
    if (controls) controls.rotateSpeed = Math.PI * width / height;
    composer?.setSize(width, height);
    edgePass?.uniforms.resolution.value.set(width * renderer.getPixelRatio(), height * renderer.getPixelRatio());
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    fit();
    needsRender = true;
  };
  new ResizeObserver(resize).observe(viewport);
  resize();
  renderer.setAnimationLoop((time) => {
    const elapsed = lastFrameTime == null ? 0 : Math.min(Math.max((time - lastFrameTime) / 1000, 0), 0.1);
    lastFrameTime = time;
    if (mesh && document.visibilityState === 'visible') {
      const angle = elapsed * Math.PI * 2 / 60;
      if (animateLights.checked) {
        lightRotation = (lightRotation + angle) % (Math.PI * 2);
        positionLights();
        needsRender = true;
      }
      if (rotateModel.checked) {
        turntable.rotation.z = (turntable.rotation.z - angle) % (Math.PI * 2);
        renderer!.shadowMap.needsUpdate = true;
        needsRender = true;
      }
    }
    controls?.update();
    if (needsRender) {
      composer?.render();
      needsRender = false;
    }
  });
  renderer.domElement.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    stopWorker();
    compiledMesh = undefined;
    refreshObjects();
    stl = undefined;
    threeMf = undefined;
    updateExport();
    fitButton.disabled = true;
    printPlateToggle.disabled = true;
    printPlateSize.hidden = true;
    showError('The graphics context was lost. Reopen the viewer to continue.');
  });
  printPlateToggle.disabled = false;
  updatePrintPlate();
  fit();
}

function clearModel() {
  triangleLines?.geometry.dispose();
  triangleLines?.material.dispose();
  triangleLines = undefined;
  if (mesh) {
    turntable.remove(mesh);
    mesh.geometry.dispose();
    mesh.material.dispose();
    mesh = undefined;
  }
  originalColors = undefined;
  compiledMesh = undefined;
  refreshObjects();
  stl = undefined;
  threeMf = undefined;
  if (renderer) renderer.shadowMap.needsUpdate = true;
  positionPrintPlate();
  fitButton.disabled = printPlateToggle.disabled || !printPlate?.mesh.visible;
  if (!fitButton.disabled) fit();
  updateExport();
  needsRender = true;
}
function fit() {
  if (!controls) return;
  const modelBounds = mesh?.geometry.boundingSphere;
  const sphere = modelBounds?.clone() ?? new THREE.Sphere();
  if (printPlate?.mesh.visible) {
    const plate = printPlate.mesh;
    const bounds = plate.geometry.boundingBox!.clone().translate(plate.position);
    if (modelBounds) {
      // Frame the plate while keeping the orbit and zoom target on the model.
      const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
      const offset = bounds.getCenter(new THREE.Vector3()).sub(sphere.center);
      const plateRadius = Math.hypot(half.x + Math.abs(offset.x), half.y + Math.abs(offset.y), half.z + Math.abs(offset.z));
      sphere.radius = Math.max(sphere.radius, plateRadius);
    } else bounds.getBoundingSphere(sphere);
  }
  if (sphere.isEmpty()) return;
  const vertical = THREE.MathUtils.degToRad(camera.fov / 2);
  const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
  const distance = Math.max(sphere.radius, 0.001) / Math.sin(Math.min(vertical, horizontal)) * 1.15;
  const direction = camera.position.clone().sub(controls.target).normalize();
  if (!direction.lengthSq()) direction.set(1, -1.5, 1).normalize();
  controls.target.copy(sphere.center);
  camera.position.copy(direction.multiplyScalar(distance)).add(controls.target);
  const inspectionRadius = modelBounds?.radius ?? sphere.radius;
  // A tiny near plane loses the depth precision needed for shallow engravings.
  camera.near = Math.max(inspectionRadius * 0.01, 0.000001);
  camera.far = distance * 50;
  camera.updateProjectionMatrix();
  controls.minDistance = Math.max(inspectionRadius * 0.05, 0.0001);
  controls.maxDistance = distance * 30;
  controls.update();
  needsRender = true;
}
function renderMesh(data: Extract<CompileResult, { type: 'done' }>) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(data.positions).slice(), 3));
  originalColors = new Float32Array(data.colors);
  geometry.setAttribute('color', new THREE.BufferAttribute(originalColors.slice(), 3));
  const positions = geometry.getAttribute('position');
  if (!positions || positions.count === 0) { geometry.dispose(); throw new Error('The model contains no 3D triangles.'); }
  geometry.computeBoundingBox();
  if (!geometry.boundingBox || ![...geometry.boundingBox.min.toArray(), ...geometry.boundingBox.max.toArray()].every(Number.isFinite)) {
    geometry.dispose(); throw new Error('The model has invalid dimensions.');
  }
  geometry.center();
  geometry.computeBoundingSphere();
  // Scale cavity shading with the model, rather than assuming millimeter size.
  const radius = Math.max(geometry.boundingSphere!.radius, 0.000001);
  sizeLighting(radius);
  cavityShading?.updateGtaoMaterial({ radius: radius * 0.08, thickness: radius * 0.16 });
  cavityShading?.updatePdMaterial({ depthPhi: radius * 0.002 });
  geometry.computeVertexNormals();
  const uv = new Float32Array(positions.count * 2);
  const normals = geometry.getAttribute('normal');
  const tile = radius * 0.5;
  for (let i = 0; i < positions.count; i++) {
    const nx = Math.abs(normals.getX(i)), ny = Math.abs(normals.getY(i)), nz = Math.abs(normals.getZ(i));
    uv[i * 2] = (nx > ny && nx > nz ? positions.getY(i) : positions.getX(i)) / tile;
    uv[i * 2 + 1] = (nz >= nx && nz >= ny ? positions.getY(i) : positions.getZ(i)) / tile;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0,
    bumpScale: radius * 0.00015, side: THREE.DoubleSide }));
  applyGrain();
  applyPreviewColors();
  applyAppearance();
  turntable.add(mesh);
  positionPrintPlate();
  fitButton.disabled = false;
  fit();
  return positions.count / 3;
}
function stopWorker() {
  worker?.terminate();
  worker = undefined;
  clearTimeout(timer);
  clearInterval(progressTimer);
  timer = progressTimer = undefined;
  cancelButton.hidden = true;
  compileIndicator.hidden = true;
  viewport.setAttribute('aria-busy', 'false');
}
function updateExport() {
  const busy = exportPending;
  const selected = objects.some(object => object.included);
  exportButton.disabled = !stl || !selected || !canExport || busy;
  export3mfButton.disabled = !threeMf || !selected || !canExport || busy;
  exportButton.title = canExport ? '' : 'This host does not support file downloads. Use the standalone viewer to export.';
  export3mfButton.title = exportButton.title;
  saveSourceButton.disabled = !sourceEditor.value || !canExport || busy;
  saveSourceButton.title = exportButton.title;
  copyLinkButton.disabled = !sourceEditor.value.trim();
  const multipleObjects = (compiledMesh?.components.length ?? 0) > 1;
  parts3mfButton.hidden = !multipleObjects;
  parts3mfButton.disabled = !multipleObjects || !selected || !canExport || busy;
  parts3mfButton.title = exportButton.title;
}

function applyObjectVisibility() {
  if (!mesh || !compiledMesh) return;
  const visible = objects.filter(object => object.visible).length;
  // Release the previous GPU index buffer before replacing it. Attributes stay
  // available on the CPU and Three.js uploads them again on the next frame.
  mesh.geometry.dispose();
  if (visible === objects.length) mesh.geometry.setIndex(null);
  else {
    const count = compiledMesh.components.reduce((sum, faces, index) => sum + (objects[index].visible ? faces.length * 3 : 0), 0);
    const indices = new Uint32Array(count);
    let offset = 0;
    compiledMesh.components.forEach((faces, index) => {
      if (!objects[index].visible) return;
      for (const face of faces) {
        indices[offset++] = face * 3;
        indices[offset++] = face * 3 + 1;
        indices[offset++] = face * 3 + 2;
      }
    });
    mesh.geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  }
  mesh.visible = visible > 0;
  if (triangleLines) {
    mesh.remove(triangleLines);
    triangleLines.geometry.dispose();
    triangleLines.material.dispose();
    triangleLines = undefined;
  }
  applyAppearance();
  $('#objects-visibility-status').textContent = `${visible} of ${objects.length} visible`;
  document.querySelectorAll<HTMLInputElement>('#view-objects-list input').forEach((input, index) => { input.checked = objects[index].visible; });
}

function updateObjectSelection() {
  const selected = objects.filter(object => object.included).length;
  $('#export-selection-status').textContent = selected ? `${selected} of ${objects.length} selected for export` : 'Select at least one object to export.';
  document.querySelectorAll<HTMLInputElement>('#export-parts-list input[type="checkbox"]').forEach((input, index) => { input.checked = objects[index].included; });
  partsStatus.textContent = '';
  updateExport();
}
$('#show-all-objects').onclick = () => {
  for (const object of objects) object.visible = true;
  applyObjectVisibility();
};
$('#select-all-exports').onclick = () => {
  for (const object of objects) object.included = true;
  updateObjectSelection();
};
$('#select-no-exports').onclick = () => {
  for (const object of objects) object.included = false;
  updateObjectSelection();
};

function refreshObjects() {
  objects = compiledMesh?.names.map(name => ({ name, visible: true, included: true })) ?? [];
  const multipleObjects = (compiledMesh?.components.length ?? 0) > 1;
  $('#parts-export').hidden = !multipleObjects;
  $('#rendered-objects').hidden = !objects.length;
  const viewList = $('#view-objects-list');
  viewList.replaceChildren();
  const list = $('#export-parts-list');
  list.replaceChildren();
  partsStatus.textContent = '';
  compiledMesh?.components.forEach((faces, index) => {
    const object = objects[index];
    const viewRow = document.createElement('div');
    viewRow.className = 'export-object';
    const viewLabel = document.createElement('label');
    const visibility = document.createElement('input');
    visibility.type = 'checkbox';
    visibility.checked = true;
    const viewName = document.createElement('span');
    viewName.textContent = object.name;
    visibility.setAttribute('aria-label', `Show ${object.name}`);
    viewLabel.append(visibility, viewName);
    visibility.onchange = () => { object.visible = visibility.checked; applyObjectVisibility(); };
    const viewInfo = document.createElement('span');
    viewInfo.className = 'panel-hint';
    viewInfo.textContent = `${faces.length.toLocaleString()} triangles`;
    viewRow.append(viewLabel, viewInfo);
    viewList.append(viewRow);
    if (!multipleObjects) return;
    const row = document.createElement('div');
    row.className = 'export-object';
    const included = document.createElement('input');
    included.type = 'checkbox';
    included.checked = true;
    included.setAttribute('aria-label', `Export ${object.name}`);
    included.onchange = () => { object.included = included.checked; updateObjectSelection(); };
    const label = document.createElement('label');
    label.append(included, document.createTextNode(object.name));
    const info = document.createElement('span');
    info.className = 'panel-hint';
    info.textContent = `${faces.length.toLocaleString()} triangles`;
    row.append(label, info);
    list.append(row);
  });
  $('#objects-visibility-status').textContent = `${objects.length} of ${objects.length} visible`;
  updateObjectSelection();
}
function refreshModules(preserveVisibility = false) {
  const hiddenIndices = new Set(modules.flatMap((module, index) => hiddenModules.has(module.id) ? [index] : []));
  outlineSource = sourceEditor.value;
  modules = findModules(outlineSource).filter(module => module.name !== 'part');
  hiddenModules.clear();
  if (preserveVisibility) modules.forEach((module, index) => { if (hiddenIndices.has(index)) hiddenModules.add(module.id); });
  const list = $('#modules');
  list.replaceChildren();
  if (!modules.length) list.textContent = 'No modules defined. Edit the source to change primitives or other geometry.';
  for (const module of modules) {
    const row = document.createElement('div');
    row.className = 'module-row';
    const label = document.createElement('label');
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = !hiddenModules.has(module.id);
    toggle.setAttribute('aria-label', `Show ${module.name} (line ${module.line})`);
    label.append(toggle, document.createTextNode(` ${module.name}`));
    toggle.onchange = () => {
      if (toggle.checked) hiddenModules.delete(module.id);
      else hiddenModules.add(module.id);
      renderSource();
    };
    const location = document.createElement('button');
    location.type = 'button';
    location.className = 'module-location';
    location.textContent = `line ${module.line}`;
    location.setAttribute('aria-label', `Edit ${module.name} at line ${module.line}`);
    location.onclick = () => {
      selectTab('source-tab');
      sourceEditor.focus();
      sourceEditor.setSelectionRange(module.start, module.bodyStart);
      sourceEditor.scrollTop = (module.line - 1) * parseFloat(getComputedStyle(sourceEditor).lineHeight);
    };
    row.append(label, location);
    list.append(row);
  }
}

function loadSource(source: string, fileName: string, model?: UrlModel) {
  if ($('#sample').getAttribute('aria-selected') === 'true') selectTab('view');
  sourceEditor.value = source;
  originalSource = model?.source ?? source;
  resetParamsButton.disabled = !findParameters(originalSource).length;
  urlModel = model;
  urlSource = source;
  // Preserve the original link's spelling on load; edits use replaceState.
  if (!model) updateModelUrl();
  else {
    shareHint.hidden = false;
    shareHint.textContent = 'fragment' in model
      ? 'Copy the address bar URL to share this source and its parameter values.'
      : 'Copy the address bar URL to share these parameter values.';
  }
  name = safeName(fileName);
  $('#filename').textContent = name;
  refreshModules();
  paramsPanel.setSource(source);
  renderSource();
}

function renderSource() {
  clearCompactLink();
  ++loadRevision;
  fetchController?.abort();
  if (sourceEditor.value !== urlSource) updateModelUrl();
  if (sourceEditor.value !== outlineSource) refreshModules();
  renderButton.disabled = !sourceEditor.value;
  $('#filename').textContent = name;
  updateExport();
  compile(applyModuleVisibility(sourceEditor.value, modules, hiddenModules));
}

function compile(source: string) {
  stopWorker();
  clearModel();
  errorBox.hidden = true;
  $('#log-panel').hidden = true;
  if (new TextEncoder().encode(source).length > MAX_SOURCE_BYTES) { status.textContent = 'Source too large.'; showError('Source exceeds the 2 MiB limit.'); return; }
  if (!renderer) { showError('WebGL is unavailable. Enable hardware acceleration and reopen the viewer.'); return; }
  status.textContent = 'Starting compiler…';
  const started = performance.now();
  try {
    const job = new Worker(new URL(`./compiler.worker.js?v=${BUILD_VERSION}`, import.meta.url), { type: 'module' });
    worker = job;
    cancelButton.hidden = false;
    compileIndicator.hidden = false;
    const progress = new CompileProgress(started);
    const showProgress = () => {
      const now = performance.now();
      compileProgress.value = progress.value(now);
      compileElapsed.textContent = formatElapsed(now - started);
      if (compileHint.hidden && now - started >= COMPILE_HINT_MS) {
        compileHint.hidden = false;
        // The overlay is decorative to screen readers; announce this once in the live region.
        status.textContent += ' Still working.';
      }
    };
    compileHint.hidden = true;
    showProgress();
    progressTimer = window.setInterval(showProgress, 200);
    viewport.setAttribute('aria-busy', 'true');
    timer = window.setTimeout(() => {
      if (worker !== job) return;
      stopWorker();
      status.textContent = 'Compilation timed out.';
      showError(`Compilation exceeded ${COMPILE_TIMEOUT_MS / 60_000} minutes. Simplify the model or reduce $fn.`);
    }, COMPILE_TIMEOUT_MS);
    job.onmessage = ({ data }: MessageEvent<CompileResult>) => {
      if (worker !== job) return;
      if (data.type === 'status') {
        status.textContent = data.message;
        progress.update(data, performance.now());
        return;
      }
      stopWorker();
      if (data.type === 'error') { status.textContent = 'Compilation failed.'; showError(data.message); return; }
      try {
        const triangles = renderMesh(data);
        compiledMesh = { positions: new Float32Array(data.positions), colors: new Float32Array(data.colors), components: data.components.map(buffer => new Uint32Array(buffer)), names: data.names, namedParts: data.namedParts, hasColors: data.hasColors };
        refreshObjects();
        stl = data.stl;
        threeMf = data.threeMf;
        updateExport();
        status.textContent = `${triangles.toLocaleString()} triangles · ${((performance.now() - started) / 1000).toFixed(1)} s · Compiled locally`;
        $('#log').textContent = data.log;
        $('#log-panel').hidden = !data.log;
      } catch (error) { clearModel(); status.textContent = 'Preview failed.'; showError(error); }
    };
    job.onerror = (event) => {
      if (worker !== job) return;
      stopWorker();
      status.textContent = 'Compiler could not start.';
      showError(`Worker or WebAssembly failed to load. Check the deployment CSP and browser support. ${event.message}`);
    };
    job.postMessage({ source });
  } catch (error) { stopWorker(); status.textContent = 'Compiler could not start.'; showError(error); }
}

fitButton.onclick = fit;
resetParamsButton.onclick = () => {
  sourceEditor.value = resetParameters(sourceEditor.value, originalSource);
  paramsPanel.setSource(sourceEditor.value);
  updateModelUrl();
  refreshModules(true);
  renderSource();
};
cancelButton.onclick = () => { ++loadRevision; fetchController?.abort(); stopWorker(); status.textContent = 'Compilation cancelled.'; };
renderButton.onclick = renderSource;
sourceEditor.oninput = () => {
  ++loadRevision;
  fetchController?.abort();
  stopWorker();
  clearModel();
  errorBox.hidden = true;
  // Source offsets may have moved, so do not reuse visibility ranges after edits.
  refreshModules();
  paramsPanel.setSource(sourceEditor.value);
  updateModelUrl();
  renderButton.disabled = !sourceEditor.value;
  updateExport();
  status.textContent = 'Source changed. Render changes to update the model.';
};
sourceEditor.onkeydown = (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); renderSource(); }
};
function download(bytes: BlobPart, filename: string, mimeType: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
saveSourceButton.onclick = () => {
  const source = portablePartSource(applyModuleVisibility(sourceEditor.value, modules, hiddenModules));
  if (new TextEncoder().encode(source).length > MAX_SOURCE_BYTES) { showError('Source exceeds the 2 MiB limit.'); return; }
  if (embedded) {
    if (exportPending || !canExport) return;
    exportPending = true;
    updateExport();
    const bytes = new TextEncoder().encode(source).buffer;
    send({ type: 'export', bytes, mimeType: 'text/plain', name }, [bytes]);
  } else download(source, name, 'text/plain');
};
copyLinkButton.onclick = async () => {
  clearCompactLink();
  const revision = compactLinkRevision;
  let link: string;
  try {
    link = compactModelUrl(new URL(location.href), applyModuleVisibility(sourceEditor.value, modules, hiddenModules)).href;
  } catch (error) {
    compactLinkStatus.textContent = error instanceof Error ? error.message : String(error);
    return;
  }
  try {
    await navigator.clipboard.writeText(link);
    if (revision === compactLinkRevision) compactLinkStatus.textContent = 'Compact link copied.';
  } catch {
    if (revision !== compactLinkRevision) return;
    compactLink.value = link;
    compactLink.hidden = false;
    compactLink.focus();
    compactLink.select();
    compactLinkStatus.textContent = 'Clipboard unavailable. Copy the selected link below.';
  }
};
function exportModel(format: 'stl' | '3mf') {
  let bytes = format === 'stl' ? stl : threeMf;
  if (!bytes || exportPending || !canExport || !compiledMesh || !objects.some(object => object.included)) return;
  try {
    if (objects.some(object => !object.included)) {
      const { positions, colors, components } = compiledMesh;
      const selected = components.filter((_, index) => objects[index].included);
      const faces = new Uint32Array(selected.reduce((sum, component) => sum + component.length, 0));
      let offset = 0;
      for (const component of selected) { faces.set(component, offset); offset += component.length; }
      const selectedMesh = objectMeshes(positions, colors, [faces], [name])[0];
      if (format === '3mf') bytes = (compiledMesh.namedParts
        ? export3mfObjects(objectMeshes(positions, colors, selected, objects.filter(object => object.included).map(object => object.name)), compiledMesh.hasColors)
        : export3mf(selectedMesh.positions, selectedMesh.colors, undefined, compiledMesh.hasColors)).buffer;
      else {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(selectedMesh.positions, 3));
        const model = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
        try { bytes = new STLExporter().parse(model, { binary: true }).buffer as ArrayBuffer; }
        finally { geometry.dispose(); model.material.dispose(); }
      }
    }
    if (bytes.byteLength > MAX_STL_BYTES) throw new Error('Export exceeds the 64 MiB limit.');
    const filename = name.replace(/\.scad$/i, '') + `.${format}`;
    const mimeType = format === 'stl' ? 'model/stl' : 'model/3mf';
    if (embedded) {
      exportPending = true;
      updateExport();
      // Transfer a copy; keep the original bytes for subsequent exports.
      const copy = bytes.slice(0);
      send({ type: 'export', bytes: copy, mimeType, name: filename }, [copy]);
    } else download(bytes, filename, mimeType);
  } catch (error) {
    showError(error);
  }
}
exportButton.onclick = () => exportModel('stl');
export3mfButton.onclick = () => exportModel('3mf');

function exportObjects() {
  if (!canExport || exportPending || !compiledMesh || compiledMesh.components.length < 2 || !objects.some(object => object.included)) return;
  try {
    const { positions, colors, components } = compiledMesh;
    const selected = components.filter((_, index) => objects[index].included);
    const names = objects.filter(object => object.included).map(object => object.name);
    const bytes = export3mfObjects(objectMeshes(positions, colors, selected, names), compiledMesh.hasColors).buffer;
    if (bytes.byteLength > MAX_STL_BYTES) throw new Error('Object export exceeds the 64 MiB limit.');
    const filename = name.replace(/\.scad$/i, '') + '-multi-object.3mf';
    const mimeType = 'model/3mf';
    if (embedded) {
      exportPending = true;
      updateExport();
      send({ type: 'export', bytes, mimeType, name: filename }, [bytes]);
    } else download(bytes, filename, mimeType);
    partsStatus.textContent = `Exported ${selected.length} object${selected.length === 1 ? '' : 's'} from the compiled layout.`;
  } catch (error) {
    partsStatus.textContent = `Object export failed: ${error instanceof Error ? error.message : error}`;
  }
}
parts3mfButton.onclick = exportObjects;
async function openFile(file: File) {
  const revision = ++loadRevision;
  fetchController?.abort();
  stopWorker(); clearModel();
  try {
    if (!/\.scad$/i.test(file.name)) throw new Error('Choose an OpenSCAD .scad file.');
    if (file.size > MAX_SOURCE_BYTES) throw new Error('Source exceeds the 2 MiB limit.');
    const source = await file.text();
    if (revision === loadRevision) loadSource(source, file.name);
  } catch (error) { if (revision === loadRevision) { status.textContent = 'Could not open file.'; showError(error); } }
}
$('#open-file').onclick = () => $<HTMLInputElement>('#file').click();
$<HTMLInputElement>('#file').onchange = async (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) await openFile(file);
};
if (!embedded) {
  const dropOverlay = $('#drop-overlay');
  let dragDepth = 0;
  const isFileDrag = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
  const resetDrag = () => { dragDepth = 0; dropOverlay.hidden = true; };
  window.addEventListener('dragenter', (event) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepth++;
    dropOverlay.hidden = false;
  });
  window.addEventListener('dragover', (event) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) dropOverlay.hidden = true;
  });
  window.addEventListener('drop', (event) => {
    resetDrag();
    if (!isFileDrag(event)) return;
    event.preventDefault(); // Keep the browser from navigating to the dropped file.
    const files = event.dataTransfer?.files;
    if (files?.length !== 1) { showError('Drop one OpenSCAD .scad file at a time.'); return; }
    void openFile(files[0]);
  });
  window.addEventListener('blur', resetDrag);
}
async function openUrl(value: string) {
  const revision = ++loadRevision;
  fetchController?.abort();
  const controller = new AbortController();
  fetchController = controller;
  stopWorker(); clearModel();
  errorBox.hidden = true;
  status.textContent = 'Fetching OpenSCAD source…';
  cancelButton.hidden = false;
  const timeout = window.setTimeout(() => controller.abort(), 30_000);
  try {
    const url = new URL(value, location.href);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Use an HTTP(S) URL without credentials.');
    const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal });
    if (!response.ok) throw new Error(`Source could not load: HTTP ${response.status}`);
    if (Number(response.headers.get('content-length')) > MAX_SOURCE_BYTES) throw new Error('Source exceeds the 2 MiB limit.');
    const reader = response.body?.getReader();
    if (!reader) throw new Error('The URL returned no source.');
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    while (true) {
      const { value: chunk, done } = await reader.read();
      if (done) break;
      size += chunk.byteLength;
      if (size > MAX_SOURCE_BYTES) { await reader.cancel(); throw new Error('Source exceeds the 2 MiB limit.'); }
      chunks.push(chunk);
    }
    const source = await new Blob(chunks).text();
    let filename = url.pathname.split('/').pop() || 'model.scad';
    try { filename = decodeURIComponent(filename); } catch { /* Keep malformed URL escapes literal. */ }
    if (!/\.scad$/i.test(filename)) filename += '.scad';
    if (revision === loadRevision) {
      let modified: string;
      try { modified = applyUrlParameters(source, modelUrlParameters(new URL(location.href))); }
      catch (error) {
        cancelButton.hidden = true;
        status.textContent = 'Could not apply URL parameters.';
        showError(error);
        return;
      }
      loadSource(modified, filename, { open: value, source });
    }
  } catch (error) {
    if (revision === loadRevision) {
      cancelButton.hidden = true;
      status.textContent = 'Could not open URL.';
      showError(controller.signal.aborted ? 'Source download timed out.' : `${error instanceof Error ? error.message : error} Cross-origin URLs must allow CORS and return raw SCAD source.`);
    }
  } finally { clearTimeout(timeout); }
}
if (embedded) {
  $('#open-file').hidden = true;
  copyLinkButton.hidden = true;
  $('#sample').hidden = true;
  selectTab('view');
  status.textContent = 'Waiting for selected file…';
  window.addEventListener('message', ({ source, origin, data }) => {
    if (source !== window.parent || data?.channel !== channel) return;
    if (parentOrigin != null && origin !== parentOrigin) return;
    parentOrigin = origin;
    if (data.type === 'source' && typeof data.source === 'string' && typeof data.name === 'string') loadSource(data.source, data.name);
    else if (data.type === 'capabilities') { canExport = data.export === true; updateExport(); }
    else if (data.type === 'export-result') {
      exportPending = false;
      updateExport();
      if (data.error) showError(data.error);
    } else if (data.type === 'loading') {
      stopWorker(); clearModel(); errorBox.hidden = true;
      sourceEditor.value = '';
      originalSource = '';
      resetParamsButton.disabled = true;
      refreshModules();
      paramsPanel.setSource('');
      renderButton.disabled = saveSourceButton.disabled = true;
      updateExport();
      $('#log-panel').hidden = true;
      $('#filename').textContent = safeName(data.name);
      status.textContent = 'Reading selected file…';
    } else if (data.type === 'error') { stopWorker(); clearModel(); status.textContent = 'Could not read file.'; showError(data.message); }
  });
}
restoreViewPreferences();
applyBackgroundColor();
try { initializeScene(); }
catch (error) { showError(`3D graphics are unavailable: ${error instanceof Error ? error.message : error}`); }
if (embedded) send({ type: 'ready' });
else {
  const openLink = () => {
    try {
      const source = sourceFromHash(location.hash);
      if (source !== undefined) {
        loadSource(applyUrlParameters(source, modelUrlParameters(new URL(location.href))), 'model.scad', {
          fragment: true, source, compressed: hasCompressedSourceHash(location.hash),
        });
      } else {
        const open = new URLSearchParams(location.search).get('open');
        if (open) void openUrl(open);
      }
    } catch (error) {
      ++loadRevision;
      fetchController?.abort();
      stopWorker(); clearModel();
      status.textContent = 'Could not open source link.';
      showError(error);
    }
  };
  openLink();
  window.addEventListener('hashchange', openLink);
}
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  lastFrameTime = undefined;
  needsRender = true;
  controls?.handleResize();
  if (renderer) renderer.shadowMap.needsUpdate = true;
});
window.addEventListener('pagehide', event => {
  if (event.persisted) return; // A cached page resumes with its scene and controls intact.
  fetchController?.abort();
  stopWorker(); controls?.dispose(); renderer?.setAnimationLoop(null);
  composer?.passes.forEach((pass) => pass.dispose());
  printPlate?.dispose();
  composer?.dispose(); grainTexture?.dispose(); renderer?.dispose();
});
