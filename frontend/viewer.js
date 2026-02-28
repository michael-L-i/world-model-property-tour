import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { SplatMesh } from '@sparkjsdev/spark';

// ─── DOM refs ────────────────────────────────────────────────────────────────
const canvas         = document.getElementById('viewer-canvas');
const loadingOverlay = document.getElementById('loadingOverlay');
const btnReset       = document.getElementById('btnReset');
const btnRotate      = document.getElementById('btnRotate');
const fpCanvas       = document.getElementById('floorplan-canvas');
const fpCtx          = fpCanvas.getContext('2d');
const fpImg          = document.getElementById('floorplanImg');

// ─── Floorplan overlay config ─────────────────────────────────────────────────
// worldOriginX/Z: 3D world coords that map to the image center.
// worldSpanX/Z:   world units represented across the full image width/height.
const FP_ORIGIN_X = -1;
const FP_ORIGIN_Z = 0;
const FP_SPAN_X   = 12;   // tune: larger = smaller dot movement per step
const FP_SPAN_Z   = 10;
const FP_ANGLE_OFFSET = 80; // degrees — rotate cone to match floorplan orientation
const FP_MARKER_LENGTH = 28;
const FP_MARKER_WIDTH = 13;
const FP_DOT_RADIUS = 6.5;

// ─── Scene setup ─────────────────────────────────────────────────────────────
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f172a);
scene.fog = new THREE.Fog(0x0f172a, 40, 120);

// Camera
const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 500);
camera.position.set(0.55, 1.5, 2.12);

// ─── First-person controls ────────────────────────────────────────────────────
// Click canvas to capture mouse; Escape to release.
const controls = new PointerLockControls(camera, renderer.domElement);
controls.pointerSpeed = 1.75;

// Click-to-lock hint overlay
const lockHint = document.createElement('div');
lockHint.id = 'lockHint';
lockHint.textContent = 'Click to look around · Esc to release · WASD to move';
lockHint.style.cssText = `
  position:absolute;bottom:1rem;left:50%;transform:translateX(-50%);
  background:rgba(0,0,0,.55);color:rgba(255,255,255,.7);
  padding:.35rem .9rem;border-radius:999px;font-size:.75rem;
  pointer-events:none;transition:opacity .3s;
`;
document.querySelector('.viewer-panel')?.appendChild(lockHint);

renderer.domElement.addEventListener('click', () => controls.lock());
controls.addEventListener('lock',   () => { lockHint.style.opacity = '0'; });
controls.addEventListener('unlock', () => { lockHint.style.opacity = '1'; });

// ─── Lighting (used by GLB fallback) ─────────────────────────────────────────
const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
scene.add(ambientLight);

const sunLight = new THREE.DirectionalLight(0xfff4e0, 1.6);
sunLight.position.set(15, 20, 10);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 0.5;
sunLight.shadow.camera.far = 100;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

const fillLight = new THREE.DirectionalLight(0xd0e8ff, 0.5);
fillLight.position.set(-10, 5, -10);
scene.add(fillLight);

const hemiLight = new THREE.HemisphereLight(0xb0c8f0, 0x4a3820, 0.4);
scene.add(hemiLight);

// ─── Grid / ground ───────────────────────────────────────────────────────────
const gridHelper = new THREE.GridHelper(60, 30, 0x1e3a5f, 0x142340);
gridHelper.position.y = -0.01;
scene.add(gridHelper);

// ─── State ───────────────────────────────────────────────────────────────────
let autoRotate    = false;
let defaultCamPos = new THREE.Vector3();
let defaultCamQuat = new THREE.Quaternion();
let currentModel  = null;

