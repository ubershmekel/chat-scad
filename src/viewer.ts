import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { COMPILE_TIMEOUT_MS, MAX_SOURCE_BYTES, safeName } from './shared.js';
import type { CompileResult } from './shared.js';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const viewport = $('#viewport');
const status = $('#status');
const errorBox = $('#error');
const exportButton = $<HTMLButtonElement>('#export');
const fitButton = $<HTMLButtonElement>('#fit');
const cancelButton = $<HTMLButtonElement>('#cancel');
const embedded = new URLSearchParams(location.search).has('embedded');
const channel = location.hash.slice(1);
let parentOrigin: string | undefined;
let canExport = !embedded;
let exportPending = false;
let stl: ArrayBuffer | undefined;
let name = 'model.scad';
let worker: Worker | undefined;
let timer: number | undefined;
let loadRevision = 0;
let mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | undefined;
let renderer: THREE.WebGLRenderer | undefined;
let controls: OrbitControls | undefined;
let composer: EffectComposer | undefined;
let cavityShading: GTAOPass | undefined;
let needsRender = true;
let camera: THREE.PerspectiveCamera;
let scene: THREE.Scene;

function showError(error: unknown) {
  errorBox.textContent = error instanceof Error ? error.message : String(error);
  errorBox.hidden = false;
}
function send(payload: Record<string, unknown>, transfer: Transferable[] = []) {
  // Some MCP hosts give their app an opaque origin. The random per-view channel
  // and exact WindowProxy check bind this exchange when targetOrigin is '*'.
  window.parent.postMessage({ ...payload, channel }, parentOrigin && parentOrigin !== 'null' ? parentOrigin : '*', transfer);
}

function initializeScene() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#111923');
  camera = new THREE.PerspectiveCamera(40, 1, 0.01, 10000);
  camera.up.set(0, 0, 1); // OpenSCAD uses Z up.
  camera.position.set(80, -100, 75);
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  viewport.append(renderer.domElement);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  const light = new THREE.HemisphereLight(0xe7f0ff, 0x8798ab, 1.8);
  light.position.set(0, 0, 100);
  scene.add(light);
  const key = new THREE.DirectionalLight(0xffffff, 2.5);
  key.position.set(1, -2, 3);
  scene.add(key);
  // Grazing inspection light: recess walls cast shadows onto their floors.
  const fill = new THREE.DirectionalLight(0xe8f3ff, 4.5);
  fill.castShadow = true;
  fill.shadow.mapSize.set(2048, 2048);
  fill.shadow.bias = -0.0003;
  scene.add(fill, fill.target, camera);
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  cavityShading = new GTAOPass(scene, camera);
  cavityShading.updateGtaoMaterial({ radius: 1, thickness: 2, scale: 3, samples: 32, distanceExponent: 1.5 });
  cavityShading.updatePdMaterial({ radius: 4 });
  composer.addPass(cavityShading);
  composer.addPass(new OutputPass());
  const resize = () => {
    if (!renderer) return;
    const width = Math.max(1, viewport.clientWidth);
    const height = Math.max(1, viewport.clientHeight);
    renderer.setSize(width, height, false);
    composer?.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (mesh) fit();
    needsRender = true;
  };
  new ResizeObserver(resize).observe(viewport);
  resize();
  renderer.setAnimationLoop(() => {
    if (controls?.update() || needsRender) {
      const radius = Math.max(mesh?.geometry.boundingSphere?.radius ?? 1, 0.000001);
      fill.position.set(-3, 4, 1.5).applyQuaternion(camera.quaternion).multiplyScalar(radius);
      fill.shadow.normalBias = radius * 0.001;
      const shadowCamera = fill.shadow.camera;
      shadowCamera.left = shadowCamera.bottom = -radius * 1.1;
      shadowCamera.right = shadowCamera.top = radius * 1.1;
      shadowCamera.near = radius * 0.01;
      shadowCamera.far = radius * 12;
      shadowCamera.updateProjectionMatrix();
      composer?.render();
      needsRender = false;
    }
  });
  renderer.domElement.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    stopWorker();
    stl = undefined;
    updateExport();
    fitButton.disabled = true;
    showError('The graphics context was lost. Reopen the viewer to continue.');
  });
}

