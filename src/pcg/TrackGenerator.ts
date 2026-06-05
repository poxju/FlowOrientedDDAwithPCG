import * as THREE from 'three';
import { DifficultyManager, type FlowState } from '../dda/DifficultyManager';
import type { FlowArchetype } from '../dda/PlayerArchetype';
import { ObstacleEntity }    from '../entities/Obstacle';
import { CoinEntity }        from '../entities/Collectible';
import {
  SegmentConfig, ObstacleRow, CoinTrail, ObstaclePlacement,
  ObstacleType, LANE_X, SEGMENT_LENGTH,
  type SegmentTemplate,
} from './TrackSegment';
import { createObstacleGroup, createCoinMesh } from './ObstacleFactory';
import { buildTrackSegment } from '../visuals/TrackMesh';
import { buildEnvironmentSegment } from '../visuals/EnvironmentMesh';
import { pickSegmentTemplateRules } from './segmentTemplatePicker';
import type { PlayerMetrics } from '../dda/PlayerMetrics';
import type { SegmentRlCoordinator } from './SegmentRlCoordinator';
import {
  initialCadenceState,
  spacingAfterRow,
  spacingClearRun,
  type CadenceState,
  type CadenceTag,
} from './cadenceSpacing';

function lanesBlockedByPlacements(placements: ObstaclePlacement[]): Set<number> {
  const s = new Set<number>();
  for (const p of placements) {
    s.add(p.lane);
  }
  return s;
}

const CHUNK_LOOKAHEAD  = 7;
const DESPAWN_Z        = SEGMENT_LENGTH + 6;
const COIN_HEIGHT      = 0.9;
const NEAR_PLAYER_Z_MARGIN = 5.0;

function emptyTemplateCounts(): Record<SegmentTemplate, number> {
  return { sparse: 0, mixed: 0, gauntlet: 0, coin_run: 0, recovery: 0 };
}

interface TrackChunk {
  group:     THREE.Group;
  roadRoot:  THREE.Group;
  /** Far end of the segment (legacy probe; road is flat). */
  endProbe:  THREE.Object3D;
  obstacles: ObstacleEntity[];
  coins:     CoinEntity[];
  config:    SegmentConfig;
}

export interface TrackGeneratorOptions {
  /** Required when using {@link SegmentRlCoordinator} */
  metrics?: PlayerMetrics;
  segmentRl?: SegmentRlCoordinator;
}

export class TrackGenerator {
  private scene:       THREE.Scene;
  private dda:         DifficultyManager;
  private readonly metrics?: PlayerMetrics;
  private readonly segmentRl?: SegmentRlCoordinator;
  private activeChunks: TrackChunk[] = [];
  private chunkPool:    TrackChunk[] = [];
  private nextChunkZ:  number;
  private segmentId = 0;
  private readonly _groundProbe = new THREE.Object3D();
  private readonly _vecEndY = new THREE.Vector3();
  private fixedTemplate: SegmentTemplate | null = null;
  private templateCounts: Record<SegmentTemplate, number> = emptyTemplateCounts();

  constructor(scene: THREE.Scene, dda: DifficultyManager, options?: TrackGeneratorOptions) {
    this.scene      = scene;
    this.dda        = dda;
    this.metrics    = options?.metrics;
    this.segmentRl  = options?.segmentRl;
    this.nextChunkZ = 0;
  }

  /** Control arm: always use one template (e.g. mixed). */
  setFixedTemplate(template: SegmentTemplate | null): void {
    this.fixedTemplate = template;
  }

  /** Segment templates spawned this run (for thesis telemetry). */
  getTemplateCounts(): Readonly<Partial<Record<SegmentTemplate, number>>> {
    return { ...this.templateCounts };
  }

  reset(): void {
    this.templateCounts = emptyTemplateCounts();
    for (const chunk of this.activeChunks) {
      this.scene.remove(chunk.group);
      this.chunkPool.push(chunk);
    }
    this.activeChunks    = [];
    this.nextChunkZ      = 0;
    this.segmentId       = 0;
    while (this.activeChunks.length < CHUNK_LOOKAHEAD) this.spawnChunk();
  }

  /**
   * Height of the road centerline at world Z (player stands near world z=0).
   * Uses a temporary probe in each chunk’s tilted road frame.
   */
  getGroundYAtWorldZ(worldZ: number): number {
    for (const chunk of this.activeChunks) {
      const cz = chunk.group.position.z;
      const lz = worldZ - cz;
      if (lz > 0.001 || lz < -SEGMENT_LENGTH - 0.001) continue;

      chunk.roadRoot.add(this._groundProbe);
      this._groundProbe.position.set(0, 0, lz);
      this._groundProbe.updateMatrixWorld(true);
      this._groundProbe.getWorldPosition(this._vecEndY);
      chunk.roadRoot.remove(this._groundProbe);
      return this._vecEndY.y;
    }
    return 0;
  }

