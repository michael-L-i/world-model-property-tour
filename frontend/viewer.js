import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// ─── DOM refs ────────────────────────────────────────────────────────────────
const canvas        = document.getElementById('viewer-canvas');
const loadingOverlay = document.getElementById('loadingOverlay');
const btnReset      = document.getElementById('btnReset');
const btnRotate     = document.getElementById('btnRotate');
const fileInput     = document.getElementById('fileInput');

// ─── Scene setup ─────────────────────────────────────────────────────────────
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;

const scene  = new THREE.Scene();
scene.background = new THREE.Color(0x0f172a);

// Subtle gradient fog to match the navy background
scene.fog = new THREE.Fog(0x0f172a, 40, 120);

// Camera
const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 500);
camera.position.set(10, 8, 15);

// Controls
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.minDistance = 1;
controls.maxDistance = 80;
controls.maxPolarAngle = Math.PI * 0.88;
controls.target.set(0, 0, 0);

// ─── Lighting ────────────────────────────────────────────────────────────────
// Ambient — fills shadows so the model isn't pitch black
const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
scene.add(ambientLight);

// Main directional — warm sunlight from front-left-top
const sunLight = new THREE.DirectionalLight(0xfff4e0, 1.6);
sunLight.position.set(15, 20, 10);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 0.5;
sunLight.shadow.camera.far = 100;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

// Fill — cool blue from opposite side
const fillLight = new THREE.DirectionalLight(0xd0e8ff, 0.5);
fillLight.position.set(-10, 5, -10);
scene.add(fillLight);

// Hemisphere — sky / ground gradient
const hemiLight = new THREE.HemisphereLight(0xb0c8f0, 0x4a3820, 0.4);
scene.add(hemiLight);

// ─── Grid / ground ──────────────────────────────────────────────────────────
const gridHelper = new THREE.GridHelper(60, 30, 0x1e3a5f, 0x142340);
gridHelper.position.y = -0.01;
scene.add(gridHelper);

// ─── State ───────────────────────────────────────────────────────────────────
let autoRotate    = false;
let defaultTarget = new THREE.Vector3();
let defaultCamPos = new THREE.Vector3();
let currentModel  = null;

// ─── Auto-fit helper ─────────────────────────────────────────────────────────
function fitCameraToModel(model) {
  const box    = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  const size   = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);

  // Move model so its base sits on the grid
  model.position.y -= box.min.y;

  // Recalculate center after repositioning
  box.setFromObject(model);
  box.getCenter(center);

  const fov    = camera.fov * (Math.PI / 180);
  let distance = (maxDim / 2) / Math.tan(fov / 2);
  distance     = Math.max(distance * 1.5, 5);

  // Position camera at an isometric-ish angle
  camera.position.set(
    center.x + distance * 0.7,
    center.y + distance * 0.5,
    center.z + distance * 0.7
  );

  controls.target.copy(center);
  controls.update();

  // Save defaults for reset
  defaultTarget.copy(controls.target);
  defaultCamPos.copy(camera.position);

  // Update shadow camera
  sunLight.shadow.camera.left   = -maxDim;
  sunLight.shadow.camera.right  =  maxDim;
  sunLight.shadow.camera.top    =  maxDim;
  sunLight.shadow.camera.bottom = -maxDim;
  sunLight.shadow.camera.updateProjectionMatrix();
  sunLight.target.position.copy(center);
  scene.add(sunLight.target);

  // Position grid at model base
  gridHelper.position.y = box.min.y + 0.01;
}

// ─── Model loader ────────────────────────────────────────────────────────────
const loader = new GLTFLoader();

function loadModel(url, onSuccess) {
  loadingOverlay.classList.remove('hidden');

  loader.load(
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

      // Enable shadows on all meshes
      currentModel.traverse((child) => {
        if (child.isMesh) {
          child.castShadow    = true;
          child.receiveShadow = true;
          // Boost material quality
          if (child.material) {
            child.material.envMapIntensity = 0.8;
          }
        }
      });

      scene.add(currentModel);
      fitCameraToModel(currentModel);

      // Fade out loading overlay
      loadingOverlay.classList.add('hidden');
      if (onSuccess) onSuccess();
    },
    (xhr) => {
      // Progress — could enhance loading text if desired
    },
    (error) => {
      console.warn('Could not load from', url, '—', error.message);
      if (onSuccess) onSuccess(error); // signal failure so caller can try fallback
    }
  );
}

// ─── Model priority: Marble export → our generated fallback ──────────────────
function loadWithFallback() {
  loadModel('models/scene.glb', (err) => {
    if (err) {
      // Marble export not present yet — use our generated model
      loadModel('../output/apartment.glb', (err2) => {
        if (err2) {
          // No model found at all — show a placeholder message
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
    <p style="font-size:.75rem">Place scene.glb in frontend/models/ or use the Load Model button</p>
  `;
  document.querySelector('.viewer-panel').appendChild(msg);
}

// Start loading
loadWithFallback();

// ─── File picker (load Marble export manually) ────────────────────────────────
fileInput.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  loadModel(url, () => {
    URL.revokeObjectURL(url);
  });
  fileInput.value = ''; // reset so same file can be re-selected
});

// ─── Drag-and-drop on canvas ─────────────────────────────────────────────────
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
  if (file && (file.name.endsWith('.glb') || file.name.endsWith('.gltf'))) {
    const url = URL.createObjectURL(file);
    loadModel(url, () => URL.revokeObjectURL(url));
  }
});

// ─── Toolbar buttons ─────────────────────────────────────────────────────────
btnReset.addEventListener('click', () => {
  camera.position.copy(defaultCamPos);
  controls.target.copy(defaultTarget);
  controls.update();
});

btnRotate.addEventListener('click', () => {
  autoRotate = !autoRotate;
  btnRotate.classList.toggle('active', autoRotate);
  controls.autoRotate = autoRotate;
  controls.autoRotateSpeed = 1.2;
});

// ─── Resize handler ──────────────────────────────────────────────────────────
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

// ─── Render loop ─────────────────────────────────────────────────────────────
function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}

animate();
