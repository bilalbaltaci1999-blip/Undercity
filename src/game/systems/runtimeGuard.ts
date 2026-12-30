/**
 * Quiet in-engine self-healing watchdog & diagnostics hook.
 * - Detects and recovers NaN/Infinity coordinates, sinking below ground/water, and sustained low FPS.
 * - Catches stray runtime errors safely so the animation loop never freezes.
 * - Automatically steps renderer DPR down on sustained mobile FPS drops without noisy UI overlays.
 * - Exposes compact read-only diagnostics on window.__UNDERCITY_DIAG__ for testing.
 */
export interface RuntimeDiagSnapshot {
  errorCount: number;
  lastError: string | null;
  positionRecoveries: number;
  floorRecoveries: number;
  stuckRecoveries: number;
  dprScale: number;
  avgFps: number;
  uptimeSec: number;
}

export class RuntimeGuard {
  private errorCount = 0;
  private lastError: string | null = null;
  private positionRecoveries = 0;
  private floorRecoveries = 0;
  private stuckRecoveries = 0;
  private dprScale = 1.0;
  private lowFpsTimer = 0;
  private highFpsTimer = 0;
  private avgFps = 60;
  private uptimeSec = 0;
  private onErrorHandler: ((e: ErrorEvent) => void) | null = null;
  private onRejectHandler: ((e: PromiseRejectionEvent) => void) | null = null;
  private attached = false;

  public attach(): void {
    if (typeof window === 'undefined' || this.attached) return;
    this.attached = true;
    this.onErrorHandler = (e: ErrorEvent) => {
      this.recordError(e.message || 'Runtime error');
    };
    this.onRejectHandler = (e: PromiseRejectionEvent) => {
      const msg = e.reason instanceof Error ? e.reason.message : String(e.reason ?? 'Promise rejection');
      this.recordError(msg);
    };
    window.addEventListener('error', this.onErrorHandler);
    window.addEventListener('unhandledrejection', this.onRejectHandler);
    this.publishDiag();
  }

  public recordError(message: string): void {
    this.errorCount++;
    this.lastError = message.slice(0, 140);
    this.publishDiag();
  }

  public recordPositionRecovery(): void {
    this.positionRecoveries++;
    this.publishDiag();
  }

  public recordFloorRecovery(): void {
    this.floorRecoveries++;
    this.publishDiag();
  }

  public recordStuckRecovery(): void {
    this.stuckRecoveries++;
    this.publishDiag();
  }

  /**
   * Feeds frame FPS and returns a new recommended DPR scale (0.65..1.0)
   * when performance shifts materially on mobile/tablet GPUs.
   */
  public tickPerf(dt: number, fps: number): number | null {
    // Clamp bad frame deltas (tab suspension, debugger pauses, invalid values) so
    // a single stalled frame cannot instantly trigger multiple quality changes.
    const safeDt = Number.isFinite(dt) ? Math.min(0.25, Math.max(0, dt)) : 0;
    this.uptimeSec += safeDt;
    if (Number.isFinite(fps) && fps > 0) {
      this.avgFps = this.avgFps * 0.92 + fps * 0.08;
    }

    let changed = false;
    if (this.uptimeSec > 4 && this.avgFps < 24 && this.dprScale > 0.65) {
      this.lowFpsTimer += safeDt;
      this.highFpsTimer = 0;
      if (this.lowFpsTimer >= 3.5) {
        this.dprScale = Math.max(0.65, Number((this.dprScale - 0.15).toFixed(2)));
        this.lowFpsTimer = 0;
        changed = true;
      }
    } else if (this.avgFps > 52 && this.dprScale < 1.0) {
      this.highFpsTimer += safeDt;
      this.lowFpsTimer = 0;
      if (this.highFpsTimer >= 8.0) {
        this.dprScale = Math.min(1.0, Number((this.dprScale + 0.1).toFixed(2)));
        this.highFpsTimer = 0;
        changed = true;
      }
    } else {
      this.lowFpsTimer = Math.max(0, this.lowFpsTimer - safeDt * 0.5);
    }

    if (changed) {
      this.publishDiag();
      return this.dprScale;
    }
    return null;
  }

  public getDprScale(): number {
    return this.dprScale;
  }

  public getSnapshot(): RuntimeDiagSnapshot {
    return {
      errorCount: this.errorCount,
      lastError: this.lastError,
      positionRecoveries: this.positionRecoveries,
      floorRecoveries: this.floorRecoveries,
      stuckRecoveries: this.stuckRecoveries,
      dprScale: this.dprScale,
      avgFps: Math.round(this.avgFps),
      uptimeSec: Math.round(this.uptimeSec),
    };
  }

  private publishDiag(): void {
    if (typeof window !== 'undefined') {
      (window as unknown as { __UNDERCITY_DIAG__?: RuntimeDiagSnapshot }).__UNDERCITY_DIAG__ =
        this.getSnapshot();
    }
  }

  public dispose(): void {
    if (typeof window === 'undefined') return;
    if (this.onErrorHandler) window.removeEventListener('error', this.onErrorHandler);
    if (this.onRejectHandler) window.removeEventListener('unhandledrejection', this.onRejectHandler);
    this.onErrorHandler = null;
    this.onRejectHandler = null;
    this.attached = false;
  }
}
