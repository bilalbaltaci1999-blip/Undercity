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
  autoOptimize: boolean;
  lowPerfMode: boolean;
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
  private autoOptimize = true;
  private lowPerfMode = false;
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

  public setAutoOptimize(enabled: boolean): void {
    this.autoOptimize = enabled;
    if (!enabled) {
      this.resetAdaptiveScale();
    }
    this.publishDiag();
  }

  public resetAdaptiveScale(): void {
    this.dprScale = 1.0;
    this.lowPerfMode = false;
    this.lowFpsTimer = 0;
    this.highFpsTimer = 0;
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
   * Feeds frame FPS and returns recommended adaptive DPR scale (0.55..1.0)
   * and lowPerfMode (shedding heavy shadows on struggling low-end phones).
   */
  public tickPerf(dt: number, fps: number): { dprScale: number; lowPerfMode: boolean } | null {
    const safeDt = Number.isFinite(dt) ? Math.min(0.25, Math.max(0, dt)) : 0;
    this.uptimeSec += safeDt;
    if (Number.isFinite(fps) && fps > 0) {
      this.avgFps = this.avgFps * 0.9 + fps * 0.1;
    }

    if (!this.autoOptimize) return null;

    let changed = false;
    if (this.uptimeSec > 2.5 && this.avgFps < 28) {
      this.lowFpsTimer += safeDt;
      this.highFpsTimer = 0;
      if (this.lowFpsTimer >= 1.8) {
        if (this.dprScale > 0.55) {
          this.dprScale = Math.max(0.55, Number((this.dprScale - 0.12).toFixed(2)));
          changed = true;
        } else if (!this.lowPerfMode && this.avgFps < 22) {
          this.lowPerfMode = true;
          changed = true;
        }
        this.lowFpsTimer = 0;
      }
    } else if (this.avgFps > 50 && (this.dprScale < 1.0 || this.lowPerfMode)) {
      this.highFpsTimer += safeDt;
      this.lowFpsTimer = 0;
      if (this.highFpsTimer >= 5.5) {
        if (this.lowPerfMode) {
          this.lowPerfMode = false;
        } else {
          this.dprScale = Math.min(1.0, Number((this.dprScale + 0.08).toFixed(2)));
        }
        this.highFpsTimer = 0;
        changed = true;
      }
    } else {
      this.lowFpsTimer = Math.max(0, this.lowFpsTimer - safeDt * 0.5);
    }

    if (changed) {
      this.publishDiag();
      return { dprScale: this.dprScale, lowPerfMode: this.lowPerfMode };
    }
    return null;
  }

  public getDprScale(): number {
    return this.dprScale;
  }

  public isLowPerfMode(): boolean {
    return this.lowPerfMode;
  }

  public getSnapshot(): RuntimeDiagSnapshot {
    return {
      errorCount: this.errorCount,
      lastError: this.lastError,
      positionRecoveries: this.positionRecoveries,
      floorRecoveries: this.floorRecoveries,
      stuckRecoveries: this.stuckRecoveries,
      dprScale: this.dprScale,
      autoOptimize: this.autoOptimize,
      lowPerfMode: this.lowPerfMode,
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
