import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RotateCcw } from 'lucide-react';
import { sampleDemHeight } from '../science/physicsEngine';
import type {
  DispersionCell,
  LunarSiteDefinition,
  TimeSeriesPoint,
} from '../science/types';

interface ThreeTerrainViewerProps {
  site: LunarSiteDefinition;
  dispersionGrid: DispersionCell[];
  selectedCellIndex: number;
  mastHeightM: number;
  currentPoint: TimeSeriesPoint;
  onSelectCell: (cellIndex: number) => void;
}

const CELL_COLORS: Record<string, number> = {
  SAFE: 0x059669,
  MARGINAL: 0xd97706,
  MISSION_LOSS_TRAP: 0xe11d48,
};

function createRegolithTextures(): {
  albedoMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  // Deterministic pseudo-random regolith speckle + micro-pitting
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < size * size; i++) {
    const n = rand();
    const shade = Math.floor(114 + (n - 0.5) * 48);
    const idx = i * 4;
    aImg.data[idx] = shade - 4;
    aImg.data[idx + 1] = shade;
    aImg.data[idx + 2] = Math.min(255, shade + 12);
    aImg.data[idx + 3] = 255;

    const bump = Math.floor(128 + (n - 0.5) * 110);
    bImg.data[idx] = bump;
    bImg.data[idx + 1] = bump;
    bImg.data[idx + 2] = bump;
    bImg.data[idx + 3] = 255;
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  // Add subtle micro-craters to bump map
  for (let c = 0; c < 42; c++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 3 + rand() * 11;
    const grad = bCtx.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(0, 'rgba(30,30,30,0.45)');
    grad.addColorStop(0.75, 'rgba(210,210,210,0.28)');
    grad.addColorStop(1, 'rgba(128,128,128,0)');
    bCtx.fillStyle = grad;
    bCtx.beginPath();
    bCtx.arc(cx, cy, r, 0, Math.PI * 2);
    bCtx.fill();
  }

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.RepeatWrapping;
  albedoMap.repeat.set(8, 8);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(8, 8);

  return { albedoMap, bumpMap };
}