function clearModel() {
  if (mesh) {
    scene.remove(mesh);
    mesh.geometry.dispose();
    mesh.material.dispose();
    mesh = undefined;
  }
  stl = undefined;
  fitButton.disabled = true;
  updateExport();
  needsRender = true;
}
function fit() {
  if (!mesh || !controls) return;
  const sphere = mesh.geometry.boundingSphere!;
  const vertical = THREE.MathUtils.degToRad(camera.fov / 2);
  const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
  const distance = Math.max(sphere.radius, 0.001) / Math.sin(Math.min(vertical, horizontal)) * 1.15;
  const direction = camera.position.clone().sub(controls.target).normalize();
  if (!direction.lengthSq()) direction.set(1, -1.5, 1).normalize();
  controls.target.set(0, 0, 0);
  camera.position.copy(direction.multiplyScalar(distance));
  // A tiny near plane loses the depth precision needed for shallow engravings.
  camera.near = Math.max(sphere.radius * 0.01, 0.000001);
  camera.far = distance * 50;
  camera.updateProjectionMatrix();
  controls.minDistance = Math.max(sphere.radius * 0.05, 0.0001);
  controls.maxDistance = distance * 30;
  controls.update();
  needsRender = true;
}
function renderSTL(buffer: ArrayBuffer) {
  const geometry = new STLLoader().parse(buffer);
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
  cavityShading?.updateGtaoMaterial({ radius: radius * 0.08, thickness: radius * 0.16 });
  cavityShading?.updatePdMaterial({ depthPhi: radius * 0.002 });
  geometry.computeVertexNormals();
  mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x6ccada, roughness: 0.85, metalness: 0, side: THREE.DoubleSide }));
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  fitButton.disabled = false;
  fit();
  return positions.count / 3;
}
function stopWorker() {
  worker?.terminate();
  worker = undefined;
  clearTimeout(timer);
  timer = undefined;
  cancelButton.hidden = true;
}
function updateExport() {
  exportButton.disabled = !stl || !canExport || exportPending;
  exportButton.title = canExport ? '' : 'This host does not support file downloads. Use the standalone viewer to export.';
}
function compile(source: string, fileName: string) {
  stopWorker();
  clearModel();
  errorBox.hidden = true;
  $('#log-panel').hidden = true;
  name = safeName(fileName);
  $('#filename').textContent = name;
  $('#source').textContent = source;
  if (new TextEncoder().encode(source).length > MAX_SOURCE_BYTES) { showError('Source exceeds the 2 MiB limit.'); return; }
  if (!renderer) { showError('WebGL is unavailable. Enable hardware acceleration and reopen the viewer.'); return; }
  status.textContent = 'Starting compiler…';
  const started = performance.now();
  try {
    const job = new Worker(new URL('./compiler.worker.js', import.meta.url), { type: 'module' });
    worker = job;
    cancelButton.hidden = false;
    timer = window.setTimeout(() => {
      if (worker !== job) return;
      stopWorker();
      status.textContent = 'Compilation timed out.';
      showError('Compilation exceeded 60 seconds. Simplify the model or reduce $fn.');
    }, COMPILE_TIMEOUT_MS);
    job.onmessage = ({ data }: MessageEvent<CompileResult>) => {
      if (worker !== job) return;
      if (data.type === 'status') { status.textContent = data.message; return; }
      stopWorker();
      if (data.type === 'error') { status.textContent = 'Compilation failed.'; showError(data.message); return; }
      try {
        const triangles = renderSTL(data.stl);
        stl = data.stl;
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
cancelButton.onclick = () => { stopWorker(); status.textContent = 'Compilation cancelled.'; };
exportButton.onclick = () => {
  if (!stl || exportPending) return;
  const filename = name.replace(/\.scad$/i, '') + '.stl';
  if (embedded) {
    exportPending = true;
    updateExport();
    // Transfer a copy; keep the compiled STL for subsequent exports.
    const copy = stl.slice(0);
    send({ type: 'export', stl: copy, name: filename }, [copy]);
  } else {
    const url = URL.createObjectURL(new Blob([stl], { type: 'model/stl' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
};
async function openFile(file: File) {
  const revision = ++loadRevision;
  stopWorker(); clearModel();
  try {
    if (!/\.scad$/i.test(file.name)) throw new Error('Choose an OpenSCAD .scad file.');
    if (file.size > MAX_SOURCE_BYTES) throw new Error('Source exceeds the 2 MiB limit.');
    const source = await file.text();
    if (revision === loadRevision) compile(source, file.name);
  } catch (error) { if (revision === loadRevision) { status.textContent = 'Could not open file.'; showError(error); } }
}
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
$('#sample').onclick = async () => {
  const revision = ++loadRevision;
  stopWorker(); clearModel();
  try {
    const response = await fetch('/bracket.scad');
    if (!response.ok) throw new Error(`Sample could not load: HTTP ${response.status}`);
    const source = await response.text();
    if (revision === loadRevision) compile(source, 'bracket.scad');
  } catch (error) { if (revision === loadRevision) showError(error); }
};
if (embedded) {
  $('#open-label').hidden = true;
  $('#sample').hidden = true;
  status.textContent = 'Waiting for selected file…';
  window.addEventListener('message', ({ source, origin, data }) => {
    if (source !== window.parent || data?.channel !== channel) return;
    if (parentOrigin != null && origin !== parentOrigin) return;
    parentOrigin = origin;
    if (data.type === 'source' && typeof data.source === 'string' && typeof data.name === 'string') compile(data.source, data.name);
    else if (data.type === 'capabilities') { canExport = data.export === true; updateExport(); }
    else if (data.type === 'export-result') {
      exportPending = false;
      updateExport();
      if (data.error) showError(data.error);
    } else if (data.type === 'loading') {
      stopWorker(); clearModel(); errorBox.hidden = true;
      $('#source').textContent = '';
      $('#log-panel').hidden = true;
      $('#filename').textContent = safeName(data.name);
      status.textContent = 'Reading selected file…';
    } else if (data.type === 'error') { stopWorker(); clearModel(); status.textContent = 'Could not read file.'; showError(data.message); }
  });
}
try { initializeScene(); }
catch (error) { showError(`3D graphics are unavailable: ${error instanceof Error ? error.message : error}`); }
if (embedded) send({ type: 'ready' });
window.addEventListener('pagehide', () => {
  stopWorker(); controls?.dispose(); renderer?.setAnimationLoop(null);
  composer?.passes.forEach((pass) => pass.dispose());
  composer?.dispose(); renderer?.dispose();
});
