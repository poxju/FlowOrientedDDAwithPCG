export type GameAction = 'left' | 'right' | 'jump' | 'slide' | 'confirm' | 'export';

type ActionCallback = (action: GameAction) => void;

/**
 * Translates raw keyboard and touch-swipe events into discrete game actions.
 * Multiple listeners can subscribe via `on()`.
 */
export class InputManager {
  private listeners: ActionCallback[] = [];
  private touchStartX = 0;
  private touchStartY = 0;
  private readonly SWIPE_THRESHOLD = 35; // px

  constructor() {
    window.addEventListener('keydown',    this.onKeyDown,    { passive: false });
    window.addEventListener('touchstart', this.onTouchStart, { passive: true  });
    window.addEventListener('touchend',   this.onTouchEnd,   { passive: true  });
  }

  on(cb: ActionCallback): void {
    this.listeners.push(cb);
  }

  off(cb: ActionCallback): void {
    this.listeners = this.listeners.filter(l => l !== cb);
  }

  private emit(action: GameAction): void {
    this.listeners.forEach(cb => cb(action));
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    switch (e.code) {
      case 'ArrowLeft':
      case 'KeyA':
        this.emit('left');
        break;

      case 'ArrowRight':
      case 'KeyD':
        this.emit('right');
        break;

      case 'Space':
      case 'ArrowUp':
      case 'KeyW':
        e.preventDefault();
        this.emit('jump');
        break;

      case 'ArrowDown':
      case 'KeyS':
      case 'ShiftLeft':
      case 'ShiftRight':
        this.emit('slide');
        break;

      case 'Enter':
      case 'KeyR':
        this.emit('confirm');
        break;

      case 'KeyE':
        this.emit('export');
        break;
    }
  };

  private onTouchStart = (e: TouchEvent): void => {
    const t = e.touches[0];
    this.touchStartX = t.clientX;
    this.touchStartY = t.clientY;
  };

  private onTouchEnd = (e: TouchEvent): void => {
    const t = e.changedTouches[0];
    const dx = t.clientX - this.touchStartX;
    const dy = t.clientY - this.touchStartY;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);

    if (absDx < this.SWIPE_THRESHOLD && absDy < this.SWIPE_THRESHOLD) {
      this.emit('confirm');
      return;
    }

    if (absDx > absDy) {
      this.emit(dx > 0 ? 'right' : 'left');
    } else {
      this.emit(dy > 0 ? 'slide' : 'jump');
    }
  };

  destroy(): void {
    window.removeEventListener('keydown',    this.onKeyDown);
    window.removeEventListener('touchstart', this.onTouchStart);
    window.removeEventListener('touchend',   this.onTouchEnd);
  }
}
