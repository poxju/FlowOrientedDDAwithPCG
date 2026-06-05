import * as THREE from 'three';
import { registerCurvedWorldMaterial } from '../renderer/CurvedWorld';

/** Lambert material with curved-world vertex bend applied. */
export function simpleMat(color: number): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color });
  registerCurvedWorldMaterial(mat);
  return mat;
}

/** @deprecated Use simpleMat — kept so existing call sites stay terse. */
export interface NeonLambertOpts {
  color: number;
  emissive: number;
  emissiveIntensity?: number;
}

export function neonLambert(opts: NeonLambertOpts): THREE.MeshLambertMaterial {
  return simpleMat(opts.emissive);
}

/** Box geometry (cached by key). Optional segments for curved-world surfaces. */
const boxCache = new Map<string, THREE.BoxGeometry>();

export function box(
  w: number,
  h: number,
  d: number,
  segW = 1,
  segH = 1,
  segD = 1,
): THREE.BoxGeometry {
  const key = `${w}:${h}:${d}:${segW}:${segH}:${segD}`;
  let geo = boxCache.get(key);
  if (!geo) {
    geo = new THREE.BoxGeometry(w, h, d, segW, segH, segD);
    boxCache.set(key, geo);
  }
  return geo;
}

/** @deprecated Use box() */
export function roundedBox(w: number, h: number, d: number, _segments = 2): THREE.BoxGeometry {
  return box(w, h, d);
}
