import * as THREE        from 'three';
import { Renderer }       from '../renderer/Renderer';
import { Player }         from '../player/Player';
import { InputManager }   from './InputManager';
import { TrackGenerator } from '../pcg/TrackGenerator';
import { ObstacleType } from '../pcg/TrackSegment';
import { DifficultyManager } from '../dda/DifficultyManager';
import { AdaptiveSGA } from '../dda/AdaptiveSGA';
import { PlayerMetrics, type DeathCause } from '../dda/PlayerMetrics';
import type { ObstacleEntity } from '../entities/Obstacle';
import { SegmentRlCoordinator, type SegmentRlMode } from '../pcg/SegmentRlCoordinator';
import { HUD }            from '../ui/HUD';
import { AudioManager }   from './AudioManager';
import { curvedWorldDirector } from '../renderer/CurvedWorld';
import { parseExperimentConfig, experimentArmLabel } from './ExperimentConfig';
import { RunTelemetry } from '../telemetry/RunTelemetry';
export enum GameState { MENU, RUNNING, GAME_OVER }

// Coin pick-up radius (world units)
const COIN_PICKUP_RADIUS = 1.0;

/** +rate per elapsed second, capped at max (distance ticks and coins). */
const SCORE_TIME_MULT_RATE = 0.02;
const SCORE_TIME_MULT_MAX  = 4;

function scoreTimeMultiplier(elapsedSec: number): number {
  return Math.min(SCORE_TIME_MULT_MAX, 1 + elapsedSec * SCORE_TIME_MULT_RATE);
}

function deathCauseForObstacle(type: ObstacleType): DeathCause {
  switch (type) {
    case ObstacleType.FULL_BARRIER:
      return 'full_barrier';
    case ObstacleType.HALF_BARRIER:
      return 'half_barrier';
    case ObstacleType.HURDLE:
      return 'hurdle';
    case ObstacleType.SPIKES:
      return 'spikes';
    default:
      return 'unknown';
  }
}

export class Game {
  private state:   GameState = GameState.MENU;
  private renderer:   Renderer;
  private player:     Player;
  private input:      InputManager;
  private track:      TrackGenerator;
  private dda:        DifficultyManager;
  private adaptiveSGA = new AdaptiveSGA({
    warmupTarget: 150,
    nearMissThreshold: 0.6,
    pDelta: 0.06,
    epsilonStart: 0.4,
    epsilonFloor: 0.05,
    epsilonDecay: 0.995,
  });
  private metrics:    PlayerMetrics;
  private segmentRl:  SegmentRlCoordinator;
  private hud:        HUD;
  private audio:      AudioManager;
  private telemetry:  RunTelemetry;
  private readonly experiment = parseExperimentConfig();
  private readonly segmentMode: SegmentRlMode;

  private score       = 0;
  private distance    = 0;
  private elapsedTime = 0;
  private lastTime    = 0;
  private rafId       = 0;
  private lastSgaAction: string | undefined;

  private readonly _tmpVec = new THREE.Vector3();
  private readonly _nearMissProbe = new THREE.Box3();
  /** When an obstacle’s leading AABB edge crosses this Z, start resolve-time clock (world space). */
  private static readonly THREAT_Z_ENTER = -4.15;
  private obstacleThreatStart = new Map<ObstacleEntity, number>();

  constructor(canvas: HTMLCanvasElement, _hudDiv: HTMLDivElement) {
    this.segmentMode = this.experiment.segmentMode;
    this.renderer = new Renderer(canvas);
    this.metrics  = new PlayerMetrics();
    this.dda      = new DifficultyManager(this.metrics);
    this.segmentRl = new SegmentRlCoordinator(this.segmentMode);
    this.telemetry = new RunTelemetry(this.experiment.participantId);
    this.player   = new Player(this.renderer.scene);
    this.input    = new InputManager();
    this.track    = new TrackGenerator(this.renderer.scene, this.dda, {
      metrics: this.metrics,
      segmentRl: this.segmentRl,
    });
    this.hud      = new HUD();
    this.audio    = new AudioManager();

    this.applyExperimentConfig();
    this.hud.setExperimentLabel(experimentArmLabel(this.experiment));

    this.input.on(action => this.handleAction(action));

    this.hud.showMenu();
  }

  private applyExperimentConfig(): void {
    if (!this.experiment.ddaEnabled) {
      this.dda.setStaticMode(true, 0.5);
      this.track.setFixedTemplate(this.experiment.staticPcgTemplate);
      this.adaptiveSGA.setEnabled(false);
    } else {
      this.dda.setStaticMode(false);
      this.track.setFixedTemplate(null);
      this.adaptiveSGA.setEnabled(this.experiment.adaptiveSgaEnabled);
    }
    this.segmentRl.setMode(this.segmentMode);
  }

