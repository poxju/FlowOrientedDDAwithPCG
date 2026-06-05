import * as THREE from 'three';

/**
 * Full-sphere background that follows the camera: slow spirals + bands (hypnotic, low-key).
 */
export function createHypnoticSky(): {
  mesh: THREE.Mesh;
  update: (camera: THREE.PerspectiveCamera, dt: number) => void;
} {
  const geo = new THREE.SphereGeometry(380, 56, 36);
  const uTime = { value: 0 };

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime:      uTime,
      uColorDeep: { value: new THREE.Color(0x020106) },
      uHueA:      { value: new THREE.Color(0x3a0a4a) },
      uHueB:      { value: new THREE.Color(0x004860) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vDir = normalize(wp.xyz - cameraPosition);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform vec3 uColorDeep;
      uniform vec3 uHueA;
      uniform vec3 uHueB;
      varying vec3 vDir;

      void main() {
        vec3 d = normalize(vDir);
        float phi = atan(d.z, d.x);
        float th = asin(clamp(d.y, -1.0, 1.0));

        float spiral = sin(phi * 7.0 + th * 11.0 + uTime * 0.65);
        float spiral2 = cos(phi * 5.0 - th * 9.0 - uTime * 0.85);
        float rings = sin(phi * 22.0 - uTime * 0.95) * 0.5 + 0.5;
        float vert = sin(th * 16.0 + uTime * 1.05) * 0.5 + 0.5;

        float m = spiral * 0.22 + spiral2 * 0.18 + rings * 0.28 + vert * 0.2;
        m = m * 0.5 + 0.48;

        vec3 col = mix(uColorDeep, uHueA, m * 0.88);
        col = mix(col, uHueB, (0.18 + 0.28 * spiral) * (0.55 + 0.45 * vert));

        float pulse = 0.07 * sin(uTime * 1.7 + phi * 3.0);
        col += pulse * uHueB;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -2000;

  function update(camera: THREE.PerspectiveCamera, dt: number): void {
    uTime.value += dt;
    mesh.position.copy(camera.position);
  }

  return { mesh, update };
}
