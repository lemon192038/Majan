/**
 * スキップ／タップ送りの制御。連打による二重遷移を防ぎ、スキップは必ず結果画面へ到達させる。
 * 抽選結果には一切触れない（表示の進行のみ）。
 */
export class GachaSkipController {
  private lockUntil = 0;
  private skipped = false;
  constructor(private onAdvance: () => void, private onSkipAll: () => void, private debounceMs = 280) {}

  /** 画面タップ: 現在のステップを早送り */
  tap() {
    const now = performance.now();
    if (this.skipped || now < this.lockUntil) return false;
    this.lockUntil = now + this.debounceMs;
    this.onAdvance();
    return true;
  }

  /** スキップボタン: 一度だけ結果画面へ */
  skipAll() {
    if (this.skipped) return false;
    this.skipped = true;
    this.onSkipAll();
    return true;
  }

  /** 新しいステップ開始直後の誤タップ防止 */
  guard(ms = 350) { this.lockUntil = Math.max(this.lockUntil, performance.now() + ms); }
  get isSkipped() { return this.skipped; }
}
