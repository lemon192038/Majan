import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export const err = (status: number, code: string, message: string) => new ApiError(status, code, message);

/** ユーザー向けメッセージ（技術用語を避ける） */
export const MSG = {
  auth: 'ログインが必要です。',
  notFound: '見つかりませんでした。',
  noCC: '所持CCが不足しています。',
  claimed: 'この報酬は受け取り済みです。',
  dup: 'すでに処理済みの操作です。',
  invalid: 'この操作は現在実行できません。',
  rate: '操作が多すぎます。少し時間をおいてください。',
  room: 'ルームが見つかりません。',
};

export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  const h = scryptSync(pw, salt, 32);
  return `scrypt$${salt.toString('hex')}$${h.toString('hex')}`;
}
export function verifyPassword(pw: string, stored: string): boolean {
  const [alg, saltHex, hashHex] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const h = scryptSync(pw, Buffer.from(saltHex, 'hex'), 32);
  return timingSafeEqual(h, Buffer.from(hashHex, 'hex'));
}
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
export const randDigits = (n: number) => Array.from({ length: n }, () => randomInt(10)).join('');
const CODE_CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const randCode = (n: number) => Array.from({ length: n }, () => CODE_CH[randomInt(CODE_CH.length)]).join('');

/** JST の日付キー / 週キー */
export function jstDateKey(now = Date.now()): string {
  return new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
}
export function jstWeekKey(now = Date.now()): string {
  const d = new Date(now + 9 * 3600_000);
  const day = (d.getUTCDay() + 6) % 7; // 月曜=0
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
  return 'W' + monday.toISOString().slice(0, 10);
}

/** 簡易レート制限（トークンバケット） */
export class RateLimiter {
  private buckets = new Map<string, { tokens: number; at: number }>();
  constructor(private capacity: number, private perSec: number) {}
  take(key: string, cost = 1): boolean {
    const now = Date.now();
    const b = this.buckets.get(key) ?? { tokens: this.capacity, at: now };
    b.tokens = Math.min(this.capacity, b.tokens + ((now - b.at) / 1000) * this.perSec);
    b.at = now;
    if (b.tokens < cost) { this.buckets.set(key, b); return false; }
    b.tokens -= cost;
    this.buckets.set(key, b);
    if (this.buckets.size > 50000) this.buckets.clear();
    return true;
  }
}

const NG_WORDS = ['死ね', '殺す', 'バカ', 'ばか', 'アホ', 'クズ', 'カス'];
/** NG表現のマスクと個人情報らしき文字列の検出 */
export function moderateText(text: string): { text: string; flagged: boolean; personalInfo: boolean } {
  let t = text.replace(/[\u0000-\u001f]/g, '').slice(0, 200);
  let flagged = false;
  for (const w of NG_WORDS) if (t.includes(w)) { flagged = true; t = t.split(w).join('＊'.repeat(w.length)); }
  const personalInfo = /\d{2,4}-?\d{2,4}-?\d{3,4}/.test(t) || /[\w.+-]+@[\w-]+\.[\w.]+/.test(t) || /(住所|本名|LINE ?ID)/i.test(t);
  return { text: t, flagged, personalInfo };
}
