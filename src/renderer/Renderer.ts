import * as THREE from 'three';
import { updateCurvedWorldCamera } from './CurvedWorld';

/**
 * Minimal GL view: solid background, simple lighting, camera that follows the player.
 * Subway Surfers-style curved world via {@link registerCurvedWorldMaterial} (sideways + horizon roll).
 */
export class Renderer {
  readonly scene:   THREE.Scene;
  readonly camera:  THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;

  private camCurrentX = 0;
  private readonly CAM_OFFSET_Y = 3.2;
  private readonly CAM_OFFSET_Z = 7.0;
  private readonly CAM_LOOK_DZ  = -12;
  private readonly JUMP_SCALE = 0.28;
  private readonly CAM_SPRING = 14;

  private readonly _pivot   = new THREE.Vector3();
  private readonly _eye     = new THREE.Vector3();
  private readonly _target  = new THREE.Vector3();
  private readonly _axisPosX = new THREE.Vector3(1, 0, 0);

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1a1a22);

    this.camera = new THREE.PerspectiveCamera(68, 1, 0.1, 900);
    this.camera.position.set(0, this.CAM_OFFSET_Y, this.CAM_OFFSET_Z);
    this.camera.lookAt(0, 1.0, this.CAM_LOOK_DZ);
    this.scene.add(this.camera);

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    const dir = new THREE.DirectionalLight(0xffffff, 0.85);
    dir.position.set(-3, 10, 8);
    this.scene.add(dir);

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resetCameraFollow(playerX: number): void {
    this.camCurrentX = playerX;
  }

  updateCamera(
    playerX: number,
    groundAtFeet: number,
    jumpOnly: number,
    roadPitch: number,
    dt: number,
  ): void {
    const k = this.CAM_SPRING;
    this.camCurrentX += (playerX - this.camCurrentX) * Math.min(1, k * dt);
    const cx = this.camCurrentX;

    this._pivot.set(cx, groundAtFeet, 0);

    const aboveFeet = this.CAM_OFFSET_Y + this.JUMP_SCALE * jumpOnly;
    this._eye.set(cx, groundAtFeet + aboveFeet, this.CAM_OFFSET_Z);
    this._target.set(
      cx * 0.6,
      groundAtFeet + 0.9 + 0.12 * jumpOnly,
      this.CAM_LOOK_DZ,
    );

    this._eye.sub(this._pivot).applyAxisAngle(this._axisPosX, roadPitch).add(this._pivot);
    this._target.sub(this._pivot).applyAxisAngle(this._axisPosX, roadPitch).add(this._pivot);

    this.camera.position.copy(this._eye);
    this.camera.lookAt(this._target);
  }

  updateClouds(_dt: number, _speed: number): void {}

  render(): void {
    updateCurvedWorldCamera(this.camera);
    this.renderer.render(this.scene, this.camera);
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