  /** Road pitch (rad) for the segment containing worldZ — matches tilted roadRoot. */
  getRoadPitchAtWorldZ(worldZ: number): number {
    for (const chunk of this.activeChunks) {
      const cz = chunk.group.position.z;
      const lz = worldZ - cz;
      if (lz > 0.001 || lz < -SEGMENT_LENGTH - 0.001) continue;
      return chunk.config.roadPitchRad;
    }
    return 0;
  }

  update(delta: number): void {
    for (const chunk of this.activeChunks) {
      chunk.group.position.z += delta;
    }
    this.nextChunkZ += delta;

    for (let i = this.activeChunks.length - 1; i >= 0; i--) {
      const chunk = this.activeChunks[i];
      if (chunk.group.position.z > DESPAWN_Z) {
        this.activeChunks.splice(i, 1);
        this.returnChunkToPool(chunk);
      }
    }

    while (this.activeChunks.length < CHUNK_LOOKAHEAD) {
      this.spawnChunk();
    }
  }

  animateCoins(dt: number): void {
    for (const chunk of this.activeChunks) {
      for (const obs of chunk.obstacles) {
        obs.updateSpawnMorph(dt);
      }
      for (const coin of chunk.coins) {
        coin.updateSpawnMorph(dt);
        if (!coin.collected && coin.pickupReady) coin.animate(dt);
      }
    }
  }

  getActiveObstacles(): ObstacleEntity[] {
    const result: ObstacleEntity[] = [];
    for (const chunk of this.activeChunks) {
      const chunkZ = chunk.group.position.z;
      if (chunkZ > SEGMENT_LENGTH || chunkZ < -SEGMENT_LENGTH) continue;
      for (const obs of chunk.obstacles) {
        if (obs.active) result.push(obs);
      }
    }
    return result;
  }

  getActiveCoins(): CoinEntity[] {
    const result: CoinEntity[] = [];
    for (const chunk of this.activeChunks) {
      const chunkZ = chunk.group.position.z;
      if (chunkZ > SEGMENT_LENGTH || chunkZ < -SEGMENT_LENGTH) continue;
      for (const coin of chunk.coins) {
        if (!coin.collected && coin.pickupReady) result.push(coin);
      }
    }
    return result;
  }

  refreshAheadChunks(): void {
    for (const chunk of this.activeChunks) {
      if (chunk.group.position.z < 0) {
        const cz = chunk.group.position.z;
        this.recycleChunk(chunk, this.generateConfig(cz));
        chunk.group.position.y = 0;
        chunk.group.updateMatrixWorld(true);
      }
    }
  }

  private spawnChunk(): void {
    const config = this.generateConfig();
    let chunk: TrackChunk;

    if (this.chunkPool.length > 0) {
      chunk = this.chunkPool.pop()!;
      this.recycleChunk(chunk, config);
    } else {
      chunk = this.buildChunk(config);
    }

    chunk.group.position.set(0, 0, this.nextChunkZ);
    this.nextChunkZ -= SEGMENT_LENGTH;

    this.scene.add(chunk.group);
    chunk.group.updateMatrixWorld(true);

    this.activeChunks.push(chunk);
  }

  private returnChunkToPool(chunk: TrackChunk): void {
    this.removeChunkFromScene(chunk);
    this.chunkPool.push(chunk);
  }

  private removeChunkFromScene(chunk: TrackChunk): void {
    this.scene.remove(chunk.group);
  }

