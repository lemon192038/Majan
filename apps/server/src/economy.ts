import { randomInt } from 'node:crypto';
import { DB, tx } from './db/index.js';
import {
  CHARACTERS, CHARACTER_PRICE, COSMETICS, COSTUMES, COSTUME_PRICE, DUPLICATE_POINTS, EXCHANGE_COST, Rarity, RARITIES,
} from './config/catalog.js';
import { MISSIONS, MissionDef, MissionEvent, loginBonusFor } from './config/progression.js';
import { MSG, err, jstDateKey, jstWeekKey } from './util.js';
import { FX_CATEGORIES, FX_DUP_POINTS, FX_EXCHANGE_COST, FxCategory, defaultFx, fxPool } from './config/actionfx.js';
import { bannerOpen, banners, fxFind, fxItems, poolOf, settings, weightOf, RuntimeBanner } from './config/runtime.js';
const fxById = fxFind;

/** CC=クロニクルコイン / EP=交換P / FP=演出P / EVT=イベントP / BP:<ガチャID>=ガチャ専用交換P（D-085） */
export type Currency = 'CC' | 'EP' | 'FP' | 'EVT' | `BP:${string}`;
export const CURRENCIES: Currency[] = ['CC', 'EP', 'FP', 'EVT'];

export async function balance(db: DB, accountId: number, currency: Currency = 'CC'): Promise<number> {
  const r = await db.prepare('SELECT balance_after FROM currency_ledger WHERE account_id = ? AND currency = ? ORDER BY id DESC LIMIT 1').get(accountId, currency) as { balance_after: number } | undefined;
  return r?.balance_after ?? 0;
}

/** CC・EP・FP（演出ポイント）の残高を1クエリで取得 */
export async function balances(db: DB, accountId: number): Promise<{ cc: number; ep: number; fp: number; evt: number }> {
  const q = (c: string) => `(SELECT balance_after FROM currency_ledger WHERE account_id = ? AND currency = '${c}' ORDER BY id DESC LIMIT 1)`;
  const r = await db.prepare(`SELECT ${q('CC')} AS cc, ${q('EP')} AS ep, ${q('FP')} AS fp, ${q('EVT')} AS evt`).get(accountId, accountId, accountId, accountId) as { cc: number | null; ep: number | null; fp: number | null; evt: number | null };
  return { cc: Number(r.cc ?? 0), ep: Number(r.ep ?? 0), fp: Number(r.fp ?? 0), evt: Number(r.evt ?? 0) };
}

