import * as THREE from 'three';

const SPAWN_MORPH_DURATION = 0.38;
const SPAWN_RISE_FROM_Y = -0.2;
const SPAWN_SCALE_START = 0.85;

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

export class CoinEntity {
  readonly mesh: THREE.Object3D;
  collected = false;
  pickupReady = true;

  private morphElapsed = SPAWN_MORPH_DURATION;
  private baseY = 0;

  constructor(mesh: THREE.Object3D) {
    this.mesh = mesh;
  }

  beginSpawnMorph(): void {
    this.morphElapsed = 0;
    this.pickupReady  = false;
    this.collected    = false;
    this.mesh.visible = true;
    this.baseY = this.mesh.position.y;
    this.mesh.position.y = this.baseY + SPAWN_RISE_FROM_Y;
    this.mesh.scale.setScalar(SPAWN_SCALE_START);
  }

  updateSpawnMorph(dt: number): void {
    if (this.morphElapsed >= SPAWN_MORPH_DURATION) return;
    this.morphElapsed += dt;
    const t = Math.min(1, this.morphElapsed / SPAWN_MORPH_DURATION);
    const u = easeOutCubic(t);
    this.mesh.scale.setScalar(SPAWN_SCALE_START + u * (1 - SPAWN_SCALE_START));
    this.mesh.position.y = this.baseY + SPAWN_RISE_FROM_Y * (1 - u);
    if (t >= 1) {
      this.mesh.scale.setScalar(1);
      this.mesh.position.y = this.baseY;
      this.pickupReady = true;
    }
  }

  getWorldPosition(out: THREE.Vector3): void {
    this.mesh.getWorldPosition(out);
  }

  animate(dt: number): void {
    this.mesh.rotation.y += dt * 2.5;
  }
}