  private generateConfig(chunkBackWorldZ?: number): SegmentConfig {
    const params   = this.dda.params;
    const p        = this.dda.performanceScore;
    const flow     = this.dda.flowState;
    const arch     = this.dda.flowArchetype;
    const template = this.pickSegmentTemplate(p, flow, arch, this.dda.inRecovery);
    this.templateCounts[template] += 1;

    const roadPitchRad = 0;

    let obstacleChance = params.obstacleChance;
    if (template === 'sparse' || template === 'recovery') {
      obstacleChance *= 0.58;
    }
    if (template === 'gauntlet') {
      obstacleChance = Math.min(0.92, obstacleChance * 1.22);
    }
    if (template === 'coin_run') {
      obstacleChance *= 0.52;
    }

    let obstacleRows: ObstacleRow[] = [];
    const coinTrails: CoinTrail[]   = [];
    const id         = this.segmentId++;

    let cadence = initialCadenceState();
    let lastCadenceTag: CadenceTag | undefined;

    let z = 3;
    while (z < SEGMENT_LENGTH - 3) {
      if (Math.random() < obstacleChance) {
        const { row, cadence: cadenceAfterRow } = this.generateObstacleRow(
          z,
          params.maxBlockedLanes,
          template,
          p,
          cadence,
        );
        cadence = cadenceAfterRow;
        obstacleRows.push(row);

        const sp = spacingAfterRow(template, params.minRowGap, cadence, Math.random);
        cadence = sp.nextState;
        lastCadenceTag = sp.tag;
        z += sp.deltaZ;
      } else {
        z += spacingClearRun(params.minRowGap, Math.random);
      }
    }

    if (chunkBackWorldZ !== undefined) {
      obstacleRows = obstacleRows.filter(row => {
        const estWorldZ = chunkBackWorldZ - row.zOffset;
        return Math.abs(estWorldZ) >= NEAR_PLAYER_Z_MARGIN;
      });
    }

    let coinChance = params.coinChance;
    if (template === 'coin_run') {
      coinChance = Math.max(coinChance, 0.88);
    }
    if (template === 'recovery') {
      coinChance = Math.max(coinChance, 0.72);
    }
    if (template === 'gauntlet') {
      coinChance *= 0.75;
    }
    if (template === 'sparse') {
      coinChance *= 0.92;
    }

    if (Math.random() < coinChance) {
      const allBlockedLanes = new Set<number>();
      for (const row of obstacleRows) {
        lanesBlockedByPlacements(row.placements).forEach(l => allBlockedLanes.add(l));
      }
      const clearLanes = [0, 1, 2].filter(l => !allBlockedLanes.has(l)) as (0 | 1 | 2)[];

      if (clearLanes.length > 0) {
        const lane = clearLanes[Math.floor(Math.random() * clearLanes.length)];
        const spacing = (SEGMENT_LENGTH - 7) / params.coinsPerTrail;
        const trail: CoinTrail = {
          lane,
          zStart:  4,
          count:   params.coinsPerTrail,
          spacing,
        };
        if (chunkBackWorldZ !== undefined) {
          let unsafe = false;
          for (let i = 0; i < trail.count; i++) {
            const wz = chunkBackWorldZ - (trail.zStart + i * trail.spacing);
            if (Math.abs(wz) < NEAR_PLAYER_Z_MARGIN) {
              unsafe = true;
              break;
            }
          }
          if (!unsafe) coinTrails.push(trail);
        } else {
          coinTrails.push(trail);
        }
      }
    }

    return {
      id,
      template,
      roadPitchRad,
      lastCadenceTag: lastCadenceTag ?? 'default',
      obstacleRows,
      coinTrails,
    };
  }

  private pickSegmentTemplate(
    p: number,
    flow: FlowState,
    arch: FlowArchetype,
    inRecovery: boolean,
  ): SegmentTemplate {
    if (this.fixedTemplate) return this.fixedTemplate;
    const rng = Math.random;
    if (this.segmentRl && this.metrics) {
      return this.segmentRl.pickTemplate(this.metrics, this.dda, rng, () =>
        pickSegmentTemplateRules(p, flow, arch, rng, inRecovery),
      );
    }
    return pickSegmentTemplateRules(p, flow, arch, rng, inRecovery);
  }

  private rollObstacleType(template: SegmentTemplate, p: number): ObstacleType {
    const fullChance =
      template === 'gauntlet'
        ? 0.12 + Math.min(0.18, p * 0.22)
        : template === 'sparse' || template === 'recovery'
          ? 0.04
          : template === 'coin_run'
            ? 0.05
            : 0.08 + p * 0.1;

    if (Math.random() < fullChance) {
      return ObstacleType.FULL_BARRIER;
    }

    let halfShare = 0.34;
    if (template === 'recovery' || template === 'coin_run') {
      halfShare = 0.28;
    }
    if (template === 'gauntlet') {
      halfShare = 0.38;
    }

    if (Math.random() < halfShare) return ObstacleType.HALF_BARRIER;

    let hurdleUpTo = 0.42;
    if (template === 'recovery' || template === 'coin_run') hurdleUpTo = 0.36;
    if (template === 'gauntlet') hurdleUpTo = 0.46;

    if (Math.random() < hurdleUpTo) return ObstacleType.HURDLE;

    return ObstacleType.SPIKES;
  }

  private stepStaircase(c: CadenceState): 0 | 1 | 2 {
    const order: (0 | 1 | 2)[] = Math.random() < 0.5 ? [0, 1, 2] : [2, 1, 0];
    const idx = order.indexOf(c.staircaseLane);
    c.staircaseLane = order[(idx + 1) % 3];
    return c.staircaseLane;
  }

