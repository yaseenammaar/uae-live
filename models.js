// Real 3D landmark models on the map: three.js drawing into MapLibre's own WebGL context
// (a "custom layer"), so buildings share the map's depth and move with pan, zoom, tilt and rotate.
// Loaded on demand by app.js only when a landmark with a model comes into view.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

let renderer = null, envMap = null;

// Symmetric 3x3 eigen-decomposition (Jacobi). Returns eigenvectors sorted by eigenvalue, largest first.
function eigen3(A) {
  const a = A.map((r) => r.slice()), V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 3; q++) off += a[p][q] ** 2;
    if (off < 1e-12) break;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 3; q++) {
      if (Math.abs(a[p][q]) < 1e-15) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = V[k][p], y = V[k][q]; V[k][p] = c * x - s * y; V[k][q] = s * x + c * y; }
    }
  }
  return [0, 1, 2].map((i) => ({ val: a[i][i], vec: new THREE.Vector3(V[0][i], V[1][i], V[2][i]) })).sort((x, y) => y.val - x.val);
}

// Rotation that maps the object's principal axes onto x (longest), y and z.
// upAxis says which principal axis (0 longest, 1 middle, 2 shortest) is really vertical.
function principalFrame(obj, upAxis = 1) {
  obj.updateMatrixWorld(true);
  const pts = [], v = new THREE.Vector3();
  obj.traverse((o) => {
    const pos = o.isMesh && o.geometry.attributes.position;
    if (!pos) return;
    const step = Math.max(1, Math.floor(pos.count / 4000));
    for (let i = 0; i < pos.count; i += step) pts.push(v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).clone());
  });
  const c = pts.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(pts.length);
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of pts) {
    const d = [p.x - c.x, p.y - c.y, p.z - c.z];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += d[i] * d[j];
  }
  const axes = eigen3(C).map((e) => e.vec);
  const up = axes[upAxis];
  const rest = axes.filter((_, i) => i !== upAxis);
  const x = rest[0], y = up.clone();
  if (y.y < 0) y.negate(); // keep it the right way up as authored
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  // Rows of the rotation are the target axes expressed in model space.
  const m = new THREE.Matrix4().makeBasis(x, y, z).transpose();
  return new THREE.Quaternion().setFromRotationMatrix(m);
}
const cache = {};

// Load a glTF once, then orient and size it to the real building:
// long axis onto east (+x), centred, standing on the ground, scaled to its real length, width and height.
function loadModel(m) {
  if (!cache[m.url]) {
    cache[m.url] = new GLTFLoader().loadAsync(m.url).then((gltf) => {
      const rot = new THREE.Group();
      rot.add(gltf.scene);
      // Many downloaded models are tilted. Find the shape's own axes (principal components of its
      // vertices) and turn them onto x = length, y = height, z = width.
      rot.quaternion.copy(principalFrame(gltf.scene, m.upAxis ?? 1));
      const fit = new THREE.Group();
      fit.add(rot);
      fit.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(fit, true); // precise: use the vertices, not loose boxes
      const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
      rot.position.set(-c.x, -box.min.y, -c.z);
      fit.scale.set(m.length / size.x, m.height / size.y, m.width / size.z);
      // Then turn east onto the building's real bearing (degrees clockwise from north).
      const place = new THREE.Group();
      place.add(fit);
      place.rotation.y = THREE.MathUtils.degToRad(90 - m.bearing);
      gltf.scene.traverse((o) => {
        if (o.isMesh && o.material) o.material.envMapIntensity = 1.1;
      });
      return place;
    });
  }
  return cache[m.url];
}

export function modelLayer(map, id, m) {
  const merc = maplibregl.MercatorCoordinate.fromLngLat([m.lon, m.lat], 0);
  const s = merc.meterInMercatorCoordinateUnits();
  // Model space is y-up metres; the map wants z-up mercator units with y pointing south.
  const base = new THREE.Matrix4()
    .makeTranslation(merc.x, merc.y, merc.z)
    .scale(new THREE.Vector3(s, -s, s))
    .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd8c3a0, 1.4));
  const sun = new THREE.DirectionalLight(0xfff2dc, 2.2);
  sun.position.set(-60, 120, 80);
  scene.add(sun);
  const proj = new THREE.Matrix4();
  let ready = false;

  return {
    id, type: "custom", renderingMode: "3d",
    onAdd(map) {
      loadModel(m).then((obj) => {
        scene.add(obj);
        ready = true;
        map.triggerRepaint();
      });
    },
    render(gl, args) {
      if (!ready) return;
      if (!renderer) {
        renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
        renderer.autoClear = false;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        const pm = new THREE.PMREMGenerator(renderer);
        envMap = pm.fromScene(new RoomEnvironment(), 0.04).texture;
        pm.dispose();
      }
      scene.environment = envMap;
      // MapLibre 4 passes the matrix; 5 passes an object with it inside.
      const mm = args && args.defaultProjectionData ? args.defaultProjectionData.mainMatrix : args;
      camera.projectionMatrix = proj.fromArray(mm).multiply(base);
      renderer.resetState();
      renderer.render(scene, camera);
    },
  };
}
