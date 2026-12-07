import { registerAudio } from '../audioSession';
import { settings } from '../api';
import { RARITY_FX } from './RarityEffectManager';
import { Rarity } from './types';

/**
 * ガチャ演出の音響（Web Audio によるリアルタイム合成）とボイス（音声合成）。
 * 音声素材ファイルに依存しないため、読み込み失敗が起きない。非対応環境では無音で継続。
 */
class AudioMgr {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private wet: GainNode | null = null;
  private drone: { stop: () => void } | null = null;
  private live = new Set<AudioScheduledSourceNode>();

  /** ユーザー操作（ボタン押下）内で呼ぶ: iPad Safari の自動再生制限を解除 */
  unlock() {
    try {
      this.ctx ??= registerAudio(new (window.AudioContext || (window as any).webkitAudioContext)());
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      if (!this.master) {
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
        // 簡易リバーブ（フィードバックディレイ）
        const d = this.ctx.createDelay(1); d.delayTime.value = 0.23;
        const fb = this.ctx.createGain(); fb.gain.value = 0.38;
        const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3200;
        this.wet = this.ctx.createGain(); this.wet.gain.value = 0.5;
        this.wet.connect(d); d.connect(f); f.connect(fb); fb.connect(d); f.connect(this.master);
      }
    } catch { this.ctx = null; }
    try { if ('speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(''); u.volume = 0; speechSynthesis.speak(u); } } catch { /* ボイス非対応 */ }
  }

  private get vol() { return settings.value.volume; }
  private ok() {
    if (!this.ctx || !this.master || this.vol <= 0) return false;
    this.master.gain.value = 0.55 * this.vol;
    return true;
  }
  private track<T extends AudioScheduledSourceNode>(n: T): T { this.live.add(n); n.onended = () => this.live.delete(n); return n; }

  private tone(freq: number, at: number, dur: number, type: OscillatorType, gain: number, wet = 0.5, glideTo?: number) {
    const c = this.ctx!;
    const o = this.track(c.createOscillator()), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, at);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + Math.min(0.03, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g); g.connect(this.master!);
    if (wet > 0 && this.wet) { const w = c.createGain(); w.gain.value = wet; g.connect(w); w.connect(this.wet); }
    o.start(at); o.stop(at + dur + 0.05);
  }

  private noise(at: number, dur: number, f0: number, f1: number, gain: number, q = 1.2) {
    const c = this.ctx!;
    const buf = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * dur)), c.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    const s = this.track(c.createBufferSource()); s.buffer = buf;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q;
    f.frequency.setValueAtTime(f0, at); f.frequency.exponentialRampToValueAtTime(f1, at + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(gain, at + dur * 0.4); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    s.connect(f); f.connect(g); g.connect(this.master!);
    s.start(at); s.stop(at + dur);
  }

