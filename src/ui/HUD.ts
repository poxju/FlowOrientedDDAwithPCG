import { FlowState } from '../dda/DifficultyManager';
import type { FlowArchetype } from '../dda/PlayerArchetype';
import { FlowGraph } from './FlowGraph';

/**
 * Manages all HTML overlay elements: score, distance, DDA panel,
 * flow-zone indicator, menu screen, and game-over screen.
 */
export class HUD {
  private scoreEl:      HTMLElement;
  private distanceEl:   HTMLElement;
  private timeEl:       HTMLElement;
  private speedEl:      HTMLElement;
  private speedSubEl:   HTMLElement;

  // DDA / Flow panel
  private diffFillEl:   HTMLElement;
  private skillFillEl:  HTMLElement;
  private flowLabelEl:    HTMLElement;
  private flowArchetypeEl: HTMLElement;
  private flowPanelEl:  HTMLElement;
  private flowGraph:    FlowGraph;

  private warningEl:    HTMLElement;
  private menuOverlay:  HTMLElement;
  private gameoverOverlay: HTMLElement;
  private finalScore:   HTMLElement;
  private finalDist:    HTMLElement;
  private finalTime:    HTMLElement;
  private finalSpeed:   HTMLElement;
  private hitFlash:     HTMLElement;

  private menuSubtitle: HTMLElement | null;

  constructor() {
    this.scoreEl      = this.q('#hud-score');
    this.distanceEl   = this.q('#hud-distance');
    this.timeEl       = this.q('#hud-time');
    this.speedEl      = this.q('#speed-value');
    this.speedSubEl   = this.q('#speed-sub');

    this.diffFillEl   = this.q('#diff-bar-fill');
    this.skillFillEl  = this.q('#skill-bar-fill');
    this.flowLabelEl     = this.q('#flow-label');
    this.flowArchetypeEl  = this.q('#flow-archetype');
    this.flowPanelEl  = this.q('#flow-panel');
    this.flowGraph    = new FlowGraph('#flow-graph');

    this.warningEl    = this.q('#warning-indicator');
    this.menuOverlay     = this.q('#menu-overlay');
    this.gameoverOverlay = this.q('#gameover-overlay');
    this.finalScore      = this.q('#final-score');
    this.finalDist       = this.q('#final-dist');
    this.finalTime       = this.q('#final-time');
    this.finalSpeed      = this.q('#final-speed');
    this.hitFlash        = this.q('#hit-flash');
    this.menuSubtitle    = document.querySelector<HTMLElement>('#menu-subtitle');
  }

  setExperimentLabel(label: string): void {
    if (this.menuSubtitle) {
      this.menuSubtitle.textContent = label;
    }
  }

  showMenu(): void {
    this.menuOverlay.classList.remove('hidden');
    this.gameoverOverlay.classList.add('hidden');
  }

  showGameOver(score: number, distance: number, elapsedSec: number, bestSpeed: number): void {
    this.gameoverOverlay.classList.remove('hidden');
    this.menuOverlay.classList.add('hidden');
    this.finalScore.textContent = String(score);
    this.finalDist.textContent  = `${Math.floor(distance)}m`;
    this.finalSpeed.textContent = `${bestSpeed.toFixed(1)} m/s`;
    const m = Math.floor(elapsedSec / 60);
    const s = Math.floor(elapsedSec % 60);
    this.finalTime.textContent  = `${m}:${String(s).padStart(2, '0')}`;
  }

  hideOverlays(): void {
    this.menuOverlay.classList.add('hidden');
    this.gameoverOverlay.classList.add('hidden');
  }

  resetSession(): void {
    this.flowGraph.reset();
  }

  update(
    score:      number,
    distance:   number,
    warning:    boolean,
    elapsedSec: number,
    speed:      number,
    difficulty: number,
    skill:      number,
    ddaTarget:  number,
    flowState:  FlowState,
    flowArchetype: FlowArchetype,
  ): void {
    this.scoreEl.textContent    = String(score);
    this.distanceEl.textContent = `${Math.floor(distance)}m`;
    this.speedEl.textContent    = speed.toFixed(1);
    this.speedSubEl.textContent = `${speed.toFixed(1)} m/s`;

    const m = Math.floor(elapsedSec / 60);
    const s = Math.floor(elapsedSec % 60);
    this.timeEl.textContent = `${m}:${String(s).padStart(2, '0')}`;

    const diffPct = Math.min(difficulty * 100, 100);
    this.diffFillEl.style.width       = `${diffPct}%`;
    this.diffFillEl.textContent       = difficulty > 1.0
      ? `${Math.round(difficulty * 100)}%`
      : '';
    this.skillFillEl.style.width      = `${Math.min(Math.round(skill * 100), 100)}%`;

    const STATES: Record<FlowState, { label: string; cls: string }> = {
      boredom: { label: '▽ BOREDOM',  cls: 'state-boredom'  },
      flow:    { label: '● FLOW',     cls: 'state-flow'     },
      anxiety: { label: '△ ANXIETY',  cls: 'state-anxiety'  },
    };
    const { label, cls } = STATES[flowState];
    this.flowLabelEl.textContent = label;
    this.flowPanelEl.className   = `flow-panel ${cls}`;

    const ARCH_LABEL: Record<FlowArchetype, string> = {
      learning: 'Learning curve',
      casual:   'Casual pace',
      skilled:  'Skilled',
      expert:   'Expert pace',
    };
    this.flowArchetypeEl.textContent = ARCH_LABEL[flowArchetype];

    if (warning) {
      this.warningEl.classList.add('active');
    } else {
      this.warningEl.classList.remove('active');
    }

    this.flowGraph.push(elapsedSec, difficulty, skill, ddaTarget, flowState);
  }

  triggerHitFlash(): void {
    this.hitFlash.classList.add('active');
    setTimeout(() => this.hitFlash.classList.remove('active'), 120);
  }

  private q(selector: string): HTMLElement {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`HUD element not found: ${selector}`);
    return el;
  }
}