// ─── Auto-fit helper (for GLB models) ────────────────────────────────────────
function fitCameraToModel(model) {
  const box    = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  const size   = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);

  model.position.y -= box.min.y;

  box.setFromObject(model);
  box.getCenter(center);

  const fov    = camera.fov * (Math.PI / 180);
  let distance = (maxDim / 2) / Math.tan(fov / 2);
  distance     = Math.max(distance * 1.5, 5);

  camera.position.set(
    center.x + distance * 0.7,
    center.y + distance * 0.5,
    center.z + distance * 0.7
  );
  camera.lookAt(center);

  defaultCamPos.copy(camera.position);
  defaultCamQuat.copy(camera.quaternion);

  sunLight.shadow.camera.left   = -maxDim;
  sunLight.shadow.camera.right  =  maxDim;
  sunLight.shadow.camera.top    =  maxDim;
  sunLight.shadow.camera.bottom = -maxDim;
  sunLight.shadow.camera.updateProjectionMatrix();
  sunLight.target.position.copy(center);
  scene.add(sunLight.target);

  gridHelper.position.y = box.min.y + 0.01;
}

// ─── Splat loader ─────────────────────────────────────────────────────────────
function loadSplat(url) {
  loadingOverlay.classList.remove('hidden');

  if (currentModel) {
    scene.remove(currentModel);
    currentModel = null;
  }

  // Interior-appropriate default camera position (eye height, looking in)
  gridHelper.visible = false;

  const splat = new SplatMesh({ url });
  scene.add(splat);
  currentModel = splat;

  camera.position.set(0, 1.5, 0);
  camera.lookAt(0, 1.5, -1);

  defaultCamPos.copy(camera.position);
  defaultCamQuat.copy(camera.quaternion);

  setTimeout(() => loadingOverlay.classList.add('hidden'), 1500);
}

// ─── GLB loader ───────────────────────────────────────────────────────────────
const gltfLoader = new GLTFLoader();

function loadModel(url, onDone) {
  loadingOverlay.classList.remove('hidden');
  gridHelper.visible = true;

  gltfLoader.load(
    url,
    (gltf) => {
      if (currentModel) {
        scene.remove(currentModel);
        currentModel.traverse((child) => {
          if (child.isMesh) {
            child.geometry.dispose();
            if (child.material) {
              if (Array.isArray(child.material)) {
                child.material.forEach(m => m.dispose());
              } else {
                child.material.dispose();
              }
            }
          }
        });
      }

      currentModel = gltf.scene;

      currentModel.traverse((child) => {
        if (child.isMesh) {
          child.castShadow    = true;
          child.receiveShadow = true;
          if (child.material) child.material.envMapIntensity = 0.8;
        }
      });

      scene.add(currentModel);
      fitCameraToModel(currentModel);
      loadingOverlay.classList.add('hidden');
      if (onDone) onDone();
    },
    undefined,
    (error) => {
      console.warn('Could not load from', url, '—', error.message);
      if (onDone) onDone(error);
    }
  );
}

// ─── Load priority: SPZ splat → GLB → fallback GLB ───────────────────────────
async function loadWithFallback() {
  const spzUrl = 'models/scene.spz';
  const spzOk  = await fetch(spzUrl, { method: 'HEAD' })
    .then(r => r.ok)
    .catch(() => false);

  if (spzOk) {
    loadSplat(spzUrl);
    return;
  }

  loadModel('models/scene.glb', (err) => {
    if (err) {
      loadModel('../output/apartment.glb', (err2) => {
        if (err2) {
          loadingOverlay.classList.add('hidden');
          showNoModelMessage();
        }
      });
    }
  });
}

function showNoModelMessage() {
  const msg = document.createElement('div');
  msg.style.cssText = `
    position:absolute;inset:0;display:flex;flex-direction:column;
    align-items:center;justify-content:center;color:rgba(255,255,255,.4);
    pointer-events:none;gap:.75rem;
  `;
  msg.innerHTML = `
    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
      <polyline points="3.27 6.96 12 12.01 20.73 6.96"/>
      <line x1="12" y1="22.08" x2="12" y2="12"/>
    </svg>
    <p style="font-size:.9rem;font-family:'Playfair Display',serif">Drop your Marble export here</p>
    <p style="font-size:.75rem">Place scene.spz or scene.glb in frontend/models/ or drag a file into the viewer</p>
  `;
  document.querySelector('.viewer-panel').appendChild(msg);
}