/** 台帳への記帳（冪等キー重複時は false を返し何もしない） */
export async function post(db: DB, accountId: number, currency: Currency, amount: number, type: string, ref: string | null, key: string | null): Promise<boolean> {
  if (!Number.isInteger(amount)) throw new Error('amount must be integer');
  return tx(db, async () => {
    // 同一アカウントの記帳を直列化（同時リクエストによる二重消費を防止）
    await db.prepare('SELECT id FROM accounts WHERE id = ? FOR UPDATE').get(accountId);
    if (key && await db.prepare('SELECT 1 FROM currency_ledger WHERE account_id = ? AND idempotency_key = ?').get(accountId, key)) return false;
    const bal = await balance(db, accountId, currency);
    if (bal + amount < 0) throw err(400, 'insufficient', currency === 'CC' ? MSG.noCC : currency === 'FP' ? '演出ポイントが不足しています。' : currency.startsWith('BP:') ? `${banners().find((b) => `BP:${b.id}` === currency)?.exchange?.name ?? '専用交換ポイント'}が不足しています。` : '交換ポイントが不足しています。');
    await db.prepare('INSERT INTO currency_ledger (account_id, currency, amount, balance_after, transaction_type, reference_id, idempotency_key, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(accountId, currency, amount, bal + amount, type, ref, key, Date.now());
    return true;
  });
}

export const grantCC = (db: DB, id: number, amount: number, type: string, ref: string | null, key: string | null) => post(db, id, 'CC', amount, type, ref, key);
export const spendCC = (db: DB, id: number, amount: number, type: string, ref: string | null, key: string | null) => post(db, id, 'CC', -amount, type, ref, key);

/** 台帳の整合性検証（残高 = 金額の総和） */
export async function verifyLedger(db: DB, accountId: number): Promise<boolean> {
  const extra = (await db.prepare("SELECT DISTINCT currency FROM currency_ledger WHERE account_id = ? AND currency LIKE 'BP:%'").all(accountId) as { currency: string }[]).map((r) => r.currency);
  for (const cur of [...CURRENCIES, ...extra]) {
    const rows = await db.prepare('SELECT amount, balance_after FROM currency_ledger WHERE account_id = ? AND currency = ? ORDER BY id').all(accountId, cur) as { amount: number; balance_after: number }[];
    let s = 0;
    for (const r of rows) { s += r.amount; if (s !== r.balance_after || s < 0) return false; }
  }
  return true;
}

/** ガチャ専用交換ポイントの残高（D-085）。{ ガチャID: 残高 } */
export async function bannerPoints(db: DB, accountId: number): Promise<Record<string, number>> {
  const rows = await db.prepare("SELECT l.currency, l.balance_after FROM currency_ledger l WHERE l.account_id = ? AND l.currency LIKE 'BP:%' AND l.id = (SELECT MAX(id) FROM currency_ledger x WHERE x.account_id = l.account_id AND x.currency = l.currency)").all(accountId) as { currency: string; balance_after: number }[];
  return Object.fromEntries(rows.map((r) => [r.currency.slice(3), Number(r.balance_after)]));
}

/** 専用交換ポイントの重複換算（標準キャラは倍率を掛ける） */
export function bannerDupPoints(b: RuntimeBanner, charId: string, rarity: Rarity): number {
  const custom = !!(CHARACTERS.find((c) => c.id === charId) as { custom?: boolean } | undefined)?.custom;
  return Math.round(DUPLICATE_POINTS[rarity] * (custom ? 1 : (b.exchange?.outsiderMult ?? 1)));
}

/** 専用交換ポイントで交換できるキャラ: そのガチャの排出対象のうち管理者作成キャラ（非公開は除く） */
export function bannerExchangeItems(b: RuntimeBanner): string[] {
  if (b.kind !== 'character' || !b.exchange) return [];
  const ids = new Set(RARITIES.flatMap((r) => poolOf(b, r)));
  return CHARACTERS.filter((c) => ids.has(c.id) && (c as { custom?: boolean }).custom && c.releaseStatus !== 'hidden').map((c) => c.id);
}

export async function exchangeBannerCharacter(db: DB, accountId: number, bannerId: string, characterId: string) {
  const b = banners().find((x) => x.id === bannerId && x.exchange && x.visible !== false);
  if (!b || !bannerExchangeItems(b).includes(characterId)) throw err(404, 'not_found', MSG.notFound);
  const c = CHARACTERS.find((x) => x.id === characterId)!;
  return tx(db, async () => {
    if (await ownsItem(db, accountId, 'character', c.id)) throw err(409, 'owned', 'すでに所持しています。');
    await post(db, accountId, `BP:${b.id}`, -EXCHANGE_COST[c.rarity], 'exchange', c.id, null);
    await grantItem(db, accountId, 'character', c.id, `exchange:${b.id}`);
    return { cost: EXCHANGE_COST[c.rarity], bp: await bannerPoints(db, accountId) };
  });
}

export async function history(db: DB, accountId: number, limit = 50) {
  return await db.prepare('SELECT currency, amount, balance_after, transaction_type, reference_id, created_at FROM currency_ledger WHERE account_id = ? ORDER BY id DESC LIMIT ?').all(accountId, limit);
}

export async function ownsItem(db: DB, accountId: number, type: string, id: string): Promise<boolean> {
  return !!await db.prepare('SELECT 1 FROM inventory WHERE account_id = ? AND item_type = ? AND item_id = ?').get(accountId, type, id);
}

/** 付与。既に所持していれば false */
export async function grantItem(db: DB, accountId: number, type: string, id: string, source: string): Promise<boolean> {
  const r = await db.prepare('INSERT OR IGNORE INTO inventory (account_id, item_type, item_id, acquired_at, source) VALUES (?,?,?,?,?)').run(accountId, type, id, Date.now(), source);
  return Number(r.changes) > 0;
}

export async function inventory(db: DB, accountId: number) {
  return await db.prepare('SELECT item_type, item_id, acquired_at, source FROM inventory WHERE account_id = ? ORDER BY acquired_at').all(accountId);
}

// ---------------- ガチャ ----------------

function rollRarity(rates: Partial<Record<Rarity, number>>, rand: (n: number) => number): Rarity {
  // 0.1% 単位の整数抽選で表示確率と一致させる
  const total = 100_000;
  let x = rand(total);
  for (const r of [...RARITIES].reverse()) {
    const w = Math.round((rates[r] ?? 0) * 1000);
    if (x < w) return r;
    x -= w;
  }
  throw new Error('rates do not sum to 100');
}

const atLeastUR = (r: Rarity) => r === 'UR' || r === 'LR';

export interface PullResult { itemId: string; rarity: Rarity; isNew: boolean; points: number; slot: 'normal' | 'guaranteed' | 'pity' }

export async function gachaPull(db: DB, accountId: number, bannerId: string, count: 1 | 10, opts: { free?: boolean; key?: string; rand?: (n: number) => number } = {}): Promise<{ results: PullResult[]; cost: number; bannerId: string; recovered?: boolean }> {
  const b = banners().find((x) => x.id === bannerId);
  if (!b) throw err(404, 'not_found', MSG.notFound);
  // 非公開・期間外のガチャは引けない（ただし同じキーの結果復元は下で許可）
  const open = bannerOpen(b);
  if (count !== 1 && count !== 10) throw err(400, 'invalid', MSG.invalid);
  const rand = opts.rand ?? randomInt;
  return tx(db, async () => {
    // 通信切断後の再送: 同じキーなら確定済みの結果をそのまま返す（再抽選・再課金しない）
    if (opts.key) {
      const prev = await db.prepare('SELECT banner_id, result_items, cost FROM gacha_history WHERE account_id = ? AND idem_key = ?').get(accountId, opts.key) as { banner_id: string; result_items: string; cost: number } | undefined;
      if (prev) return { results: JSON.parse(prev.result_items) as PullResult[], cost: Number(prev.cost), bannerId: prev.banner_id, recovered: true };
    }
    if (!open) throw err(400, 'closed', 'このガチャは現在開催されていません。');
    if (b.limit) {
      const used = await bannerUsed(db, accountId, b.id);
      if (used + count > b.limit) throw err(409, 'limit', `このガチャは1人${b.limit}回までです（残り${Math.max(0, b.limit - used)}回）。`);
    }
    let cost = count === 10 ? b.costTen : b.costSingle;
    if (opts.free) {
      if (!b.freeDaily || count !== 1) throw err(400, 'invalid', MSG.invalid);
      const fk = `free_gacha:${b.id}:${jstDateKey()}`;
      if (await db.prepare('SELECT 1 FROM gacha_history WHERE account_id = ? AND banner_id = ? AND result_items LIKE ?').get(accountId, fk, '%')) throw err(409, 'claimed', MSG.claimed);
      cost = 0;
      await db.prepare('INSERT INTO gacha_history (account_id, banner_id, result_items, pull_count, created_at) VALUES (?,?,?,?,?)').run(accountId, fk, '[]', 0, Date.now());
    }
    const key = opts.key ? `gacha:${opts.key}` : null;
    if (cost > 0 && !await spendCC(db, accountId, cost, 'gacha', b.id, key)) throw err(409, 'duplicate', MSG.dup);
    const st = (await db.prepare('SELECT * FROM gacha_state WHERE account_id = ? AND pool = ?').get(accountId, b.pool) as { since_lr: number; since_ur: number; total: number } | undefined) ?? { since_lr: 0, since_ur: 0, total: 0 };
    const results: PullResult[] = [];
    for (let i = 0; i < count; i++) {
      const { rarity, slot, itemId } = drawOne(b, count, i, st, rand);
      const type = b.kind === 'character' ? 'character' : b.kind === 'actionfx' ? 'actionfx' : 'costume';
      const isNew = await grantItem(db, accountId, type, itemId, `gacha:${b.id}`);
      let points = 0;
      if (!isNew) {
        // 演出ガチャの重複は演出ポイント（FP）、専用交換ポイントのあるキャラガチャはそのポイント（D-085）
        const own = b.exchange && type === 'character';
        points = b.kind === 'actionfx' ? FX_DUP_POINTS[rarity] : own ? bannerDupPoints(b, itemId, rarity) : DUPLICATE_POINTS[rarity];
        await post(db, accountId, b.kind === 'actionfx' ? 'FP' : own ? `BP:${b.id}` : 'EP', points, 'duplicate', itemId, null);
      }
      results.push({ itemId, rarity, isNew, points, slot });
    }
    await db.prepare('INSERT INTO gacha_state (account_id, pool, since_lr, since_ur, total) VALUES (?,?,?,?,?) ON CONFLICT(account_id, pool) DO UPDATE SET since_lr=excluded.since_lr, since_ur=excluded.since_ur, total=excluded.total')
      .run(accountId, b.pool, st.since_lr, st.since_ur, st.total);
    await db.prepare('INSERT INTO gacha_history (account_id, banner_id, result_items, pull_count, created_at, idem_key, cost) VALUES (?,?,?,?,?,?,?)').run(accountId, b.id, JSON.stringify(results), count, Date.now(), opts.key ?? null, cost);
    return { results, cost, bannerId: b.id };
  });
}

/** 1枠の抽選（レアリティ→同レアリティ内を重み付き）。天井カウンター st を更新する。DB は触らない */
export function drawOne(b: RuntimeBanner, count: number, i: number, st: { since_lr: number; since_ur: number; total: number }, rand: (n: number) => number): { rarity: Rarity; slot: PullResult['slot']; itemId: string } {
  let slot: PullResult['slot'] = 'normal';
  let rarity: Rarity;
  if (b.pity.lr && st.since_lr + 1 >= b.pity.lr) { rarity = 'LR'; slot = 'pity'; }
  else if (b.pity.ur && st.since_ur + 1 >= b.pity.ur) {
    const urRates: Partial<Record<Rarity, number>> = {};
    const sum = (b.rates.UR ?? 0) + (b.rates.LR ?? 0);
    if (b.rates.LR) urRates.LR = (b.rates.LR / sum) * 100;
    urRates.UR = 100 - (urRates.LR ?? 0);
    rarity = rollRarity(urRates, rand); slot = 'pity';
  } else if (count === 10 && i === 9) { rarity = rollRarity(b.guaranteedRates, rand); slot = 'guaranteed'; }
  else rarity = rollRarity(b.rates, rand);
  st.total++;
  st.since_lr = rarity === 'LR' ? 0 : st.since_lr + 1;
  st.since_ur = atLeastUR(rarity) ? 0 : st.since_ur + 1;
  const pool = poolOf(b, rarity);
  if (!pool.length) throw err(500, 'config', 'ガチャ設定に排出対象がありません。管理者にお問い合わせください。');
  return { rarity, slot, itemId: pickWeighted(b, pool, rand) };
}

/**
 * 管理者用テスト抽選（D-067）。本番と同じ抽選関数を使うが、CC・所持品・天井・履歴は一切変更しない。
 * sims>0 なら count 連を sims 回まわした集計（天井込み）も返す。
 */
export function testDraw(b: RuntimeBanner, count: 1 | 10, sims = 0, rand: (n: number) => number = randomInt) {
  const st = { since_lr: 0, since_ur: 0, total: 0 };
  const results = Array.from({ length: count }, (_, i) => ({ ...drawOne(b, count, i, st, rand), isNew: true, points: 0 }));
  if (!sims) return { results };
  const s2 = { since_lr: 0, since_ur: 0, total: 0 };
  const rarity: Record<string, number> = {}, items: Record<string, number> = {}, slots: Record<string, number> = {};
  for (let n = 0; n < sims; n++) for (let i = 0; i < count; i++) {
    const d = drawOne(b, count, i, s2, rand);
    rarity[d.rarity] = (rarity[d.rarity] ?? 0) + 1; items[d.itemId] = (items[d.itemId] ?? 0) + 1; slots[d.slot] = (slots[d.slot] ?? 0) + 1;
  }
  return { results, stats: { pulls: sims * count, rarity, items, slots, expected: bannerRates(b) } };
}

/** 同レアリティ内を重みで抽選（サーバー乱数） */
export function pickWeighted(b: RuntimeBanner, pool: string[], rand: (n: number) => number): string {
  const total = pool.reduce((a, id) => a + weightOf(b, id), 0);
  let x = rand(total);
  for (const id of pool) { x -= weightOf(b, id); if (x < 0) return id; }
  return pool[pool.length - 1];
}
async function bannerUsed(db: DB, accountId: number, bannerId: string) {
  const r = await db.prepare('SELECT COALESCE(SUM(pull_count),0) AS n FROM gacha_history WHERE account_id = ? AND banner_id = ?').get(accountId, bannerId) as { n: number };
  return Number(r.n);
}

export async function gachaState(db: DB, accountId: number) {
  const rows = await db.prepare('SELECT pool, since_lr, since_ur, total FROM gacha_state WHERE account_id = ?').all(accountId) as { pool: string; since_lr: number; since_ur: number; total: number }[];
  const freeUsed: string[] = [];
  for (const b of banners().filter((x) => x.freeDaily)) if (await db.prepare('SELECT 1 FROM gacha_history WHERE account_id = ? AND banner_id = ?').get(accountId, `free_gacha:${b.id}:${jstDateKey()}`)) freeUsed.push(b.id);
  const used: Record<string, number> = {};
  for (const b of banners().filter((x) => x.limit)) used[b.id] = await bannerUsed(db, accountId, b.id);
  return { pools: rows, freeUsed, used };
}

/** 提供割合（個別アイテム単位） */
export function bannerRates(b: RuntimeBanner) {
  const items: { itemId: string; rarity: Rarity; rate: number; guaranteedRate: number }[] = [];
  for (const r of RARITIES) {
    const pool = poolOf(b, r);
    const total = pool.reduce((a, id) => a + weightOf(b, id), 0);
    for (const id of pool) { const k = weightOf(b, id) / total; items.push({ itemId: id, rarity: r, rate: (b.rates[r] ?? 0) * k, guaranteedRate: (b.guaranteedRates[r] ?? 0) * k }); }
  }
  return items;
}

// ---------------- ショップ・交換 ----------------

export function shopPrice(type: string, id: string): number | null {
  // 非公開（hidden）のキャラは所持者の表示用にカタログへ残るだけで、購入・交換はできない（D-081）
  if (type === 'character') { const c = CHARACTERS.find((x) => x.id === id && x.releaseStatus !== 'hidden'); return c ? CHARACTER_PRICE[c.rarity] : null; }
  if (type === 'costume') { const c = COSTUMES.find((x) => x.id === id && x.acquisition !== 'default' && x.acquisition !== 'login'); return c ? COSTUME_PRICE[c.rarity] : null; }
  const c = COSMETICS.find((x) => x.id === id && x.type === type && !x.initial);
  return c ? c.price : null;
}

export async function shopBuy(db: DB, accountId: number, type: string, id: string, key?: string) {
  const price = shopPrice(type, id);
  if (price === null) throw err(404, 'not_found', MSG.notFound);
  return tx(db, async () => {
    if (await ownsItem(db, accountId, type, id)) throw err(409, 'owned', 'すでに所持しています。');
    if (type === 'costume') {
      const c = COSTUMES.find((x) => x.id === id)!;
      if (!await ownsItem(db, accountId, 'character', c.characterId)) throw err(400, 'need_character', 'キャラクターを所持していません。');
    }
    if (!await spendCC(db, accountId, price, 'shop', `${type}:${id}`, key ? `shop:${key}` : null)) throw err(409, 'duplicate', MSG.dup);
    await grantItem(db, accountId, type, id, 'shop');
    return { price, balance: await balance(db, accountId) };
  });
}

export async function exchangeCharacter(db: DB, accountId: number, characterId: string) {
  const c = CHARACTERS.find((x) => x.id === characterId && x.releaseStatus !== 'hidden');
  if (!c) throw err(404, 'not_found', MSG.notFound);
  return tx(db, async () => {
    if (await ownsItem(db, accountId, 'character', c.id)) throw err(409, 'owned', 'すでに所持しています。');
    await post(db, accountId, 'EP', -EXCHANGE_COST[c.rarity], 'exchange', c.id, null);
    await grantItem(db, accountId, 'character', c.id, 'exchange');
    return { cost: EXCHANGE_COST[c.rarity], ep: await balance(db, accountId, 'EP') };
  });
}

// ---------------- ログイン報酬 ----------------

export async function claimLoginBonus(db: DB, accountId: number) {
  const dateKey = jstDateKey();
  return tx(db, async () => {
    if (await db.prepare('SELECT 1 FROM login_bonus WHERE account_id = ? AND date_key = ?').get(accountId, dateKey)) throw err(409, 'claimed', MSG.claimed);
    const n = (await db.prepare('SELECT COUNT(*) AS c FROM login_bonus WHERE account_id = ?').get(accountId) as { c: number }).c;
    const day = (n % 30) + 1; // 途切れても没収・リセットしない累計方式
    await db.prepare('INSERT INTO login_bonus (account_id, date_key, cycle_day, created_at) VALUES (?,?,?,?)').run(accountId, dateKey, day, Date.now());
    const reward = loginBonusFor(day, settings().rewards.loginDaily);
    let cc = reward.cc;
    let costume: string | undefined;
    if (reward.costume) {
      if (await grantItem(db, accountId, 'costume', reward.costume, 'login')) costume = reward.costume;
      else cc += 3000;
    }
    await grantCC(db, accountId, cc, 'login_bonus', dateKey, `login:${dateKey}`);
    return { day, cc, costume };
  });
}

export async function loginBonusStatus(db: DB, accountId: number) {
  const r = await db.prepare('SELECT COUNT(*) AS c, COUNT(*) FILTER (WHERE date_key = ?) AS today FROM login_bonus WHERE account_id = ?').get(jstDateKey(), accountId) as { c: number; today: number };
  const n = Number(r.c), claimedToday = Number(r.today) > 0;
  return { totalDays: n, nextDay: (n % 30) + (claimedToday ? 0 : 1), claimedToday, rewards: Array.from({ length: 30 }, (_, i) => loginBonusFor(i + 1)) };
}

// ---------------- ミッション ----------------

const periodKey = (m: MissionDef) => (m.period === 'daily' ? jstDateKey() : m.period === 'weekly' ? jstWeekKey() : 'long');

export async function recordMissionEvent(db: DB, accountId: number, event: MissionEvent, amount = 1) {
  if (amount <= 0) return;
  for (const m of MISSIONS) {
    if (m.event !== event) continue;
    await db.prepare('INSERT INTO user_missions (account_id, mission_id, period_key, progress) VALUES (?,?,?,?) ON CONFLICT(account_id, mission_id, period_key) DO UPDATE SET progress = user_missions.progress + excluded.progress')
      .run(accountId, m.id, periodKey(m), amount);
  }
}

export async function missionList(db: DB, accountId: number) {
  // 2クエリを並行実行（以前はミッションごとに1クエリ）
  const keys = [...new Set(MISSIONS.map(periodKey))];
  const [cr, all] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS c FROM inventory WHERE account_id = ? AND item_type = 'character'").get(accountId) as Promise<{ c: number }>,
    db.prepare(`SELECT mission_id, period_key, progress, claimed_at FROM user_missions WHERE account_id = ? AND period_key IN (${keys.map(() => '?').join(',')})`).all(accountId, ...keys) as Promise<{ mission_id: string; period_key: string; progress: number; claimed_at: number | null }[]>,
  ]);
  const chars = Number(cr.c);
  const rows = new Map<string, { progress: number; claimed_at: number | null }>();
  for (const m of MISSIONS) {
    const r = all.find((x) => x.mission_id === m.id && x.period_key === periodKey(m));
    rows.set(m.id, r ? { progress: r.progress, claimed_at: r.claimed_at } : { progress: 0, claimed_at: null });
  }
  const done = (id: string) => { const m = MISSIONS.find((x) => x.id === id)!; return rows.get(id)!.progress >= m.target; };
  return MISSIONS.map((m) => {
    let progress = rows.get(m.id)!.progress;
    if (m.event === 'characters') progress = chars;
    if (m.event === 'allDaily') progress = MISSIONS.filter((x) => x.period === 'daily' && x.event !== 'allDaily').filter((x) => done(x.id)).length;
    if (m.event === 'allWeekly') progress = MISSIONS.filter((x) => x.period === 'weekly' && x.event !== 'allWeekly').filter((x) => done(x.id)).length;
    return { ...m, progress: Math.min(progress, m.target), claimed: !!rows.get(m.id)!.claimed_at, completed: progress >= m.target };
  });
}