  private generateObstacleRow(
    z: number,
    maxBlocked: 1 | 2,
    template: SegmentTemplate,
    p: number,
    cadence: CadenceState,
  ): { row: ObstacleRow; cadence: CadenceState } {
    const rowType = this.rollObstacleType(template, p);

    const blockedCount = maxBlocked === 2 && Math.random() > 0.55 ? 2 : 1;
    const placements: ObstaclePlacement[] = [];

    if (blockedCount === 2) {
      const shuffled: (0 | 1 | 2)[] = ([0, 1, 2] as (0 | 1 | 2)[])
        .slice()
        .sort(() => Math.random() - 0.5);
      const blockedLanes = shuffled.slice(0, 2) as [0 | 1 | 2, 0 | 1 | 2];
      for (const lane of blockedLanes) {
        placements.push({ lane, type: rowType });
      }
    } else {
      const useStaircase =
        (rowType === ObstacleType.HALF_BARRIER || rowType === ObstacleType.FULL_BARRIER) &&
        (template === 'gauntlet' || (template === 'mixed' && p > 0.42)) &&
        Math.random() < 0.42;
      const lane: 0 | 1 | 2 = useStaircase
        ? this.stepStaircase(cadence)
        : ([0, 1, 2][Math.floor(Math.random() * 3)]) as 0 | 1 | 2;
      placements.push({ lane, type: rowType });
    }

    return {
      row: { placements, zOffset: z },
      cadence,
    };
  }

  private buildChunk(config: SegmentConfig): TrackChunk {
    const group    = new THREE.Group();
    const roadRoot = new THREE.Group();
    roadRoot.rotation.x = config.roadPitchRad;

    const endProbe = new THREE.Object3D();
    endProbe.position.set(0, 0, -SEGMENT_LENGTH);
    roadRoot.add(endProbe);
    group.add(roadRoot);

    this.addTrackGeometry(roadRoot, config.id);

    const obstacles: ObstacleEntity[] = [];
    const coins:     CoinEntity[]     = [];

    this.populateObstacles(roadRoot, config, obstacles, false);
    this.populateCoins(roadRoot, config, coins, false);

    return { group, roadRoot, endProbe, obstacles, coins, config };
  }

  private recycleChunk(chunk: TrackChunk, config: SegmentConfig): void {
    while (chunk.group.children.length > 0) {
      chunk.group.remove(chunk.group.children[0]);
    }
    chunk.obstacles = [];
    chunk.coins     = [];
    chunk.config    = config;

    const roadRoot = new THREE.Group();
    roadRoot.rotation.x = config.roadPitchRad;

    const endProbe = new THREE.Object3D();
    endProbe.position.set(0, 0, -SEGMENT_LENGTH);
    roadRoot.add(endProbe);
    chunk.group.add(roadRoot);
    chunk.roadRoot = roadRoot;
    chunk.endProbe = endProbe;

    this.addTrackGeometry(roadRoot, config.id);
    this.populateObstacles(roadRoot, config, chunk.obstacles, true);
    this.populateCoins(roadRoot, config, chunk.coins, true);
  }

  private addTrackGeometry(group: THREE.Group, segmentId: number): void {
    group.add(buildTrackSegment());
    group.add(buildEnvironmentSegment(segmentId));
  }

  private populateObstacles(
    group:     THREE.Group,
    config:    SegmentConfig,
    collector: ObstacleEntity[],
    spawnMorph: boolean,
  ): void {
    for (const row of config.obstacleRows) {
      for (const placement of row.placements) {
        const obsGroup = createObstacleGroup(placement.type, placement.lane);
        obsGroup.position.z = -row.zOffset;
        group.add(obsGroup);

        const entity = new ObstacleEntity(obsGroup, placement.type, placement.lane);
        if (spawnMorph) entity.beginSpawnMorph();
        collector.push(entity);
      }
    }
  }

  private populateCoins(
    group:     THREE.Group,
    config:    SegmentConfig,
    collector: CoinEntity[],
    spawnMorph: boolean,
  ): void {
    for (const trail of config.coinTrails) {
      const { lane, zStart, count, spacing } = trail;
      const laneX = LANE_X[lane];
      for (let i = 0; i < count; i++) {
        const mesh = createCoinMesh();
        mesh.position.set(laneX, COIN_HEIGHT, -(zStart + i * spacing));
        group.add(mesh);
        const coin = new CoinEntity(mesh);
        if (spawnMorph) coin.beginSpawnMorph();
        collector.push(coin);
      }
    }
  }
}