function buildCompositeLander(): {
  root: THREE.Group;
  mastMesh: THREE.Mesh;
  sensorHead: THREE.Group;
  dishPivot: THREE.Group;
  beaconMat: THREE.MeshStandardMaterial;
} {
  const root = new THREE.Group();

  const kaptonGoldMat = new THREE.MeshStandardMaterial({
    color: 0xd4a428,
    metalness: 0.85,
    roughness: 0.28,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.72,
    roughness: 0.42,
  });
  const darkCarbonMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.35,
    roughness: 0.72,
  });
  const solarPanelMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e3a8a,
    metalness: 0.2,
    roughness: 0.18,
    clearcoat: 0.9,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.4,
    roughness: 0.2,
    metalness: 0.1,
  });

  // 1. Soft Contact Shadow Disc at y = 0.05
  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(7.5, 24),
    new THREE.MeshBasicMaterial({
      color: 0x020305,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.05;
  root.add(shadowDisc);

  // 2. Descent Engine Bell Nozzle (LatheGeometry)
  const bellPoints = [
    new THREE.Vector2(0.4, 0.3),
    new THREE.Vector2(1.4, 0.4),
    new THREE.Vector2(1.0, 1.3),
    new THREE.Vector2(0.7, 2.0),
  ];
  const bellGeo = new THREE.LatheGeometry(bellPoints, 16);
  const bellMesh = new THREE.Mesh(bellGeo, darkCarbonMat);
  bellMesh.castShadow = true;
  root.add(bellMesh);

  // 3. Octagonal Kapton Gold Descent Bus (Primary Silhouette)
  const hullGeo = new THREE.CylinderGeometry(3.1, 3.4, 3.2, 8);
  const hullMesh = new THREE.Mesh(hullGeo, kaptonGoldMat);
  hullMesh.position.y = 3.4;
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  root.add(hullMesh);

  // 4. Titanium Upper Instrument Deck
  const deckGeo = new THREE.CylinderGeometry(3.25, 3.25, 0.45, 8);
  const deckMesh = new THREE.Mesh(deckGeo, titaniumMat);
  deckMesh.position.y = 5.15;
  deckMesh.castShadow = true;
  root.add(deckMesh);

  // 5. Four Articulated Landing Legs + Footpads grounded at y=0
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 1.0, 0.25, 12),
      titaniumMat
    );
    pad.position.set(cos * 5.2, 0.125, sin * 5.2);
    pad.castShadow = true;
    root.add(pad);

    const strut = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.16, 4.4, 8),
      darkCarbonMat
    );
    strut.position.set(cos * 4.0, 2.0, sin * 4.0);
    strut.lookAt(cos * 5.2, 0.25, sin * 5.2);
    strut.rotateX(Math.PI / 2);
    strut.castShadow = true;
    root.add(strut);
  }

  // 6. Dual Vertical/Canted Polar Solar Array Wings
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 3.6, 4.2),
      solarPanelMat
    );
    wing.position.set(side * 3.85, 3.8, 0);
    wing.rotation.z = side * -0.18;
    wing.castShadow = true;
    root.add(wing);
  }

  // 7. Gimbaled High-Gain Parabolic Dish Antenna
  const dishPivot = new THREE.Group();
  dishPivot.position.set(-1.6, 5.5, 1.4);
  const dishPoints = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.7, 0.15),
    new THREE.Vector2(1.35, 0.55),
  ];
  const dishMesh = new THREE.Mesh(
    new THREE.LatheGeometry(dishPoints, 18),
    titaniumMat
  );
  dishMesh.rotation.x = Math.PI / 2;
  dishMesh.castShadow = true;
  dishPivot.add(dishMesh);
  root.add(dishPivot);

  // 8. Telescoping Mast (unit height 1.0 scaled dynamically by mastHeightM)
  const mastGeo = new THREE.CylinderGeometry(0.14, 0.2, 1.0, 10);
  mastGeo.translate(0, 0.5, 0);
  const mastMesh = new THREE.Mesh(mastGeo, titaniumMat);
  mastMesh.position.set(0, 5.35, 0);
  mastMesh.castShadow = true;
  root.add(mastMesh);

  // 9. Optical / Solar Sensor Mast Head + Beacon
  const sensorHead = new THREE.Group();
  sensorHead.position.set(0, 5.35 + 3.0, 0);
  const headBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.85, 0.6, 0.85),
    darkCarbonMat
  );
  headBox.castShadow = true;
  sensorHead.add(headBox);

  const beaconRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.52, 0.08, 8, 18),
    beaconMat
  );
  beaconRing.rotation.x = Math.PI / 2;
  beaconRing.position.y = 0.35;
  sensorHead.add(beaconRing);
  root.add(sensorHead);

  return { root, mastMesh, sensorHead, dishPivot, beaconMat };
}