export async function claimMission(db: DB, accountId: number, missionId: string) {
  return tx(db, async () => {
    const m = (await missionList(db, accountId)).find((x) => x.id === missionId);
    if (!m) throw err(404, 'not_found', MSG.notFound);
    if (m.claimed) throw err(409, 'claimed', MSG.claimed);
    if (!m.completed) throw err(400, 'incomplete', 'まだ達成していません。');
    const pk = periodKey(m);
    await db.prepare('INSERT INTO user_missions (account_id, mission_id, period_key, progress, claimed_at) VALUES (?,?,?,?,?) ON CONFLICT(account_id, mission_id, period_key) DO UPDATE SET claimed_at = excluded.claimed_at')
      .run(accountId, m.id, pk, m.progress, Date.now());
    if (!await grantCC(db, accountId, m.reward, 'mission', m.id, `mission:${m.id}:${pk}`)) throw err(409, 'claimed', MSG.claimed);
    return { reward: m.reward };
  });
}

/**
 * D-083: CPU戦・段位戦の歩合報酬。基本報酬（既定300CC）。終局時の点数が開始点を上回れば増加分×歩合（既定0.1）。
 * 例: 開始25000点→終局40000点 = 300＋15000×0.1 = 1800CC。既定は合算（battleAdd=false で多い方）。
 */
