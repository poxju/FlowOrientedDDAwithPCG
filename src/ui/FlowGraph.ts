import type { FlowState } from '../dda/DifficultyManager';

interface Sample {
  t:      number;
  diff:   number;
  skill:  number;
  target: number;
  flow:   FlowState;
}

/** Rolling window of telemetry (game elapsed seconds). */
const WINDOW_SEC = 42;

const COL_DIFF   = '#00e5ff';
const COL_SKILL  = '#ff2d8b';
const COL_TARGET = '#e0f0ff';
const FLOW_COL: Record<FlowState, string> = {
  boredom: '#6b5ea8',
  flow:    '#00f0a8',
  anxiety: '#ff4b6a',
};

/**
 * Real-time canvas chart: DDA difficulty (P), measured skill, DDA target P,
 * plus a flow-state strip at the bottom.
 */
export class FlowGraph {
  private canvas: HTMLCanvasElement;
  private ctx:    CanvasRenderingContext2D;
  private samples: Sample[] = [];
  private cssW = 260;
  private cssH = 96;

  constructor(canvasId: string) {
    const c = document.querySelector<HTMLCanvasElement>(canvasId);
    if (!c) throw new Error(`FlowGraph canvas not found: ${canvasId}`);
    this.canvas = c;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('FlowGraph: 2d context');
    this.ctx = ctx;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  reset(): void {
    this.samples = [];
    this.draw(0, 0, 0, 0, 'flow');
  }

  /** Push one sample (call each frame while running). */
  push(elapsedSec: number, difficulty: number, skill: number, targetP: number, flow: FlowState): void {
    this.samples.push({ t: elapsedSec, diff: difficulty, skill, target: targetP, flow });
    const cutoff = elapsedSec - WINDOW_SEC;
    while (this.samples.length > 0 && this.samples[0].t < cutoff) {
      this.samples.shift();
    }
    this.draw(elapsedSec, difficulty, skill, targetP, flow);
  }

  private resize(): void {
    const parent = this.canvas.parentElement;
    if (parent) {
      this.cssW = Math.min(320, Math.max(200, parent.clientWidth - 8));
    }
    this.cssH = 96;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.style.width  = `${this.cssW}px`;
    this.canvas.style.height = `${this.cssH}px`;
    this.canvas.width  = Math.floor(this.cssW * dpr);
    this.canvas.height = Math.floor(this.cssH * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.samples.length > 0) {
      const L = this.samples[this.samples.length - 1];
      this.draw(L.t, L.diff, L.skill, L.target, L.flow);
    } else {
      this.draw(0, 0, 0, 0, 'flow');
    }
  }

  private draw(
    _elapsedSec: number,
    _d: number,
    _s: number,
    _t: number,
    _flow: FlowState,
  ): void {
    const w = this.cssW;
    const h = this.cssH;
    const padL = 28;
    const padR = 6;
    const padT = 6;
    const padB = 14;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(10, 6, 22, 0.96)';
    ctx.fillRect(0, 0, w, h);

    if (this.samples.length === 0) {
      ctx.fillStyle = '#5a7a9a';
      ctx.font = '9px ui-monospace, monospace';
      ctx.fillText('DDA …', padL, h / 2);
      return;
    }

    const tMin = this.samples[0].t;
    const tMax = this.samples[this.samples.length - 1].t;
    const tSpan = Math.max(0.001, tMax - tMin);

    let yMax = 1.15;
    for (const s of this.samples) {
      yMax = Math.max(yMax, s.diff, s.skill, s.target);
    }
    yMax *= 1.08;

    const xOf = (t: number) => padL + ((t - tMin) / tSpan) * plotW;
    const yOf = (v: number) => padT + (1 - v / yMax) * plotH;

    // Grid
    ctx.strokeStyle = 'rgba(0, 232, 255, 0.18)';
    ctx.lineWidth   = 1;
    for (const gv of [0, 0.5, 1.0, 1.5, 2.0]) {
      if (gv > yMax) continue;
      const gy = yOf(gv);
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
      ctx.fillStyle = '#8ab4d4';
      ctx.font = '7px ui-monospace, monospace';
      ctx.fillText(gv === 1 ? '1' : gv.toFixed(1), 2, gy + 3);
    }

    // Flow strip (bottom of plot area)
    const stripH = 5;
    const stripY = padT + plotH - stripH;
    for (let i = 0; i < this.samples.length - 1; i++) {
      const a = this.samples[i];
      const b = this.samples[i + 1];
      ctx.fillStyle = FLOW_COL[a.flow] + '99';
      ctx.fillRect(xOf(a.t), stripY, Math.max(1, xOf(b.t) - xOf(a.t)), stripH);
    }
    const last = this.samples[this.samples.length - 1];
    ctx.fillStyle = FLOW_COL[last.flow] + '99';
    ctx.fillRect(xOf(last.t), stripY, 2, stripH);

    // Polylines — target (dashed), skill, diff (on top)
    const line = (key: 'diff' | 'skill' | 'target', color: string, dashed: boolean) => {
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth   = key === 'diff' ? 1.8 : 1.35;
      if (dashed) ctx.setLineDash([4, 3]);
      else ctx.setLineDash([]);
      for (let i = 0; i < this.samples.length; i++) {
        const s = this.samples[i];
        const v = key === 'diff' ? s.diff : key === 'skill' ? s.skill : s.target;
        const x = xOf(s.t);
        const y = yOf(v);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    };

    line('target', COL_TARGET, true);
    line('skill', COL_SKILL, false);
    line('diff', COL_DIFF, false);

    // Legend
    ctx.font = '7px ui-monospace, monospace';
    let lx = padL;
    const leg = [
      ['DDA P', COL_DIFF],
      ['Skill', COL_SKILL],
      ['Target', COL_TARGET],
    ] as const;
    for (const [label, col] of leg) {
      ctx.fillStyle = col;
      ctx.fillText(label, lx, h - 3);
      lx += ctx.measureText(label).width + 10;
    }
  }
}
