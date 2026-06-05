import * as THREE from 'three';
import {
  LANE_X,
  PLAYER_HEIGHT, PLAYER_WIDTH, PLAYER_DEPTH,
  PLAYER_SLIDE_HEIGHT, PLAYER_JUMP_HEIGHT,
} from '../pcg/TrackSegment';
import { simpleMat } from '../visuals/materials';

/** No damage / no second-hit check while this runs after a hit. */
const INVINCIBILITY_AFTER_HIT = 2.0;
/** After invincibility ends: second collision within this many seconds ends the run. */
const SECOND_HIT_VULNERABLE_SEC = 3.0;
/** Total chain length from first hit: invinc + vulnerable (then chain resets). */
const CHAIN_WINDOW_SEC = INVINCIBILITY_AFTER_HIT + SECOND_HIT_VULNERABLE_SEC;

const FLASH_RATE        = 10;
const JUMP_DURATION     = 0.72;
const SLIDE_DURATION    = 0.60;
const LANE_SWITCH_SPEED = 14;

// Visual rotation — lane lean (Z) and jump/slide torso tilt (X)
const BANK_ANGLE  = 0.28;
const PITCH_UP    =  0.22;
const PITCH_DOWN  = -0.35;
const ROT_SPEED   = 8;      // lerp rate for visual rotation

const HALF_W = PLAYER_WIDTH  / 2;
const HALF_D = PLAYER_DEPTH  / 2;

export class Player {
  /** Outer group — owns world position (x, jumpOffset, 0) */
  readonly group: THREE.Group;
  /** Inner group — owns visual rotations (bank, pitch) without affecting hitbox */
  private visualGroup: THREE.Group;

  private currentX: number = LANE_X[1];
  private laneIndex:       0 | 1 | 2 = 1;
  private targetLaneIndex: 0 | 1 | 2 = 1;

  private jumping    = false;
  private jumpTime   = 0;
  private jumpOffset = 0;

  private sliding    = false;
  private slideTime  = 0;

  /** Elapsed game-time accumulator (seconds since run started). */
  private elapsedTime = 0;
  /** Time of last first hit in the current two-strike chain; -1 = no active chain. */
  private chainStartTime = -1;
  private invincTimer  = 0;
  private flashTimer   = 0;

  // Smoothed visual angles
  private currentBank  = 0;
  private currentPitch = 0;

  private groundTargetY   = 0;
  private groundYSmoothed = 0;

  constructor(scene: THREE.Scene) {
    this.group = new THREE.Group();
    scene.add(this.group);

    this.visualGroup = new THREE.Group();
    this.group.add(this.visualGroup);

    this.buildBoxMesh();
    this.reset();
  }

  /** Road elevation under the feet (world Y). Smoothed slightly between chunks. */
  setGroundTargetY(y: number): void {
    this.groundTargetY   = y;
  }

  // ── Public commands ───────────────────────────────────────────────────────

  jump(): boolean {
    if (this.jumping || this.sliding) return false;
    this.jumping  = true;
    this.jumpTime = 0;
    return true;
  }

  slide(): boolean {
    if (this.sliding || this.jumping) return false;
    this.sliding   = true;
    this.slideTime = 0;
    return true;
  }

  moveLeft(): boolean {
    if (this.targetLaneIndex === 0) return false;
    this.targetLaneIndex = (this.targetLaneIndex - 1) as 0 | 1 | 2;
    return true;
  }

  moveRight(): boolean {
    if (this.targetLaneIndex === 2) return false;
    this.targetLaneIndex = (this.targetLaneIndex + 1) as 0 | 1 | 2;
    return true;
  }

  /**
   * Register a collision (already past obstacle invinc check in Game).
   * First hit in a chain: 2 s invincibility, no death.
   * If another hit lands after those 2 s but within the next 3 s → game over.
   */
  hit(): boolean {
    if (this.invincTimer > 0) return false;

    const t = this.elapsedTime;

    // Expired chain or first hit ever → start new chain (survive this hit)
    if (this.chainStartTime < 0 || t - this.chainStartTime > CHAIN_WINDOW_SEC) {
      this.chainStartTime = t;
      this.invincTimer    = INVINCIBILITY_AFTER_HIT;
      return false;
    }

    const sinceChain = t - this.chainStartTime;
    // Second strike: only after invinc ends, still inside chain window
    if (sinceChain > INVINCIBILITY_AFTER_HIT && sinceChain <= CHAIN_WINDOW_SEC) {
      return true;
    }

    // Same frame edge cases — treat as chain restart
    this.chainStartTime = t;
    this.invincTimer    = INVINCIBILITY_AFTER_HIT;
    return false;
  }

  reset(): void {
    this.laneIndex       = 1;
    this.targetLaneIndex = 1;
    this.currentX        = LANE_X[1];
    this.group.position.set(LANE_X[1], 0, 0);
    this.groundTargetY   = 0;
    this.groundYSmoothed = 0;
    this.jumping    = false;
    this.jumpTime   = 0;
    this.jumpOffset = 0;
    this.sliding    = false;
    this.slideTime  = 0;
    this.elapsedTime    = 0;
    this.chainStartTime  = -1;
    this.invincTimer     = 0;
    this.flashTimer  = 0;
    this.currentBank  = 0;
    this.currentPitch = 0;
    this.visualGroup.rotation.set(0, 0, 0);
    this.group.visible = true;
    this.group.scale.y = 1;
  }