export function battleReward(finalPoints: number, startPoints: number, rw = settings().rewards): number {
  const gain = Math.max(0, Math.floor((finalPoints - startPoints) * rw.battleRate));
  return rw.battleAdd ? rw.battleBase + gain : Math.max(rw.battleBase, gain);
}

/** 対局完了報酬（1日上限あり・放置判定済みの対局のみ呼ぶ）。amount 未指定は固定の対局完了報酬 */
export async function rewardGameCompletion(db: DB, accountId: number, matchId: string, amount?: number): Promise<number> {
  const today = jstDateKey();
  const start = Date.parse(today + 'T00:00:00+09:00');
  const n = (await db.prepare("SELECT COUNT(*) AS c FROM currency_ledger WHERE account_id = ? AND transaction_type = 'game_complete' AND created_at >= ?").get(accountId, start) as { c: number }).c;
  const rw = settings().rewards;
  if (n >= rw.dailyCap) return 0;
  const cc = Math.max(0, Math.floor(amount ?? rw.gameComplete));
  if (cc <= 0) return 0;
  return await grantCC(db, accountId, cc, 'game_complete', matchId, `game:${matchId}`) ? cc : 0;
}

export async function economyStats(db: DB) {
  const q = async (sql: string) => (await db.prepare(sql).get()) as Record<string, number>;
  return {
    accounts: (await q('SELECT COUNT(*) AS n FROM accounts')).n,
    ccGranted: (await q("SELECT COALESCE(SUM(amount),0) AS n FROM currency_ledger WHERE currency='CC' AND amount > 0")).n,
    ccSpent: -(await q("SELECT COALESCE(SUM(amount),0) AS n FROM currency_ledger WHERE currency='CC' AND amount < 0")).n,
    avgBalance: (await q("SELECT COALESCE(AVG(b),0) AS n FROM (SELECT (SELECT balance_after FROM currency_ledger l2 WHERE l2.account_id=a.id AND currency='CC' ORDER BY id DESC LIMIT 1) AS b FROM accounts a) t")).n,
    gachaPulls: (await q('SELECT COALESCE(SUM(pull_count),0) AS n FROM gacha_history')).n,
    shopPurchases: (await q("SELECT COUNT(*) AS n FROM currency_ledger WHERE transaction_type='shop'")).n,
    missionClaims: (await q('SELECT COUNT(*) AS n FROM user_missions WHERE claimed_at IS NOT NULL')).n,
    charactersOwnedAvg: (await q("SELECT COALESCE(AVG(c),0) AS n FROM (SELECT COUNT(*) AS c FROM inventory WHERE item_type='character' GROUP BY account_id) t")).n,
    totalCharacters: CHARACTERS.length,
  };
}