export const ThreeTerrainViewer: React.FC<ThreeTerrainViewerProps> = ({
  site,
  dispersionGrid,
  selectedCellIndex,
  mastHeightM,
  currentPoint,
  onSelectCell,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const onSelectCellRef = useRef(onSelectCell);
  onSelectCellRef.current = onSelectCell;

  // Refs holding live scene handles so state updates never tear down WebGLRenderer
  const sceneHandlesRef = useRef<{
    terrainMesh: THREE.Mesh;
    terrainGeo: THREE.PlaneGeometry;
    landerGroup: THREE.Group;
    mastMesh: THREE.Mesh;
    sensorHead: THREE.Group;
    dishPivot: THREE.Group;
    beaconMat: THREE.MeshStandardMaterial;
    sunLight: THREE.DirectionalLight;
    sunMarker: THREE.Mesh;
    cellMeshes: THREE.Mesh[];
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    targetLanderPos: THREE.Vector3;
    targetCameraOffset: THREE.Vector3;
    isTransitioning: boolean;
    siteRef: LunarSiteDefinition;
    requestRender: () => void;
    resetCamera: () => void;
  } | null>(null);

  // Mount WebGLRenderer & Scene ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Probe Software WebGL (SwiftShader / llvmpipe / WARP)
    const isSoftwareGl = (() => {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        stencil: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL2 context unavailable on this device.');
      return;
    }

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(260, container.clientHeight);
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xe3ebf5);
    scene.fog = new THREE.FogExp2(0xe3ebf5, 0.00095);

    // Mandatory RoomEnvironment for metallic lander PBR reflections
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 1, 2400);
    camera.position.set(125, 86, 145);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.autoRotate = false;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minDistance = 45;
    controls.maxDistance = 580;
    controls.target.set(0, 0, 0);

    // Three-point polar lighting rig: strong grazing Sun + crisp cool shadow fill
    const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x475569, 0.46);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfffbeb, 3.35);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.normalBias = 0.04;
    sunLight.shadow.bias = -0.00015;
    const d = 320;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 1600;
    scene.add(sunLight);
    scene.add(sunLight.target);

    // Subtle visual solar vector indicator sphere on sky dome
    const sunMarker = new THREE.Mesh(
      new THREE.SphereGeometry(9, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b })
    );
    scene.add(sunMarker);

    // Outer continuous lunar horizon plain (prevents any gap or floating slab)
    const skirtGeo = new THREE.PlaneGeometry(2400, 2400, 16, 16);
    skirtGeo.rotateX(-Math.PI / 2);
    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0xaab9cc,
      roughness: 0.94,
      metalness: 0.02,
    });
    const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
    skirtMesh.position.y = -8.0;
    skirtMesh.receiveShadow = true;
    scene.add(skirtMesh);

    // 100x100 LOLA 5m/px Terrain Mesh (500m x 500m)
    const { albedoMap, bumpMap } = createRegolithTextures();
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    albedoMap.anisotropy = maxAniso;
    bumpMap.anisotropy = maxAniso;

    const terrainGeo = new THREE.PlaneGeometry(500, 500, 100, 100);
    terrainGeo.rotateX(-Math.PI / 2);
    const terrainMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: albedoMap,
      bumpMap,
      bumpScale: 3.6,
      roughness: 0.92,
      metalness: 0.04,
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.castShadow = true;
    terrainMesh.receiveShadow = true;
    scene.add(terrainMesh);

    // Composite CLPS Lander
    const lander = buildCompositeLander();
    scene.add(lander.root);

    // Interactive 5x5 Dispersion Grid Markers
    const cellGeo = new THREE.BoxGeometry(58, 1.4, 58);
    const cellMeshes: THREE.Mesh[] = [];
    const offsets = [-200, -100, 0, 100, 200];

    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 5; col++) {
        const idx = row * 5 + col;
        const mat = new THREE.MeshStandardMaterial({
          color: 0x10b981,
          emissive: 0x10b981,
          emissiveIntensity: 0.35,
          transparent: true,
          opacity: 0.28,
          roughness: 0.5,
          metalness: 0.1,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        });
        const mesh = new THREE.Mesh(cellGeo, mat);
        mesh.position.set(offsets[col], 0.5, offsets[row]);
        mesh.userData.cellIndex = idx;
        mesh.layers.enable(1);
        scene.add(mesh);
        cellMeshes.push(mesh);
      }
    }

    // Studio sky reference points (subtle cool-slate atmospheric ticks)
    const starCount = 120;
    const starGeo = new THREE.SphereGeometry(0.9, 6, 6);
    const starMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8 });
    const stars = new THREE.InstancedMesh(starGeo, starMat, starCount);
    const dummy = new THREE.Object3D();
    let sSeed = 42;
    const sRand = () => {
      sSeed = (sSeed * 48271) % 2147483647;
      return (sSeed - 1) / 2147483646;
    };
    for (let i = 0; i < starCount; i++) {
      const theta = sRand() * Math.PI * 2;
      const phi = sRand() * Math.PI * 0.45;
      const r = 950 + sRand() * 250;
      dummy.position.set(
        r * Math.cos(theta) * Math.cos(phi),
        Math.max(40, r * Math.sin(phi)),
        r * Math.sin(theta) * Math.cos(phi)
      );
      const scale = 0.5 + sRand() * 0.8;
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      stars.setMatrixAt(i, dummy.matrix);
    }
    stars.computeBoundingSphere();
    scene.add(stars);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // On-demand render scheduler + software-WebGL afterDraw pacing
    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let lastTransitionTime = performance.now();

    const targetLanderPos = new THREE.Vector3(0, 0, 0);
    const targetCameraOffset = new THREE.Vector3(175, 130, 210);

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;

        const now = performance.now();
        const dt = Math.min(0.05, (now - lastTransitionTime) / 1000);
        lastTransitionTime = now;

        const handles = sceneHandlesRef.current;
        let stillMoving = false;
        if (handles && handles.isTransitioning) {
          const lambda = 7.0;
          lander.root.position.x = THREE.MathUtils.damp(
            lander.root.position.x,
            handles.targetLanderPos.x,
            lambda,
            dt
          );
          lander.root.position.y = THREE.MathUtils.damp(
            lander.root.position.y,
            handles.targetLanderPos.y,
            lambda,
            dt
          );
          lander.root.position.z = THREE.MathUtils.damp(
            lander.root.position.z,
            handles.targetLanderPos.z,
            lambda,
            dt
          );
          controls.target.x = THREE.MathUtils.damp(
            controls.target.x,
            handles.targetLanderPos.x,
            lambda,
            dt
          );
          controls.target.y = THREE.MathUtils.damp(
            controls.target.y,
            handles.targetLanderPos.y + 4,
            lambda,
            dt
          );
          controls.target.z = THREE.MathUtils.damp(
            controls.target.z,
            handles.targetLanderPos.z,
            lambda,
            dt
          );

          if (lander.root.position.distanceTo(handles.targetLanderPos) < 0.25) {
            lander.root.position.copy(handles.targetLanderPos);
            handles.isTransitioning = false;
          } else {
            stillMoving = true;
          }
        }

        const dampingActive = controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || stillMoving || (!isSoftwareGl && dampingActive)) {
            requestRender();
          }
        };

        if (isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    }

    const onControlChange = () => requestRender();
    const onControlStart = () => {
      if (sceneHandlesRef.current) {
        sceneHandlesRef.current.isTransitioning = false;
      }
    };
    controls.addEventListener('change', onControlChange);
    controls.addEventListener('start', onControlStart);

    // Raycasting for clicking 5x5 cells in 3D viewport
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) {
        return; // Ignore orbit drags
      }
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(cellMeshes, false);
      if (hits.length > 0) {
        const idx = hits[0].object.userData.cellIndex;
        if (typeof idx === 'number') {
          onSelectCellRef.current(idx);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const handleResize = () => {
      if (!container || disposed) return;
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(260, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    const resetCamera = () => {
      const h = sceneHandlesRef.current;
      if (!h) return;
      h.isTransitioning = false;
      controls.target.set(
        h.targetLanderPos.x,
        h.targetLanderPos.y + 4,
        h.targetLanderPos.z
      );
      camera.position.set(
        h.targetLanderPos.x + 125,
        h.targetLanderPos.y + 86,
        h.targetLanderPos.z + 145
      );
      controls.update();
      requestRender();
    };

    sceneHandlesRef.current = {
      terrainMesh,
      terrainGeo,
      landerGroup: lander.root,
      mastMesh: lander.mastMesh,
      sensorHead: lander.sensorHead,
      dishPivot: lander.dishPivot,
      beaconMat: lander.beaconMat,
      sunLight,
      sunMarker,
      cellMeshes,
      camera,
      controls,
      targetLanderPos,
      targetCameraOffset,
      isTransitioning: false,
      siteRef: site,
      requestRender,
      resetCamera,
    };

    // Context loss safety
    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglError('3D WebGL context lost. Reload to restore.');
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', onControlChange);
      controls.removeEventListener('start', onControlStart);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      terrainGeo.dispose();
      terrainMat.dispose();
      albedoMap.dispose();
      bumpMap.dispose();
      skirtGeo.dispose();
      skirtMat.dispose();
      cellGeo.dispose();
      cellMeshes.forEach((m) => (m.material as THREE.Material).dispose());
      starGeo.dispose();
      starMat.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneHandlesRef.current = null;
    };
  }, []);

  // Update Terrain Geometry when Site changes
  useEffect(() => {
    const h = sceneHandlesRef.current;
    if (!h) return;
    h.siteRef = site;

    const posAttr = h.terrainGeo.attributes.position as THREE.BufferAttribute;
    // PlaneGeometry(500, 500, 100, 100) after rotateX(-PI/2) has 101x101 vertices:
    // X goes -250..+250, Z goes -250..+250
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      let elev = sampleDemHeight(site.demGrid101, vx, -vz);
      // Taper outer 22m perimeter smoothly to meet the -8m continuous lunar plain
      const edgeDist = Math.max(Math.abs(vx), Math.abs(vz));
      if (edgeDist > 228) {
        const t = Math.min(1, (edgeDist - 228) / 22);
        elev = elev * (1 - t) + -8.0 * t;
      }
      posAttr.setY(i, elev);
    }
    posAttr.needsUpdate = true;
    h.terrainGeo.computeVertexNormals();
    h.terrainGeo.computeBoundingSphere();

    h.requestRender();
  }, [site]);

  // Update Lander position, Mast height, Dispersion colors, and Grazing Sun/Earth vectors
  useEffect(() => {
    const h = sceneHandlesRef.current;
    if (!h) return;

    // 1. Update 5x5 cell overlay elevations and safety colors
    dispersionGrid.forEach((cell, idx) => {
      const mesh = h.cellMeshes[idx];
      if (!mesh) return;
      const worldX = cell.dxM;
      const worldZ = -cell.dyM;
      const groundY = sampleDemHeight(site.demGrid101, cell.dxM, cell.dyM);
      mesh.position.set(worldX, groundY + 0.5, worldZ);

      const mat = mesh.material as THREE.MeshStandardMaterial;
      const hex = CELL_COLORS[cell.status] ?? 0x38bdf8;
      mat.color.setHex(hex);
      mat.emissive.setHex(hex);

      const isSelected = idx === selectedCellIndex;
      mat.opacity = isSelected ? 0.62 : 0.2;
      mat.emissiveIntensity = isSelected ? 0.95 : 0.25;
      mesh.scale.set(isSelected ? 1.06 : 0.92, isSelected ? 1.6 : 1.0, isSelected ? 1.06 : 0.92);
    });

    // 2. Smoothly move Lander to selected dispersion cell
    const selectedCell = dispersionGrid[selectedCellIndex] ?? dispersionGrid[12];
    if (selectedCell) {
      const targetX = selectedCell.dxM;
      const targetZ = -selectedCell.dyM;
      const targetY = sampleDemHeight(site.demGrid101, selectedCell.dxM, selectedCell.dyM);
      h.targetLanderPos.set(targetX, targetY, targetZ);

      // Snap on initial mount, smoothly damp on subsequent clicks
      if (h.landerGroup.position.lengthSq() === 0 && selectedCellIndex === 12) {
        h.landerGroup.position.copy(h.targetLanderPos);
        h.controls.target.set(targetX, targetY + 4, targetZ);
      } else {
        h.isTransitioning = true;
      }

      // Beacon color reflects cell hazard status
      const beaconHex = CELL_COLORS[selectedCell.status] ?? 0x38bdf8;
      h.beaconMat.color.setHex(beaconHex);
      h.beaconMat.emissive.setHex(beaconHex);
    }

    // 3. Scale telescoping mast in real time (0.5m..10.0m, visually amplified 1.6x for clarity)
    const visualMast = mastHeightM * 1.6;
    h.mastMesh.scale.y = visualMast;
    h.sensorHead.position.y = 5.35 + visualMast;

    // 4. Grazing Solar DirectionalLight & Sun Marker
    const azRad = (currentPoint.sunAzDeg * Math.PI) / 180;
    const elRad = (Math.max(-2, currentPoint.sunElDeg) * Math.PI) / 180;
    const dist = 750;
    const sx = dist * Math.cos(elRad) * Math.sin(azRad);
    const sy = dist * Math.sin(elRad);
    const sz = -dist * Math.cos(elRad) * Math.cos(azRad);

    h.sunLight.position.set(sx, Math.max(12, sy), sz);
    h.sunLight.intensity = currentPoint.sunFraction > 0.02 ? 3.2 : 0.35;
    h.sunMarker.position.set(sx, sy, sz);
    h.sunMarker.visible = currentPoint.sunElDeg > -1.5;

    // 5. Point High-Gain Dish Antenna toward Earth azimuth/elevation
    const eAzRad = (currentPoint.earthAzDeg * Math.PI) / 180;
    const eElRad = (Math.max(0, currentPoint.earthElDeg) * Math.PI) / 180;
    h.dishPivot.lookAt(
      h.targetLanderPos.x + 100 * Math.cos(eElRad) * Math.sin(eAzRad),
      h.targetLanderPos.y + 5.5 + 100 * Math.sin(eElRad),
      h.targetLanderPos.z - 100 * Math.cos(eElRad) * Math.cos(eAzRad)
    );

    h.requestRender();
  }, [site, dispersionGrid, selectedCellIndex, mastHeightM, currentPoint]);

  const selectedCell = dispersionGrid[selectedCellIndex] ?? dispersionGrid[12];

  return (
    <section
      aria-label="3D Lunar Terrain and Grazing Solar Shadow Viewport"
      className="relative flex flex-col bg-white border border-[#DCE5F2] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden"
    >
      {/* Top Panel Title Bar */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#E8EEF6] bg-white">
        <div>
          <h2 className="text-sm font-semibold text-[#0F172A]">
            3D Lunar Terrain & Grazing Shadow Engine
          </h2>
          <p className="text-[11px] font-mono text-[#64748B]">
            5m/px LOLA Altimetry · 500m × 500m · Click any cell to shift lander
          </p>
        </div>
        <button
          type="button"
          onClick={() => sceneHandlesRef.current?.resetCamera()}
          aria-label="Reset 3D camera view"
          className="h-8 px-3 flex items-center gap-1.5 text-xs font-medium text-[#334155] bg-[#F8FAFC] border border-[#CBD5E1] hover:border-[#0284C7] hover:text-[#0F172A] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset View</span>
        </button>
      </div>

      {/* Isolated WebGL Mount Container */}
      <div className="relative h-[340px] lg:h-[380px] w-full bg-[#E3EBF5]">
        {webglError ? (
          <div className="w-full h-full flex items-center justify-center p-6 text-center text-xs text-[#64748B]">
            {webglError}
          </div>
        ) : (
          <div
            ref={mountRef}
            data-testid="three-terrain-canvas"
            className="w-full h-full cursor-grab active:cursor-grabbing"
          />
        )}
      </div>

      {/* Solid Footer HUD Bar (zero backdrop-blur over WebGL) */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-t border-[#E8EEF6] bg-[#F8FAFC] text-[11px] font-mono tabular-nums">
        <div className="flex items-center gap-3 text-[#475569]">
          <span>
            Elev <strong className="text-[#0F172A]">{selectedCell?.elevationM ?? site.metadata.elevationM} m</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Mast <strong className="text-[#0284C7]">{mastHeightM.toFixed(1)} m</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Sun Az/El{' '}
            <strong className="text-[#B45309]">
              {currentPoint.sunAzDeg.toFixed(1)}° / {currentPoint.sunElDeg.toFixed(2)}°
            </strong>
          </span>
        </div>
        <div className="flex items-center gap-3 font-semibold">
          <span className="text-[#059669]">■ Safe</span>
          <span className="text-[#D97706]">■ Marginal</span>
          <span className="text-[#E11D48]">■ Crater Loss Trap</span>
        </div>
      </div>
    </section>
  );
};