  start(): void {
    this.lastTime = performance.now();
    this.rafId    = requestAnimationFrame(this.loop);
  }

  // ── Main loop ─────────────────────────────────────────────────────────────

  private loop = (time: number): void => {
    const dt = Math.min((time - this.lastTime) / 1000, 0.05); // cap at 50ms
    this.lastTime = time;

    if (this.state === GameState.RUNNING) {
      this.update(dt);
    }

    this.renderer.updateCamera(
      this.player.x,
      this.track.getGroundYAtWorldZ(0),
      this.player.y - this.player.groundY,
      this.track.getRoadPitchAtWorldZ(0),
      dt,
    );
    this.renderer.render();
    this.rafId = requestAnimationFrame(this.loop);
  };

  // ── Per-frame update ──────────────────────────────────────────────────────

  private update(dt: number): void {
    this.metrics.tick(dt);
    this.dda.update(dt);
    const speed = this.dda.params.gameSpeed;
    this.metrics.trackSpeed(speed);
    this.telemetry.tickZone(this.dda.flowState, dt);

    // Scroll the world toward the player
    this.track.update(speed * dt);
    this.track.animateCoins(dt);

    curvedWorldDirector.update(dt);

    this.player.setGroundTargetY(this.track.getGroundYAtWorldZ(0));

    // Animate drifting cloud particles for speed sensation
    this.renderer.updateClouds(dt, speed);

    // Update player movement / animation
    this.player.update(dt);

    // Accumulate distance and time
    this.distance    += speed * dt;
    this.elapsedTime += dt;

    const mult = scoreTimeMultiplier(this.elapsedTime);
    // Score from travel (scaled by how long the run has lasted)
    this.score += Math.floor(speed * dt * mult);

    // Collision checks
    this.checkObstacleCollisions();
    this.checkCoinCollisions();

    // Prune old metric events every second (piggy-back on DDA interval)
    this.metrics.pruneOld();

    // Refresh HUD
    this.hud.update(
      this.score,
      this.distance,
      this.player.isWarning,
      this.elapsedTime,
      speed,
      this.dda.performanceScore,
      this.dda.rawSkillScore,
      this.dda.ddaTargetScore,
      this.dda.flowState,
      this.dda.flowArchetype,
    );
  }

  // ── Collision detection ───────────────────────────────────────────────────

  private checkObstacleCollisions(): void {
    const playerAABB = this.player.getAABB();
    const invincible = this.player.isInvincible;
    const active = this.track.getActiveObstacles();
    const activeSet = new Set(active);

    for (const obs of active) {
      if (!obs.active) continue;

      const obsAABB = obs.getAABB();

      // Narrow phase: only test obstacles that are within reach on the Z axis
      if (obsAABB.max.z < -1.5 || obsAABB.min.z > 1.5) continue;

      if (
        !this.obstacleThreatStart.has(obs) &&
        obsAABB.max.z >= Game.THREAT_Z_ENTER &&
        obsAABB.min.z < 1.2
      ) {
        this.obstacleThreatStart.set(obs, this.metrics.survivalTime);
      }

      // Safe-pass: obstacle has clearly scrolled past the player — record once
      if (!obs.passedByPlayer && obsAABB.min.z > 0.6) {
        obs.passedByPlayer = true;
        const t0 = this.obstacleThreatStart.get(obs);
        this.obstacleThreatStart.delete(obs);
        let reactionResolveSec: number | undefined;
        if (t0 !== undefined) {
          reactionResolveSec = Math.max(0, this.metrics.survivalTime - t0);
        }
        this._nearMissProbe.copy(playerAABB).expandByScalar(0.12);
        const nearMiss = this._nearMissProbe.intersectsBox(obsAABB);
        this.metrics.recordObstacle(false, obs.type, { reactionResolveSec, nearMiss });
        continue;
      }

      // Hit detection (skip when invincible)
      if (!invincible && playerAABB.intersectsBox(obsAABB)) {
        obs.passedByPlayer = true;
        this.obstacleThreatStart.delete(obs);
        this.metrics.recordObstacle(true, obs.type, { deathCause: deathCauseForObstacle(obs.type) });
        // Instant difficulty drop — also rebuild ahead chunks so easier
        // content appears immediately, not after 7 pre-built hard chunks
        this.dda.onHit();
        this.track.refreshAheadChunks();
        const dead = this.player.hit();
        this.hud.triggerHitFlash();
        this.audio.playHit();
        if (dead) {
          this.endGame();
          return;
        }

        const deltaAbsorb = this.adaptiveSGA.onRunEnded({
          distanceSurvived: this.distance,
          runDuration:      this.elapsedTime,
          nearMissCount:    this.metrics.nearMissCount,
          firstHitAbsorbed: true,
          deathCause:       null,
        });
        if (deltaAbsorb < 0) {
          this.dda.shiftP(deltaAbsorb);
        }
        this.lastSgaAction = this.adaptiveSGA.getLastAction() ?? undefined;
        this.logAdaptiveSGA();
        break;
      }
    }

    for (const k of [...this.obstacleThreatStart.keys()]) {
      if (!activeSet.has(k)) this.obstacleThreatStart.delete(k);
    }
  }