  // ── Per-frame update ──────────────────────────────────────────────────────

  update(dt: number): void {
    this.elapsedTime += dt;
    this.updateLateral(dt);
    this.updateJump(dt);
    this.updateSlide(dt);
    this.updateInvincibility(dt);
    this.updateVisualRotation(dt);
    this.groundYSmoothed += (this.groundTargetY - this.groundYSmoothed) * Math.min(1, 14 * dt);
    this.group.position.set(this.currentX, this.groundYSmoothed + this.jumpOffset, 0);
  }

  // ── AABB (uses outer group position — unaffected by visual rotation) ──────

  getAABB(): THREE.Box3 {
    const h = this.sliding ? PLAYER_SLIDE_HEIGHT : PLAYER_HEIGHT;
    const y0 = this.groundYSmoothed + this.jumpOffset;
    return new THREE.Box3(
      new THREE.Vector3(this.currentX - HALF_W, y0,     -HALF_D),
      new THREE.Vector3(this.currentX + HALF_W, y0 + h,  HALF_D),
    );
  }

  // ── Accessors ─────────────────────────────────────────────────────────────

  /**
   * True during the 3 s after invincibility where a second hit ends the run
   * (not including the 2 s invincible phase).
   */
  get isWarning(): boolean {
    if (this.chainStartTime < 0) return false;
    const since = this.elapsedTime - this.chainStartTime;
    return (
      since >= INVINCIBILITY_AFTER_HIT &&
      since <= CHAIN_WINDOW_SEC
    );
  }
  get x():            number  { return this.currentX; }
  get y(): number { return this.groundYSmoothed + this.jumpOffset; }
  /** Road height under the player (for camera pivot on hills). */
  get groundY(): number { return this.groundYSmoothed; }
  get isInvincible(): boolean { return this.invincTimer > 0; }
  get currentLane():  0|1|2   { return this.laneIndex; }

  // ── Mesh construction ─────────────────────────────────────────────────────

  private buildBoxMesh(): void {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(PLAYER_WIDTH, PLAYER_HEIGHT, PLAYER_DEPTH),
      simpleMat(0x44aaff),
    );
    mesh.position.set(0, PLAYER_HEIGHT / 2, 0);
    this.visualGroup.add(mesh);
  }

  // ── Private update helpers ────────────────────────────────────────────────

  private updateLateral(dt: number): void {
    const targetX = LANE_X[this.targetLaneIndex];
    const diff    = targetX - this.currentX;
    const step    = LANE_SWITCH_SPEED * dt;
    if (Math.abs(diff) <= step) {
      this.currentX  = targetX;
      this.laneIndex = this.targetLaneIndex;
    } else {
      this.currentX += Math.sign(diff) * step;
    }
  }

  private updateJump(dt: number): void {
    if (!this.jumping) return;
    this.jumpTime += dt;
    const t = this.jumpTime / JUMP_DURATION;
    if (t >= 1) {
      this.jumping    = false;
      this.jumpOffset = 0;
    } else {
      this.jumpOffset = Math.sin(Math.PI * t) * PLAYER_JUMP_HEIGHT;
    }
  }

  private updateSlide(dt: number): void {
    if (!this.sliding) return;
    this.slideTime += dt;
    if (this.slideTime >= SLIDE_DURATION) {
      this.sliding = false;
      this.group.scale.y = 1;
    } else {
      this.group.scale.y = PLAYER_SLIDE_HEIGHT / PLAYER_HEIGHT;
    }
  }

  private updateInvincibility(dt: number): void {
    if (this.invincTimer <= 0) { this.group.visible = true; return; }
    this.invincTimer -= dt;
    this.flashTimer  += dt;
    this.group.visible = Math.floor(this.flashTimer * FLASH_RATE) % 2 === 0;
    if (this.invincTimer <= 0) {
      this.invincTimer   = 0;
      this.group.visible = true;
    }
  }

  private updateVisualRotation(dt: number): void {
    // Banking: tilt toward the direction of lane switch
    const dx = LANE_X[this.targetLaneIndex] - this.currentX;
    const targetBank = Math.abs(dx) > 0.05
      ? (dx < 0 ? BANK_ANGLE : -BANK_ANGLE)
      : 0;

    // Pitch: lean back on jump, lean forward when sliding
    const targetPitch = this.jumping  ? PITCH_UP
                      : this.sliding  ? PITCH_DOWN
                      : 0;

    // Smooth lerp
    const k = ROT_SPEED * dt;
    this.currentBank  += (targetBank  - this.currentBank)  * Math.min(1, k);
    this.currentPitch += (targetPitch - this.currentPitch) * Math.min(1, k);

    this.visualGroup.rotation.z = this.currentBank;
    this.visualGroup.rotation.x = this.currentPitch;
  }
}