  /** 暗転〜宇宙空間の持続音 */
  startDrone() {
    if (!this.ok() || this.drone) return;
    const c = this.ctx!, t = c.currentTime;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 1.5);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(300, t); f.frequency.linearRampToValueAtTime(1400, t + 6);
    const os = [55, 82.41, 110.3].map((hz, i) => { const o = this.track(c.createOscillator()); o.type = i ? 'sawtooth' : 'sine'; o.frequency.value = hz; o.detune.value = i * 6; o.connect(f); o.start(t); return o; });
    f.connect(g); g.connect(this.master!);
    this.drone = { stop: () => { const n = c.currentTime; g.gain.cancelScheduledValues(n); g.gain.setValueAtTime(g.gain.value, n); g.gain.exponentialRampToValueAtTime(0.0001, n + 0.6); os.forEach((o) => o.stop(n + 0.7)); } };
  }
  stopDrone() { this.drone?.stop(); this.drone = null; }

  /** 流星・召喚光の風切り音 */
  whoosh(count = 1) {
    if (!this.ok()) return;
    const t = this.ctx!.currentTime;
    for (let i = 0; i < Math.min(count, 5); i++) this.noise(t + i * 0.07, 0.9, 400, 5200, 0.25 / Math.sqrt(count), 2);
  }

  /** 魔法陣の展開音 */
  circle() {
    if (!this.ok()) return;
    const t = this.ctx!.currentTime;
    [261.63, 392, 523.25, 783.99].forEach((f, i) => this.tone(f, t + i * 0.12, 1.4, 'sine', 0.08, 0.8));
  }

  /** エネルギー収束（上昇音） */
  rise(sec: number, r: Rarity) {
    if (!this.ok()) return;
    const t = this.ctx!.currentTime;
    this.tone(110, t, sec, 'sawtooth', 0.05, 0.3, r === 'LR' ? 1760 : 880);
    this.noise(t, sec, 200, 6000, 0.12, 0.8);
  }

  /** 昇格（色が変わる瞬間） */
  promote(r: Rarity) {
    if (!this.ok()) return;
    const t = this.ctx!.currentTime;
    this.tone(880, t, 0.5, 'square', 0.05, 0.6, 1760);
    RARITY_FX[r].chord.slice(-3).forEach((f, i) => this.tone(f, t + 0.05 + i * 0.05, 0.9, 'triangle', 0.07, 0.8));
  }

  /** 爆発・公開の衝撃音 */
  impact(r: Rarity) {
    if (!this.ok()) return;
    const t = this.ctx!.currentTime;
    const strong = r === 'SSR' || r === 'UR' || r === 'LR';
    this.tone(strong ? 90 : 140, t, strong ? 1.2 : 0.5, 'sine', strong ? 0.5 : 0.25, 0, 35);
    this.noise(t, strong ? 1.1 : 0.4, 3000, 300, strong ? 0.35 : 0.15, 0.7);
  }

  /** レアリティ別の和音（アルペジオ） */
  chime(r: Rarity) {
    if (!this.ok()) return;
    const fx = RARITY_FX[r], t = this.ctx!.currentTime;
    const step = r === 'N' ? 0 : r === 'LR' ? 0.11 : 0.07;
    fx.chord.forEach((f, i) => this.tone(f, t + i * step, 1.6 + i * 0.1, fx.wave, 0.09, 0.9));
    if (r === 'UR' || r === 'LR') fx.chord.forEach((f, i) => this.tone(f * 2, t + 0.6 + i * 0.05, 1.2, 'sine', 0.04, 1));
    if (r === 'LR') [98, 146.83, 196].forEach((f) => this.tone(f, t, 3.5, 'sawtooth', 0.05, 0.6));
  }

  /** カードめくり */
  flip(r: Rarity) {
    if (!this.ok()) return;
    const t = this.ctx!.currentTime;
    this.noise(t, 0.18, 1800, 4000, 0.08, 3);
    this.tone(RARITY_FX[r].chord[0] * 2, t + 0.04, 0.35, 'sine', 0.05, 0.5);
  }

  /** キャラクター固有のモチーフ（短い旋律） */
  motif(notes: number[]) {
    if (!this.ok()) return;
    const t = this.ctx!.currentTime + 0.2;
    notes.forEach((n, i) => this.tone(440 * Math.pow(2, n / 12), t + i * 0.18, 0.6, 'triangle', 0.08, 0.9));
  }

  /** 専用ボイス（音声合成）。非対応なら字幕のみ */
  voice(line: string, pitch: number, rate: number) {
    const v = settings.value.voice;
    if (v <= 0 || !('speechSynthesis' in window)) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(line.replace(/[「」…]/g, ''));
      u.lang = 'ja-JP'; u.pitch = pitch; u.rate = rate; u.volume = v;
      const ja = speechSynthesis.getVoices().find((x) => x.lang.startsWith('ja'));
      if (ja) u.voice = ja;
      speechSynthesis.speak(u);
    } catch { /* 無音で継続 */ }
  }

  /** 麻雀アクション演出の効果音（レシピの sfx 設定から合成） */
  actionFx(k: string, notes: number[] = [], strong = false) {
    if (!this.ok()) return;
    const t = this.ctx!.currentTime;
    const g = strong ? 1.4 : 1;
    switch (k) {
      case 'whoosh': this.noise(t, 0.5, 500, 4500, 0.2 * g, 2); break;
      case 'impact': this.tone(150, t, 0.45, 'sine', 0.3 * g, 0, 50); this.noise(t, 0.25, 2500, 400, 0.12 * g, 0.8); break;
      case 'boom': this.tone(90, t, 1.0, 'sine', 0.45 * g, 0, 32); this.noise(t, 0.9, 2000, 200, 0.25 * g, 0.6); break;
      case 'zap': this.tone(1800, t, 0.35, 'square', 0.05 * g, 0.4, 120); this.noise(t, 0.3, 6000, 1500, 0.2 * g, 1.5); break;
      case 'rise': this.tone(160, t, 0.8, 'sawtooth', 0.05 * g, 0.4, 1200); this.noise(t, 0.8, 300, 5000, 0.08 * g, 0.8); break;
      case 'drum': [0, 0.16, 0.3].forEach((d) => this.tone(70, t + d, 0.3, 'sine', 0.4 * g, 0, 40)); break;
      case 'glass': this.noise(t, 0.2, 5000, 9000, 0.12 * g, 4); break;
      case 'bell': this.tone(880, t, 1.6, 'sine', 0.08 * g, 0.9); this.tone(880 * 2.76, t, 0.9, 'sine', 0.03 * g, 0.9); break;
      case 'choir': [220, 277.18, 329.63].forEach((f) => { this.tone(f, t, 1.8, 'sawtooth', 0.025 * g, 0.9); this.tone(f * 1.005, t, 1.8, 'triangle', 0.03 * g, 0.9); }); break;
      default: this.tone(660, t, 0.5, 'triangle', 0.08 * g, 0.7);
    }
    const wave: OscillatorType = k === 'choir' || k === 'bell' ? 'sine' : 'triangle';
    notes.slice(0, 8).forEach((n, i) => this.tone(523.25 * Math.pow(2, n / 12), t + 0.08 + i * 0.09, 0.7, wave, 0.07, 0.9));
  }

  /** スキップ・終了時: 鳴っている音をすべて止める（二重再生防止） */
  stopAll() {
    this.stopDrone();
    for (const n of this.live) { try { n.stop(); } catch { /* 停止済み */ } }
    this.live.clear();
    try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch { /* 無視 */ }
  }
}

export const GachaAudioManager = new AudioMgr();