// ---------------- アクション演出（D-054） ----------------

export type FxLoadout = Record<FxCategory, string>;
export const defaultLoadout = (): FxLoadout => Object.fromEntries(FX_CATEGORIES.map((c) => [c, defaultFx(c)])) as FxLoadout;

/** 装備中の演出（未設定・未所持は標準にフォールバック） */
export async function fxLoadout(db: DB, accountId: number): Promise<FxLoadout> {
  const out = defaultLoadout();
  const rows = await db.prepare('SELECT e.category, e.item_id FROM actionfx_equip e JOIN inventory i ON i.account_id = e.account_id AND i.item_type = \'actionfx\' AND i.item_id = e.item_id WHERE e.account_id = ?').all(accountId) as { category: FxCategory; item_id: string }[];
  for (const r of rows) { const f = fxById(r.item_id); if (f && f.category === r.category) out[r.category] = r.item_id; }
  return out;
}

/** 複数アカウントの装備をまとめて取得（対局開始時のスナップショット用） */
export async function fxLoadouts(db: DB, ids: number[]): Promise<Map<number, FxLoadout>> {
  const m = new Map<number, FxLoadout>();
  for (const id of ids) m.set(id, defaultLoadout());
  if (!ids.length) return m;
  const rows = await db.prepare(`SELECT e.account_id, e.category, e.item_id FROM actionfx_equip e JOIN inventory i ON i.account_id = e.account_id AND i.item_type = 'actionfx' AND i.item_id = e.item_id WHERE e.account_id IN (${ids.map(() => '?').join(',')})`).all(...ids) as { account_id: number; category: FxCategory; item_id: string }[];
  for (const r of rows) { const f = fxById(r.item_id); const l = m.get(Number(r.account_id)); if (f && l && f.category === r.category) l[r.category] = r.item_id; }
  return m;
}

