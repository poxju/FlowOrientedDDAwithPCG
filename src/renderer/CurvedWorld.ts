import * as THREE from 'three';
import type { MeshLambertMaterial } from 'three';

/**
 * Subway Surfers-style curved world (visual only — collision stays straight).
 *
 * Horizon roll (Y) stays on — only sideways (X) blend changes, so linear ↔ curved
 * shifts are subtle. Offset from camera-relative Z²:
 *   X += sidewaysSign * sidewaysStrength * sidewaysBlend * relZ²
 *   Y -= backwardStrength * relZ²
 */
export const SIDEWAYS_STRENGTH_DEFAULT = 0.00115;
export const BACKWARD_STRENGTH_DEFAULT = 0.00058;

/** @deprecated Use SIDEWAYS_STRENGTH_DEFAULT */
export const CURVE_STRENGTH_DEFAULT = SIDEWAYS_STRENGTH_DEFAULT;

const materials: MeshLambertMaterial[] = [];

/** Shared uniforms — camera position is refreshed every frame from the renderer. */
export const curvedWorldUniforms = {
  uCameraPos: { value: new THREE.Vector3() },
  uSidewaysStrength: { value: SIDEWAYS_STRENGTH_DEFAULT },
  uBackwardStrength: { value: BACKWARD_STRENGTH_DEFAULT },
  uSidewaysSign: { value: 1 },
  /** 0 = no lateral bend (linear lanes), 1 = full sideways bend */
  uCurveBlend: { value: 1 },
};

/** Seconds to hold before starting the next imperceptible shift */
const HOLD_MIN = 38;
const HOLD_MAX = 72;
/** Seconds to ease sideways blend between linear and curved */
const TRANSITION_MIN = 26;
const TRANSITION_MAX = 42;
/** Sign flips only when lateral bend is below this (invisible to the player) */
const SIGN_SWAP_BLEND = 0.035;

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function smoothstep(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

function initUniforms(mat: MeshLambertMaterial): void {
  mat.userData.uCameraPos = curvedWorldUniforms.uCameraPos;
  mat.userData.uSidewaysStrength = curvedWorldUniforms.uSidewaysStrength;
  mat.userData.uBackwardStrength = curvedWorldUniforms.uBackwardStrength;
  mat.userData.uSidewaysSign = curvedWorldUniforms.uSidewaysSign;
  mat.userData.uCurveBlend = curvedWorldUniforms.uCurveBlend;
}

export function registerCurvedWorldMaterial(mat: MeshLambertMaterial): void {
  if (mat.userData.cwRegistered) return;
  mat.userData.cwRegistered = true;
  initUniforms(mat);

  mat.onBeforeCompile = (shader) => {
    initUniforms(mat);
    shader.uniforms.uCameraPos = mat.userData.uCameraPos;
    shader.uniforms.uSidewaysStrength = mat.userData.uSidewaysStrength;
    shader.uniforms.uBackwardStrength = mat.userData.uBackwardStrength;
    shader.uniforms.uSidewaysSign = mat.userData.uSidewaysSign;
    shader.uniforms.uCurveBlend = mat.userData.uCurveBlend;

    shader.vertexShader = shader.vertexShader.replace(
      '#define LAMBERT',
      `#define LAMBERT
uniform vec3 uCameraPos;
uniform float uSidewaysStrength;
uniform float uBackwardStrength;
uniform float uSidewaysSign;
uniform float uCurveBlend;`,
    );

    shader.vertexShader = shader.vertexShader.replace(
      '\t#include <begin_vertex>',
      `\tvec4 cw_wp = modelMatrix * vec4( position, 1.0 );
\tfloat cw_relZ = cw_wp.z - uCameraPos.z;
\tfloat cw_rz2 = cw_relZ * cw_relZ;
\tcw_wp.x += uSidewaysSign * uSidewaysStrength * uCurveBlend * cw_rz2;
\tcw_wp.y -= uBackwardStrength * cw_rz2;
\tvec3 transformed = ( inverse( modelMatrix ) * cw_wp ).xyz;`,
    );
  };

  mat.needsUpdate = true;
  materials.push(mat);
}

/**
 * Slowly alternates lateral bend (linear ↔ curved). Horizon roll stays constant;
 * transitions use long smoothstep eases and sign changes only at zero lateral bend.
 */
export class CurvedWorldDirector {
  private targetBlend = 1;
  private currentBlend = 1;
  private holdTimer = 0;
  private holdDuration = HOLD_MIN;
  private sidewaysSign = 1;
  private pendingSign: number | null = null;

  private transitioning = false;
  private transitionElapsed = 0;
  private transitionDuration = TRANSITION_MIN;
  private blendAtTransitionStart = 1;

  reset(): void {
    const startLinear = Math.random() < 0.5;
    this.currentBlend = startLinear ? 0 : 1;
    this.targetBlend = this.currentBlend;
    this.sidewaysSign = Math.random() < 0.5 ? -1 : 1;
    this.pendingSign = null;
    this.transitioning = false;
    this.transitionElapsed = 0;
    this.holdTimer = randRange(0, HOLD_MAX * 0.4);
    this.holdDuration = randRange(HOLD_MIN, HOLD_MAX);
    this.applyUniforms();
  }

  update(dt: number): void {
    if (this.transitioning) {
      this.transitionElapsed += dt;
      const t = smoothstep(this.transitionElapsed / this.transitionDuration);
      this.currentBlend =
        this.blendAtTransitionStart + (this.targetBlend - this.blendAtTransitionStart) * t;

      if (
        this.pendingSign !== null &&
        this.currentBlend <= SIGN_SWAP_BLEND
      ) {
        this.sidewaysSign = this.pendingSign;
        this.pendingSign = null;
      }

      if (this.transitionElapsed >= this.transitionDuration) {
        this.currentBlend = this.targetBlend;
        this.transitioning = false;
        this.holdTimer = 0;
        this.holdDuration = randRange(HOLD_MIN, HOLD_MAX);
      }
    } else {
      this.holdTimer += dt;
      if (this.holdTimer >= this.holdDuration) {
        this.beginTransition();
      }
    }

    this.applyUniforms();
  }

  private beginTransition(): void {
    this.blendAtTransitionStart = this.currentBlend;
    this.transitionElapsed = 0;
    this.transitionDuration = randRange(TRANSITION_MIN, TRANSITION_MAX);

    if (this.currentBlend > 0.5) {
      this.targetBlend = 0;
    } else {
      this.pendingSign = Math.random() < 0.5 ? -1 : 1;
      this.targetBlend = 1;
    }

    this.transitioning = true;
  }

  private applyUniforms(): void {
    curvedWorldUniforms.uCurveBlend.value = this.currentBlend;
    curvedWorldUniforms.uSidewaysSign.value = this.sidewaysSign;
  }
}

export const curvedWorldDirector = new CurvedWorldDirector();

/** Call once per frame before rendering so curvature is relative to the camera. */
export function updateCurvedWorldCamera(camera: THREE.Camera): void {
  curvedWorldUniforms.uCameraPos.value.copy(camera.position);
}

export function setSidewaysStrength(value: number): void {
  curvedWorldUniforms.uSidewaysStrength.value = value;
}

export function setBackwardStrength(value: number): void {
  curvedWorldUniforms.uBackwardStrength.value = value;
}

/** @deprecated Use setSidewaysStrength */
export function setCurveStrength(value: number): void {
  setSidewaysStrength(value);
}
