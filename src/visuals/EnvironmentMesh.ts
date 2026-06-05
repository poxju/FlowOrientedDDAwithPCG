import * as THREE from 'three';
import { SEGMENT_LENGTH, TRACK_WIDTH, GROUND_Y } from '../pcg/TrackSegment';
import { box, simpleMat } from './materials';

const ROAD_Z_SEGMENTS = 24;
const TRACK_HALF = TRACK_WIDTH / 2;

const matGround = simpleMat(0x222228);
const matSidewalk = simpleMat(0x3c3c44);
const matCurb = simpleMat(0x505058);
const matBuildingA = simpleMat(0x4a5260);
const matBuildingB = simpleMat(0x565e6c);
const matBuildingC = simpleMat(0x404850);
const matWindow = simpleMat(0x7a8a9a);
const matLampPost = simpleMat(0x606068);
const matLampGlow = simpleMat(0xccaa66);
const matTreeTrunk = simpleMat(0x5a4030);
const matTreeTop = simpleMat(0x3a6a40);
const matBackdrop = simpleMat(0x1a1a22);

const BUILDING_MATS = [matBuildingA, matBuildingB, matBuildingC];

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function addGroundStrip(group: THREE.Group, side: -1 | 1, half: number): void {
  const width = 5.5;
  const x = side * (TRACK_HALF + width / 2 + 0.15);
  const strip = new THREE.Mesh(
    box(width, 0.1, SEGMENT_LENGTH, 1, 1, ROAD_Z_SEGMENTS),
    matGround,
  );
  strip.position.set(x, GROUND_Y - 0.05, -half);
  group.add(strip);
}

function addSidewalk(group: THREE.Group, side: -1 | 1, half: number): void {
  const width = 1.6;
  const x = side * (TRACK_HALF + width / 2 + 0.05);
  const walk = new THREE.Mesh(
    box(width, 0.08, SEGMENT_LENGTH, 1, 1, ROAD_Z_SEGMENTS),
    matSidewalk,
  );
  walk.position.set(x, GROUND_Y + 0.02, -half);
  group.add(walk);

  const curb = new THREE.Mesh(box(0.1, 0.14, SEGMENT_LENGTH, 1, 1, ROAD_Z_SEGMENTS), matCurb);
  curb.position.set(side * TRACK_HALF, GROUND_Y + 0.04, -half);
  group.add(curb);
}

function addBuilding(
  group: THREE.Group,
  side: -1 | 1,
  z: number,
  rng: () => number,
): void {
  const depth = 2.2 + rng() * 1.8;
  const width = 2.4 + rng() * 1.6;
  const height = 3.5 + rng() * 5.5;
  const x = side * (TRACK_HALF + 3.2 + rng() * 2.2);

  const mat = BUILDING_MATS[Math.floor(rng() * BUILDING_MATS.length)]!;
  const body = new THREE.Mesh(box(width, height, depth), mat);
  body.position.set(x, GROUND_Y + height / 2, z);
  group.add(body);

  const rows = Math.max(1, Math.floor(height / 1.4));
  const cols = Math.max(1, Math.floor(width / 1.1));
  const faceX = x - side * (width / 2 + 0.04);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (rng() < 0.22) continue;
      const win = new THREE.Mesh(box(0.06, 0.45, 0.35), matWindow);
      win.position.set(
        faceX,
        GROUND_Y + 1.1 + r * 1.25,
        z + (c - (cols - 1) / 2) * 0.75,
      );
      group.add(win);
    }
  }
}

function addStreetLamp(group: THREE.Group, side: -1 | 1, z: number): void {
  const x = side * (TRACK_HALF + 1.15);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.8, 6), matLampPost);
  post.position.set(x, GROUND_Y + 1.4, z);
  group.add(post);

  const head = new THREE.Mesh(box(0.35, 0.12, 0.2), matLampGlow);
  head.position.set(x, GROUND_Y + 2.85, z);
  group.add(head);
}

function addTree(group: THREE.Group, side: -1 | 1, z: number, rng: () => number): void {
  const x = side * (TRACK_HALF + 2.4 + rng() * 1.5);
  const trunkH = 1.2 + rng() * 0.8;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, trunkH, 6), matTreeTrunk);
  trunk.position.set(x, GROUND_Y + trunkH / 2, z);
  group.add(trunk);

  const foliageR = 0.55 + rng() * 0.35;
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0, foliageR, foliageR * 1.6, 6), matTreeTop);
  top.position.set(x, GROUND_Y + trunkH + foliageR * 0.55, z);
  group.add(top);
}

function addBackdrop(group: THREE.Group, side: -1 | 1, half: number): void {
  const x = side * (TRACK_HALF + 14);
  const wall = new THREE.Mesh(
    box(6, 14, SEGMENT_LENGTH, 1, 1, ROAD_Z_SEGMENTS),
    matBackdrop,
  );
  wall.position.set(x, GROUND_Y + 7, -half);
  group.add(wall);
}

/** Sidewalks, buildings, lamps, and backdrop on both sides of the track. */
export function buildEnvironmentSegment(segmentId: number): THREE.Group {
  const group = new THREE.Group();
  const half = SEGMENT_LENGTH / 2;
  const rng = makeRng(segmentId * 7919 + 104729);

  for (const side of [-1, 1] as const) {
    addGroundStrip(group, side, half);
    addSidewalk(group, side, half);
    addBackdrop(group, side, half);
  }

  const slotCount = 5;
  for (let i = 0; i < slotCount; i++) {
    const z = -(2.5 + i * (SEGMENT_LENGTH - 4) / (slotCount - 1)) + (rng() - 0.5) * 1.2;
    for (const side of [-1, 1] as const) {
      if (rng() < 0.78) addBuilding(group, side, z, rng);
      if (i % 2 === 0) addStreetLamp(group, side, z + side * 0.4);
      if (rng() < 0.35) addTree(group, side, z + (rng() - 0.5) * 2, rng);
    }
  }

  return group;
}