export async function equipFx(db: DB, accountId: number, category: string, itemId: string): Promise<FxLoadout> {
  if (!(FX_CATEGORIES as string[]).includes(category)) throw err(400, 'invalid', MSG.invalid);
  const cat = category as FxCategory;
  if (itemId === defaultFx(cat)) {
    await db.prepare('DELETE FROM actionfx_equip WHERE account_id = ? AND category = ?').run(accountId, cat);
    return fxLoadout(db, accountId);
  }
  const f = fxById(itemId);
  if (!f || f.category !== cat) throw err(400, 'invalid', 'この枠には装備できない演出です。');
  if (!await ownsItem(db, accountId, 'actionfx', itemId)) throw err(400, 'not_owned', '未所持の演出です。');
  await db.prepare('INSERT INTO actionfx_equip (account_id, category, item_id, updated_at) VALUES (?,?,?,?) ON CONFLICT(account_id, category) DO UPDATE SET item_id = excluded.item_id, updated_at = excluded.updated_at')
    .run(accountId, cat, itemId, Date.now());
  return fxLoadout(db, accountId);
}

/** 演出ポイント交換所 */
export async function exchangeFx(db: DB, accountId: number, itemId: string) {
  const f = fxById(itemId);
  if (!f || f.acquisition !== 'gacha' || f.published === false) throw err(404, 'not_found', MSG.notFound);
  // 期間限定ガチャの演出は、そのガチャの開催期間中のみ交換可能
  if (fxPool(f) !== 'actionfx' && !banners().some((b) => b.kind === 'actionfx' && bannerOpen(b) && (b.items?.length ? b.items.includes(f.id) : b.pool === fxPool(f)))) throw err(400, 'closed', 'この演出の交換期間は終了しました。');
  return tx(db, async () => {
    if (await ownsItem(db, accountId, 'actionfx', f.id)) throw err(409, 'owned', 'すでに所持しています。');
    await post(db, accountId, 'FP', -FX_EXCHANGE_COST[f.rarity], 'fx_exchange', f.id, null);
    await grantItem(db, accountId, 'actionfx', f.id, 'exchange');
    return { cost: FX_EXCHANGE_COST[f.rarity], fp: await balance(db, accountId, 'FP') };
  });
}