  private checkCoinCollisions(): void {
    for (const coin of this.track.getActiveCoins()) {
      coin.getWorldPosition(this._tmpVec);
      const dx = Math.abs(this._tmpVec.x - this.player.x);
      const dy = Math.abs(this._tmpVec.y - (this.player.y + 0.9));
      const dz = Math.abs(this._tmpVec.z);
      if (dx < COIN_PICKUP_RADIUS && dy < COIN_PICKUP_RADIUS && dz < COIN_PICKUP_RADIUS) {
        coin.collected     = true;
        coin.mesh.visible  = false;
        this.score += Math.floor(10 * scoreTimeMultiplier(this.elapsedTime));
        this.metrics.recordCoin(true);
        this.audio.playCoin();
      }
    }
  }

  // ── State transitions ─────────────────────────────────────────────────────

  private startGame(): void {
    this.state       = GameState.RUNNING;
    this.score       = 0;
    this.distance    = 0;
    this.elapsedTime = 0;
    this.lastSgaAction = undefined;

    this.metrics.reset();
    this.dda.reset();
    this.segmentRl.reset();
    this.obstacleThreatStart.clear();
    this.telemetry.resetRunZones();
    this.telemetry.nextRunIndex();
    this.player.reset();
    this.track.reset();
    curvedWorldDirector.reset();

    this.renderer.resetCameraFollow(this.player.x);

    this.hud.hideOverlays();
    this.hud.resetSession();
  }

  private endGame(): void {
    if (import.meta.env.DEV) console.log('Run distance:', this.distance);
    this.state = GameState.GAME_OVER;
    const delta = this.adaptiveSGA.onRunEnded({
      distanceSurvived: this.distance,
      runDuration:      this.elapsedTime,
      nearMissCount:    this.metrics.nearMissCount,
      firstHitAbsorbed: false,
      deathCause:       this.metrics.lastDeathCause,
    });
    this.dda.shiftP(delta);
    this.lastSgaAction = this.adaptiveSGA.getLastAction() ?? this.lastSgaAction;

    this.logAdaptiveSGA();
    this.persistRunSummary();

    this.audio.playGameOver();
    this.hud.showGameOver(
      this.score,
      this.distance,
      this.elapsedTime,
      this.metrics.peakSpeed,
    );
  }

  private persistRunSummary(): void {
    const zones = this.telemetry.getZoneSeconds();
    this.telemetry.recordRun({
      runIndex: this.telemetry.currentRunIndex,
      sessionId: this.telemetry.sessionId,
      playerId: this.telemetry.playerId,
      participantId: this.experiment.participantId,
      arm: this.experiment.arm,
      timestamp: new Date().toISOString(),
      durationSec: this.elapsedTime,
      distance: this.distance,
      score: this.score,
      secondsInFlow: zones.flow,
      secondsInBoredom: zones.boredom,
      secondsInAnxiety: zones.anxiety,
      archetypeEnd: this.dda.flowArchetype,
      totalHits: this.metrics.totalHitsCount,
      nearMissCount: this.metrics.nearMissCount,
      peakSpeed: this.metrics.peakSpeed,
      ddaEnabled: this.experiment.ddaEnabled,
      segmentMode: this.segmentMode,
      adaptiveSgaAction: this.lastSgaAction,
      templateCounts: { ...this.track.getTemplateCounts() },
    });
  }

  private logAdaptiveSGA(): void {
    if (!this.experiment.adaptiveSgaEnabled) return;
    this.adaptiveSGA.printQTable();
    console.table(this.adaptiveSGA.history.slice(-10));
  }

  // ── Input handling ────────────────────────────────────────────────────────

  private handleAction(action: string): void {
    switch (this.state) {
      case GameState.MENU:
        if (action === 'confirm') this.startGame();
        break;

      case GameState.RUNNING:
        switch (action) {
          case 'left':
            if (this.player.moveLeft()) this.audio.playSwipe();
            break;
          case 'right':
            if (this.player.moveRight()) this.audio.playSwipe();
            break;
          case 'jump':
            if (this.player.jump()) this.audio.playJump();
            break;
          case 'slide':
            this.player.slide();
            break;
        }
        break;

      case GameState.GAME_OVER:
        if (action === 'confirm') this.startGame();
        if (action === 'export') this.telemetry.exportJsonlDownload();
        break;
    }
  }
}
