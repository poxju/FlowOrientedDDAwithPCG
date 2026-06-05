import * as THREE from 'three';

/**
 * Full-screen pass inspired by Active Theory's "Neon" installation:
 * linear-burn colour wash, vignette, subtle chromatic aberration, film grain.
 */
export const NeonCompositeShader = {
  name: 'NeonCompositeShader',

  uniforms: {
    tDiffuse:    { value: null },
    uTime:       { value: 0 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    /** Strength of linear-burn tint (0–1). */
    uTintMix:    { value: 0.26 },
    /** Radial chromatic sample offset scaling. */
    uChroma:     { value: 0.0016 },
    /** Vignette darkness at corners (0 = none). */
    uVignette:   { value: 0.42 },
    /** Grain amplitude. */
    uGrain:      { value: 0.038 },
  },

  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,

  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uResolution;
    uniform float uTintMix;
    uniform float uChroma;
    uniform float uVignette;
    uniform float uGrain;

    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    float noise2(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      float a = hash(i);
      float b = hash(i + vec2(1.0, 0.0));
      float c = hash(i + vec2(0.0, 1.0));
      float d = hash(i + vec2(1.0, 1.0));
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    }

    vec3 blendLinearBurn(vec3 base, vec3 blend) {
      return max(base + blend - 1.0, 0.0);
    }

    void main() {
      vec2 uv = vUv;
      float aspect = uResolution.x / max(uResolution.y, 1.0);
      vec2 center = (uv - 0.5) * vec2(aspect, 1.0);
      float dist = length(center);

      vec2 dir = normalize(center + 1e-5);
      vec2 off = dir * uChroma * (0.85 + dist * 1.4);

      float cr = texture2D(tDiffuse, uv + off).r;
      float cg = texture2D(tDiffuse, uv).g;
      float cb = texture2D(tDiffuse, uv - off).b;
      vec3 col = vec3(cr, cg, cb);

      float n = noise2(uv * 220.0 + uTime * 0.035);
      n = n * 0.5 + 0.35 * noise2(uv * 90.0 - uTime * 0.02);
      n = clamp(n, 0.0, 1.0);

      vec3 cDeep = vec3(0.12, 0.02, 0.18);
      vec3 cTeal = vec3(0.0, 0.12, 0.16);
      vec3 tintCol = mix(cDeep, cTeal, n);
      col = mix(col, blendLinearBurn(col, tintCol), uTintMix);

      float vig = 1.0 - uVignette * smoothstep(0.25, 1.25, dist);
      col *= vig;

      float grain = hash(uv * uResolution.xy * 0.5 + uTime * 73.1);
      col += (grain - 0.5) * uGrain;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};