/** 演出ガチャの履歴（直近） */
export async function fxGachaHistory(db: DB, accountId: number, limit = 30) {
  const ids = [...new Set(['actionfx', ...banners().filter((b) => b.kind === 'actionfx').map((b) => b.id)])];
  const rows = await db.prepare(`SELECT banner_id, result_items, pull_count, cost, created_at FROM gacha_history WHERE account_id = ? AND banner_id IN (${ids.map(() => '?').join(',')}) ORDER BY id DESC LIMIT ?`).all(accountId, ...ids, limit) as { banner_id: string; result_items: string; pull_count: number; cost: number; created_at: number }[];
  return rows.map((r) => ({ bannerId: r.banner_id, results: JSON.parse(r.result_items) as PullResult[], count: Number(r.pull_count), cost: Number(r.cost), at: Number(r.created_at) }));
}

export async function fxState(db: DB, accountId: number) {
  const [loadout, owned, { fp }, pity] = await Promise.all([
    fxLoadout(db, accountId),
    db.prepare("SELECT item_id, acquired_at FROM inventory WHERE account_id = ? AND item_type = 'actionfx'").all(accountId) as Promise<{ item_id: string; acquired_at: number }[]>,
    balances(db, accountId),
    db.prepare("SELECT since_lr, since_ur, total FROM gacha_state WHERE account_id = ? AND pool = 'actionfx'").get(accountId) as Promise<{ since_lr: number; since_ur: number; total: number } | undefined>,
  ]);
  return { loadout, owned: owned.map((o) => o.item_id), fp, pity: { sinceLr: Number(pity?.since_lr ?? 0), sinceUr: Number(pity?.since_ur ?? 0), total: Number(pity?.total ?? 0) }, pools: Object.fromEntries((await db.prepare("SELECT pool, since_lr, since_ur, total FROM gacha_state WHERE account_id = ?").all(accountId) as { pool: string; since_lr: number; since_ur: number; total: number }[]).map((p) => [p.pool, { sinceLr: Number(p.since_lr), sinceUr: Number(p.since_ur), total: Number(p.total) }])), total: fxItems().filter((f) => f.acquisition === 'gacha' && f.published !== false).length };
}