loadWithFallback();

// ─── Drag-and-drop ────────────────────────────────────────────────────────────
const viewerPanel = document.querySelector('.viewer-panel');

viewerPanel.addEventListener('dragover', (e) => {
  e.preventDefault();
  viewerPanel.style.outline = '2px solid #c9a227';
});

viewerPanel.addEventListener('dragleave', () => {
  viewerPanel.style.outline = '';
});

viewerPanel.addEventListener('drop', (e) => {
  e.preventDefault();
  viewerPanel.style.outline = '';
  const file = e.dataTransfer.files[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  if (file.name.endsWith('.spz')) {
    loadSplat(url);
  } else if (file.name.endsWith('.glb') || file.name.endsWith('.gltf')) {
    loadModel(url, () => URL.revokeObjectURL(url));
  }
});

// ─── Toolbar buttons ──────────────────────────────────────────────────────────
btnReset.addEventListener('click', () => {
  camera.position.copy(defaultCamPos);
  camera.quaternion.copy(defaultCamQuat);
});

btnRotate.addEventListener('click', () => {
  autoRotate = !autoRotate;
  btnRotate.classList.toggle('active', autoRotate);
});

// ─── Resize handler ───────────────────────────────────────────────────────────
function onResize() {
  const panel  = canvas.parentElement;
  const width  = panel.clientWidth;
  const height = panel.clientHeight;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

const resizeObserver = new ResizeObserver(onResize);
resizeObserver.observe(canvas.parentElement);
onResize();

// ─── Keyboard walk-through ────────────────────────────────────────────────────
const keys = {};
const MOVE_SPEED = 0.08; // units per frame — adjust to taste

document.addEventListener('keydown', (e) => { keys[e.code] = true; });
document.addEventListener('keyup',   (e) => { keys[e.code] = false; });

const _forward = new THREE.Vector3();
const _right   = new THREE.Vector3();
const _delta   = new THREE.Vector3();

function applyKeyMovement() {
  const fwd  = keys['ArrowUp']    || keys['KeyW'];
  const back = keys['ArrowDown']  || keys['KeyS'];
  const left = keys['ArrowLeft']  || keys['KeyA'];
  const rgt  = keys['ArrowRight'] || keys['KeyD'];

  if (!fwd && !back && !left && !rgt) return;

  // Forward = horizontal component of where the camera is looking
  camera.getWorldDirection(_forward);
  _forward.y = 0;
  _forward.normalize();

  // Right = cross of forward and world up
  _right.crossVectors(_forward, camera.up).normalize();

  _delta.set(0, 0, 0);
  if (fwd)  _delta.addScaledVector(_forward,  MOVE_SPEED);
  if (back) _delta.addScaledVector(_forward, -MOVE_SPEED);
  if (rgt)  _delta.addScaledVector(_right,    MOVE_SPEED);
  if (left) _delta.addScaledVector(_right,   -MOVE_SPEED);

  camera.position.add(_delta);
}

// ─── Floorplan overlay ────────────────────────────────────────────────────────
new ResizeObserver(() => {
  fpCanvas.width  = fpCanvas.offsetWidth;
  fpCanvas.height = fpCanvas.offsetHeight;
}).observe(fpCanvas);

function getImageRenderBounds() {
  if (!fpImg.complete || !fpImg.naturalWidth) return null;
  const canvasRect = fpCanvas.getBoundingClientRect();
  const scaleX = canvasRect.width  ? fpCanvas.width  / canvasRect.width  : 1;
  const scaleY = canvasRect.height ? fpCanvas.height / canvasRect.height : 1;
  const pad = parseFloat(getComputedStyle(fpImg).paddingLeft) * scaleX;
  const padT = parseFloat(getComputedStyle(fpImg).paddingTop) * scaleY;
  const areaW = fpCanvas.width  - 2 * pad;
  const areaH = fpCanvas.height - 2 * padT;
  const ratio = fpImg.naturalWidth / fpImg.naturalHeight;
  let rw, rh, rx, ry;
  if (ratio > areaW / areaH) {
    rw = areaW;  rh = areaW / ratio;
    rx = pad;    ry = padT + (areaH - rh) / 2;
  } else {
    rh = areaH;  rw = areaH * ratio;
    ry = padT;   rx = pad + (areaW - rw) / 2;
  }
  return { x: rx, y: ry, w: rw, h: rh };
}

const _fpDir = new THREE.Vector3();

function drawFloorplanMarker() {
  fpCtx.clearRect(0, 0, fpCanvas.width, fpCanvas.height);
  const bounds = getImageRenderBounds();
  if (!bounds) return;
  const { x, y, w, h } = bounds;

  const cu   = (camera.position.x - FP_ORIGIN_X) / FP_SPAN_X;
  const cv   = (camera.position.z - FP_ORIGIN_Z) / FP_SPAN_Z;
  const rad  = FP_ANGLE_OFFSET * (Math.PI / 180);
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const u  = 0.5 + cu * cosA - cv * sinA;
  const v  = 0.5 + cu * sinA + cv * cosA;
  const px = x + u * w;
  const py = y + v * h;

  camera.getWorldDirection(_fpDir);
  const angle = Math.atan2(_fpDir.x, -_fpDir.z) + FP_ANGLE_OFFSET * (Math.PI / 180);

  // Direction cone
  fpCtx.save();
  fpCtx.translate(px, py);
  fpCtx.rotate(angle);
  fpCtx.beginPath();
  fpCtx.moveTo(0, 0);
  fpCtx.lineTo(-FP_MARKER_WIDTH, -FP_MARKER_LENGTH);
  fpCtx.lineTo(FP_MARKER_WIDTH, -FP_MARKER_LENGTH);
  fpCtx.closePath();
  fpCtx.fillStyle   = 'rgba(201, 162, 39, 0.35)';
  fpCtx.strokeStyle = 'rgba(201, 162, 39, 0.9)';
  fpCtx.lineWidth   = 1.5;
  fpCtx.fill();
  fpCtx.stroke();
  fpCtx.restore();

  // Position dot
  fpCtx.beginPath();
  fpCtx.arc(px, py, FP_DOT_RADIUS, 0, Math.PI * 2);
  fpCtx.fillStyle   = '#c9a227';
  fpCtx.strokeStyle = '#ffffff';
  fpCtx.lineWidth   = 1.8;
  fpCtx.fill();
  fpCtx.stroke();
}

fpCanvas.addEventListener('click', (e) => {
  const rect = fpCanvas.getBoundingClientRect();
  const cx = (e.clientX - rect.left) * (fpCanvas.width  / rect.width);
  const cy = (e.clientY - rect.top)  * (fpCanvas.height / rect.height);
  const bounds = getImageRenderBounds();
  if (!bounds) return;
  const { x, y, w, h } = bounds;
  if (cx < x || cx > x + w || cy < y || cy > y + h) return;
  const cu  = (cx - x) / w - 0.5;
  const cv  = (cy - y) / h - 0.5;
  const rad  = FP_ANGLE_OFFSET * (Math.PI / 180);
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  // Inverse rotation (negate angle) to get back to world coords
  camera.position.x = FP_ORIGIN_X + (cu * cosA + cv * sinA) * FP_SPAN_X;
  camera.position.z = FP_ORIGIN_Z + (cv * cosA - cu * sinA) * FP_SPAN_Z;
  if (controls.isLocked) controls.unlock();
});

// ─── Render loop ──────────────────────────────────────────────────────────────
const AUTO_ROTATE_SPEED = 0.005; // radians per frame

function animate() {
  requestAnimationFrame(animate);
  applyKeyMovement();
  if (autoRotate) camera.rotation.y += AUTO_ROTATE_SPEED;
  renderer.render(scene, camera);
  drawFloorplanMarker();
}

animate();
