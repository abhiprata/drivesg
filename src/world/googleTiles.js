import * as THREE from 'three';
import { TilesRenderer } from '3d-tiles-renderer';
import { GoogleCloudAuthPlugin } from '3d-tiles-renderer/core/plugins';
import { GLTFExtensionsPlugin, TilesFadePlugin, ReorientationPlugin } from '3d-tiles-renderer/plugins';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

// Google Photorealistic 3D Tiles: the real Sengkang buildings and trees, streamed from
// Google Maps Platform with the person's own API key. Our roads, markings, signs, traffic
// lights and cars are drawn on top, so the driving rules still work.
//
// Google's terms: tiles are streamed and never stored; Google attribution stays on screen.

export class GoogleCity {
  constructor({ apiKey, origin, renderer, camera, scene, onError }) {
    this.camera = camera;
    this.renderer = renderer;
    this.ready = false;
    this.groundY = null;
    this.calibrateTimer = 0;
    this.raycaster = new THREE.Raycaster();
    this.raycaster.firstHitOnly = true;

    const tiles = new TilesRenderer();
    tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: apiKey, autoRefreshToken: true }));
    const draco = new DRACOLoader().setDecoderPath(import.meta.env.BASE_URL + 'draco/');
    tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco }));
    tiles.registerPlugin(new TilesFadePlugin());
    tiles.errorTarget = 12; // a bit sharper than default near the car
    tiles.setCamera(camera);
    tiles.setResolutionFromRenderer(camera, renderer);
    tiles.addEventListener('load-error', (e) => onError && onError(e.error || e));
    this.tiles = tiles;

    // Put the map origin (our 0,0) at the scene origin with +Y up. The library's frame
    // has X west / Z north; ours has X east / Z south, so the holder turns it 180°.
    tiles.registerPlugin(new ReorientationPlugin({
      lat: THREE.MathUtils.degToRad(origin.lat), lon: THREE.MathUtils.degToRad(origin.lon), height: 0, recenter: true,
    }));
    tiles.addEventListener('load-root-tileset', () => { this.ready = true; });

    this.holder = new THREE.Group();
    this.holder.rotation.y = Math.PI;
    this.holder.add(tiles.group);
    scene.add(this.holder);
  }

  // Find the real ground height under our roads and slide the city so it sits
  // just below our road surface.
  calibrate(points) {
    const ys = [];
    const down = new THREE.Vector3(0, -1, 0);
    for (const [x, z] of points) {
      this.raycaster.set(new THREE.Vector3(x, 400, z), down);
      const hit = this.raycaster.intersectObject(this.tiles.group, true)[0];
      if (hit) ys.push(hit.point.y);
    }
    if (ys.length < 2) return;
    ys.sort((a, b) => a - b);
    const ground = ys[Math.floor(ys.length * 0.3)]; // low-ish: roads, not tree tops or cars
    const target = this.holder.position.y - ground - 0.12;
    this.holder.position.y = this.groundY === null ? target : this.holder.position.y + (target - this.holder.position.y) * 0.5;
    this.holder.updateMatrixWorld(true);
    this.groundY = ground;
  }

  update(dt, roadPoints) {
    this.camera.updateMatrixWorld();
    this.tiles.setResolutionFromRenderer(this.camera, this.renderer);
    this.tiles.update();
    if (!this.ready) return;
    this.calibrateTimer -= dt;
    if (this.calibrateTimer <= 0 && roadPoints && roadPoints.length) {
      this.calibrate(roadPoints);
      this.calibrateTimer = this.groundY === null ? 0.5 : 3;
    }
  }

  attributionText() {
    const list = this.tiles.getAttributions();
    const text = list.filter((a) => a.type === 'string').map((a) => a.value).join(' ');
    return text ? `Google · ${text}` : 'Google';
  }

  setVisible(v) { this.holder.visible = v; }

  dispose() {
    this.holder.removeFromParent();
    this.tiles.dispose();
  }
}
