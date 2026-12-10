import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import { openPglite } from '../src/db/pglite.js';
import { createApp } from '../src/app.js';
import { gachaPull, verifyLedger, balance, grantCC, battleReward } from '../src/economy.js';
import { settings } from '../src/config/runtime.js';
import { BANNERS } from '../src/config/catalog.js';
import { applyRankPoints, TIERS } from '../src/config/progression.js';
import { botLevelForTier } from '../src/match/manager.js';
import { MAX_LEVEL } from '@mc/ai';

let base = '';
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  app = createApp({ db: await openPglite() });
  app.mm.timing = { turnMs: 400, callMs: 200, awayMs: 50, cpuMinMs: 1, cpuMaxMs: 3, roundEndMs: 5 };
  app.server.keepAliveTimeout = 120_000;
  await new Promise<void>((r) => app.server.listen(0, r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
afterAll(async () => { app.server.close(); for (const r of app.mm.rooms.values()) r.dispose(); await app.db.close(); });

async function api(path: string, opts: { method?: string; body?: unknown; token?: string } = {}) {
  const res = await fetch(base + path, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}
async function user(name: string) {
  const r = await api('/api/auth/register', { body: { name, password: 'password123' } });
  expect(r.status).toBe(200);
  expect(r.data.account.password_hash).toBeUndefined();
  return r.data as { token: string; account: { id: number; public_id: string; friend_code: string } };
}

describe('認証・プロフィール', () => {
  it('登録・ログイン・認証必須', async () => {
    const u = await user('alice');
    expect((await api('/api/me')).status).toBe(401);
    const me = await api('/api/me', { token: u.token });
    expect(me.data.cc).toBe(3000);
    expect(me.data.account.password_hash).toBeUndefined();
    expect((await api('/api/auth/login', { body: { name: 'alice', password: 'wrong-pass' } })).status).toBe(401);
    expect((await api('/api/auth/login', { body: { name: 'alice', password: 'password123' } })).status).toBe(200);
    expect((await api('/api/auth/register', { body: { name: 'alice', password: 'password123' } })).status).toBe(409);
  });
  it('セッションキャッシュ: ログアウト・利用停止は即時反映', async () => {
    const u = await user('cachey');
    expect((await api('/api/me', { token: u.token })).status).toBe(200);
    expect((await api('/api/me', { token: u.token })).status).toBe(200); // キャッシュ命中
    expect((await api('/api/auth/logout', { method: 'POST', token: u.token, body: {} })).status).toBe(200);
    expect((await api('/api/me', { token: u.token })).status).toBe(401);
    const v = await user('cachez');
    const adm = await user('admin');
    await app.db.prepare("UPDATE accounts SET role = 'super_admin' WHERE id = ?").run(adm.account.id);
    expect((await api('/api/me', { token: v.token })).status).toBe(200);
    expect((await api(`/api/admin/players/${v.account.public_id}/status`, { token: adm.token, body: { status: 'suspended', reason: 't' } })).status).toBe(200);
    expect((await api('/api/me', { token: v.token })).status).toBe(401);
  });
  it('学習: サーバーで正誤判定し、初回クリアのみ10CC', async () => {
    const { LESSONS } = await import('../src/config/learn.js');
    const u = await user('learner');
    const pub = await api('/api/learn/lessons');
    expect(pub.data.lessons.length).toBe(LESSONS.length);
    expect(JSON.stringify(pub.data.lessons)).not.toContain('"answer"');
    const l = LESSONS[0];
    const right = l.quiz.map((q) => q.answer);
    const wrong = right.map((a, i) => (i === 0 ? (a + 1) % l.quiz[0].choices.length : a));
    const w = await api('/api/learn/submit', { token: u.token, body: { lessonId: l.id, answers: wrong } });
    expect(w.data.cleared).toBe(false);
    expect(w.data.reward).toBe(0);
    const ok = await api('/api/learn/submit', { token: u.token, body: { lessonId: l.id, answers: right } });
    expect(ok.data.cleared).toBe(true);
    expect(ok.data.reward).toBe(10);
    const again = await api('/api/learn/submit', { token: u.token, body: { lessonId: l.id, answers: right } });
    expect(again.data.reward).toBe(0);
    expect((await api('/api/me', { token: u.token })).data.cc).toBe(3010);
    expect((await api('/api/learn/progress', { token: u.token })).data.map((x: any) => x.lesson_id)).toEqual([l.id]);
    expect((await api('/api/learn/submit', { token: u.token, body: { lessonId: l.id, answers: [0] } })).status).toBe(400);
  });
  it('未所持キャラはメインに設定できない', async () => {
    const u = await user('bob');
    expect((await api('/api/me/profile', { method: 'PATCH', token: u.token, body: { main_character_id: 'amaterasu' } })).status).toBe(400);
    expect((await api('/api/me/profile', { method: 'PATCH', token: u.token, body: { main_character_id: 'kohaku', bio: 'hi' } })).status).toBe(200);
  });
});

describe('経済', () => {
  it('ガチャ: 確率合計100%・天井・台帳整合・残高不足', async () => {
    const db = app.db;
    const u = await user('gacha');
    const id = u.account.id;
    for (const b of BANNERS) expect(Object.values(b.rates).reduce((a, x) => a + (x ?? 0), 0)).toBeCloseTo(100);
    // 10連の最終枠は SSR 以上
    const { grantCC } = await import('../src/economy.js');
    await grantCC(db, id, 1_000_000, 'test', null, null);
    for (let i = 0; i < 20; i++) {
      const r = await gachaPull(db, id, 'standard', 10);
      expect(['SSR', 'UR', 'LR']).toContain(r.results[9].rarity);
    }
    // 天井: 常に N を引く乱数でも 100回目で UR以上, 200回目で LR
    const u2 = await user('pity');
    await grantCC(db, u2.account.id, 1_000_000, 'test', null, null);
    const worst = (n: number) => n - 1; // 最大値 → N
    const rar: string[] = [];
    for (let i = 0; i < 200; i++) rar.push(...(await gachaPull(db, u2.account.id, 'standard', 1, { rand: worst })).results.map((x) => x.rarity));
    expect(['UR', 'LR']).toContain(rar[99]);
    expect(rar[199]).toBe('LR');
    expect(rar.slice(0, 99).every((x) => x === 'N')).toBe(true);
    expect(await verifyLedger(db, id)).toBe(true);
    expect(await verifyLedger(db, u2.account.id)).toBe(true);
    const poor = await user('poor');
    const r = await api('/api/gacha/pull', { token: poor.token, body: { bannerId: 'standard', count: 10 } });
    expect(r.status).toBe(200);
    const r2 = await api('/api/gacha/pull', { token: poor.token, body: { bannerId: 'standard', count: 10 } });
    expect(r2.status).toBe(400);
    expect(r2.data.error.message).toBe('所持CCが不足しています。');
    // 通信切断後の再送（同じキー）は同じ結果を返し、二重課金しない
    const rk = await user('rekey');
    const k1 = await api('/api/gacha/pull', { token: rk.token, body: { bannerId: 'standard', count: 1, idempotencyKey: 'pull-1' } });
    const k2 = await api('/api/gacha/pull', { token: rk.token, body: { bannerId: 'standard', count: 1, idempotencyKey: 'pull-1' } });
    expect(k2.status).toBe(200);
    expect(k2.data.recovered).toBe(true);
    expect(k2.data.results).toEqual(k1.data.results);
    expect(k2.data.cc).toBe(k1.data.cc);
    const f1 = await api('/api/gacha/pull', { token: rk.token, body: { bannerId: 'standard', count: 1, free: true, idempotencyKey: 'free-1' } });
    const f2 = await api('/api/gacha/pull', { token: rk.token, body: { bannerId: 'standard', count: 1, free: true, idempotencyKey: 'free-1' } });
    expect(f1.status).toBe(200);
    expect(f2.data.results).toEqual(f1.data.results);
    expect((await api('/api/gacha/pull', { token: rk.token, body: { bannerId: 'standard', count: 1, free: true, idempotencyKey: 'free-2' } })).status).toBe(409);
    expect(await verifyLedger(db, rk.account.id)).toBe(true);
  });
  it('実際の排出率が表示確率と一致（統計検定の簡易版）', async () => {
    const db = app.db;
    const counts: Record<string, number> = {};
    const N = 5000;
    let seed = 7;
    const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
    const id = ((await db.prepare("SELECT id FROM accounts WHERE display_name = 'pity'").get()) as { id: number }).id;
    await db.prepare('DELETE FROM gacha_state WHERE account_id = ?').run(id);
    await grantCC(db, id, N * 250, 'test', null, null);
    for (let i = 0; i < N / 10; i++) {
      await db.prepare('DELETE FROM gacha_state WHERE account_id = ?').run(id); // 天井の影響を除外
      for (let k = 0; k < 10; k++) for (const x of (await gachaPull(db, id, 'standard', 1, { rand })).results) counts[x.rarity] = (counts[x.rarity] ?? 0) + 1;
    }
    expect(counts.N / N).toBeGreaterThan(0.28); expect(counts.N / N).toBeLessThan(0.32);
    expect(counts.SSR / N).toBeGreaterThan(0.06); expect(counts.SSR / N).toBeLessThan(0.09);
  }, 90000);
  it('ショップ二重購入防止・冪等キー・ログボ二重受取防止', async () => {
    const u = await user('shopper');
    const b1 = await api('/api/shop/buy', { token: u.token, body: { itemType: 'tileSkin', itemId: 'tile_sakura', idempotencyKey: 'k1' } });
    expect(b1.status).toBe(200);
    expect((await api('/api/shop/buy', { token: u.token, body: { itemType: 'tileSkin', itemId: 'tile_sakura', idempotencyKey: 'k2' } })).status).toBe(409);
    expect((await api('/api/login-bonus/claim', { token: u.token, body: {} })).status).toBe(200);
    expect((await api('/api/login-bonus/claim', { token: u.token, body: {} })).status).toBe(409);
    expect(await balance(app.db, u.account.id)).toBe(3000 - 1500 + 100);
    expect((await api('/api/missions/d_game1/claim', { token: u.token, body: {} })).status).toBe(400);
  });
  it('歩合報酬（D-083）: 基本300・25000点超過分×0.1', () => {
    const rw = { ...settings().rewards, battleBase: 300, battleRate: 0.1, battleAdd: true };
    expect(settings().rewards.battleAdd).toBe(true);
    expect(battleReward(40000, 25000, rw)).toBe(1800);
    expect(battleReward(25000, 25000, rw)).toBe(300);
    expect(battleReward(12000, 25000, rw)).toBe(300);
    expect(battleReward(27000, 25000, rw)).toBe(500);
    expect(battleReward(30005, 25000, rw)).toBe(800);
    expect(battleReward(40000, 25000, { ...rw, battleAdd: false })).toBe(1500);
  });
  it('段位昇降', () => {
    expect(applyRankPoints(0, 10, 15).change).toBe('up');
    expect(applyRankPoints(0, 5, -50)).toEqual({ tier: 0, points: 0, change: null });
    const shodan = TIERS.findIndex((t) => t.name === '初段');
    expect(applyRankPoints(shodan, 10, -50).change).toBe('down');
  });
});

describe('アクション演出（D-054）', () => {
  it('カタログ: 7カテゴリ（リーチ・供託棒含む）×20種・標準7種・確率合計100%', async () => {
    const cat = await api('/api/catalog');
    const items = cat.data.actionFx.items as { id: string; category: string; rarity: string; acquisition: string; recipe: { dur: number; parts: unknown[] } }[];
    expect(items.filter((x) => x.acquisition === 'gacha')).toHaveLength(310);
    for (const c of ['pon', 'chi', 'kan', 'tsumo', 'ron', 'riichi', 'stick']) {
      expect(items.filter((x) => x.category === c && x.acquisition === 'gacha' && !(x as any).pool)).toHaveLength(c === 'stick' ? 0 : 20);
      expect(items.filter((x) => x.category === c && (x as any).pool === 'shingeki')).toHaveLength(10);
      expect(items.find((x) => x.id === `fx_${c}_std`)?.acquisition).toBe('default');
    }
    const b = cat.data.banners.find((x: { id: string }) => x.id === 'actionfx');
    const sum = b.items.reduce((a: number, x: { rate: number }) => a + x.rate, 0);
    expect(sum).toBeCloseTo(100, 6);
    expect(b.items).toHaveLength(120);
    expect(b.items.some((x: { itemId: string }) => x.itemId.startsWith('fx_stick_'))).toBe(false);
    // 常設「供託棒ガチャ」: 進撃以外の供託棒 120種（既存20＋追加100）のみ排出
    const sb = cat.data.banners.find((x: { id: string }) => x.id === 'stick');
    expect(sb.name).toBe('供託棒ガチャ'); expect(sb.endAt).toBeNull();
    expect(sb.items).toHaveLength(120);
    expect(sb.items.every((x: { itemId: string }) => x.itemId.startsWith('fx_stick_') && !x.itemId.includes('_sg_'))).toBe(true);
    expect(sb.items.reduce((a: number, x: { rate: number }) => a + x.rate, 0)).toBeCloseTo(100, 6);
    // 期間限定「進撃ガチャ（演出）」: 限定プールのみ・LRなし・確率合計100%・2027-01-01（日本時間）まで
    const sg = cat.data.banners.find((x: { id: string }) => x.id === 'shingeki');
    expect(sg.name).toBe('進撃ガチャ（演出）');
    expect(sg.endAt).toBe('2027-01-01');
    expect(sg.items).toHaveLength(70);
    expect(sg.items.every((x: { itemId: string }) => x.itemId.includes('_sg_'))).toBe(true);
    expect(sg.items.reduce((a: number, x: { rate: number }) => a + x.rate, 0)).toBeCloseTo(100, 6);
    // 供託棒スキンは全てスキンデータを持つ
    for (const x of items.filter((y) => y.category === 'stick')) expect((x as any).stick?.body).toHaveLength(2);
  });
  it('ガチャ→重複FP→交換→装備検証→対局スナップショット', async () => {
    const u = await user('fxuser');
    const db = app.db;
    const id = u.account.id;
    await grantCC(db, id, 1_000_000, 'test', null, null);
    let st = await api('/api/actionfx', { token: u.token });
    expect(st.data.loadout).toEqual({ pon: 'fx_pon_std', chi: 'fx_chi_std', kan: 'fx_kan_std', tsumo: 'fx_tsumo_std', ron: 'fx_ron_std', riichi: 'fx_riichi_std', stick: 'fx_stick_std', other: 'fx_other_std' });
    // 常に先頭アイテムを引く乱数 → 2回目以降は重複になり FP が加算される
    const first = (n: number) => 0 * n;
    const a = await gachaPull(db, id, 'actionfx', 1, { rand: first });
    expect(a.results[0].isNew).toBe(true);
    const b2 = await gachaPull(db, id, 'actionfx', 1, { rand: first });
    expect(b2.results[0].isNew).toBe(false);
    expect(b2.results[0].points).toBeGreaterThan(0);
    expect(await balance(db, id, 'FP')).toBe(b2.results[0].points);
    expect(await balance(db, id, 'EP')).toBe(0);
    expect(await verifyLedger(db, id)).toBe(true);
    // 10連（API）と履歴
    const ten = await api('/api/gacha/pull', { token: u.token, body: { bannerId: 'actionfx', count: 10 } });
    expect(ten.status).toBe(200);
    expect(ten.data.results).toHaveLength(10);
    expect(['SR', 'SSR', 'UR', 'LR']).toContain(ten.data.results[9].rarity);
    const hist = await api('/api/actionfx/history', { token: u.token });
    expect(hist.data.length).toBe(3);
    // 交換所: FP不足は拒否
    const lr = 'fx_ron_worldend';
    expect((await api('/api/actionfx/exchange', { token: u.token, body: { itemId: lr } })).status).toBe(400);
    // 装備: 未所持・他カテゴリは拒否
    expect((await api('/api/actionfx/equip', { token: u.token, body: { category: 'ron', itemId: lr } })).status).toBe(400);
    const owned = a.results[0].itemId;
    const ownedCat = owned.split('_')[1];
    const wrong = ownedCat === 'pon' ? 'chi' : 'pon';
    expect((await api('/api/actionfx/equip', { token: u.token, body: { category: wrong, itemId: owned } })).status).toBe(400);
    expect((await api('/api/actionfx/equip', { token: u.token, body: { category: 'xxx', itemId: owned } })).status).toBe(400);
    const eq = await api('/api/actionfx/equip', { token: u.token, body: { category: ownedCat, itemId: owned } });
    expect(eq.status).toBe(200);
    expect(eq.data.loadout[ownedCat]).toBe(owned);
    // FP を貯めて交換
    await db.prepare("INSERT INTO currency_ledger (account_id, currency, amount, balance_after, transaction_type, created_at) VALUES (?, 'FP', 5000, ?, 'test', ?)").run(id, (await balance(db, id, 'FP')) + 5000, Date.now());
    const ex = await api('/api/actionfx/exchange', { token: u.token, body: { itemId: lr } });
    expect(ex.status).toBe(200);
    expect((await api('/api/actionfx/exchange', { token: u.token, body: { itemId: lr } })).status).toBe(409);
    expect((await api('/api/actionfx/equip', { token: u.token, body: { category: 'ron', itemId: lr } })).status).toBe(200);
    // 供託棒スキン・リーチ演出（LR）を交換して装備。カテゴリ違いは拒否
    await db.prepare("INSERT INTO currency_ledger (account_id, currency, amount, balance_after, transaction_type, created_at) VALUES (?, 'FP', 5000, ?, 'test', ?)").run(id, (await balance(db, id, 'FP')) + 5000, Date.now());
    for (const it of ['fx_stick_amaterasu', 'fx_riichi_genesis']) expect([200, 409]).toContain((await api('/api/actionfx/exchange', { token: u.token, body: { itemId: it } })).status); // 409=ガチャで入手済み
    expect((await api('/api/actionfx/equip', { token: u.token, body: { category: 'riichi', itemId: 'fx_stick_amaterasu' } })).status).toBe(400);
    expect((await api('/api/actionfx/equip', { token: u.token, body: { category: 'stick', itemId: 'fx_stick_amaterasu' } })).status).toBe(200);
    expect((await api('/api/actionfx/equip', { token: u.token, body: { category: 'riichi', itemId: 'fx_riichi_genesis' } })).status).toBe(200);
    // 期間限定「進撃ガチャ（演出）」: 限定演出のみ排出・無料募集なし・独立した天井プール・装備可能
    await db.prepare("INSERT INTO currency_ledger (account_id, currency, amount, balance_after, transaction_type, created_at) VALUES (?, 'CC', 3000, ?, 'test', ?)").run(id, (await balance(db, id, 'CC')) + 3000, Date.now());
    const sp = await api('/api/gacha/pull', { token: u.token, body: { bannerId: 'shingeki', count: 10 } });
    expect(sp.status).toBe(200);
    expect(sp.data.results).toHaveLength(10);
    for (const x of sp.data.results) expect(x.itemId).toMatch(/^fx_[a-z]+_sg_/);
    expect((await api('/api/gacha/pull', { token: u.token, body: { bannerId: 'shingeki', count: 1, free: true } })).status).not.toBe(200);
    const fs = await api('/api/actionfx', { token: u.token });
    expect(fs.data.pools.shingeki.total).toBe(10);
    const got = sp.data.results[0].itemId as string;
    const gotCat = got.split('_')[1];
    expect((await api('/api/actionfx/equip', { token: u.token, body: { category: gotCat, itemId: got } })).status).toBe(200);
    expect((await api('/api/actionfx/history', { token: u.token })).data.some((h: { bannerId: string }) => h.bannerId === 'shingeki')).toBe(true);
    // 以降のスナップショット検証用に装備を戻す
    for (const [c, it] of [['riichi', 'fx_riichi_genesis'], ['stick', 'fx_stick_amaterasu'], ['ron', lr]]) expect((await api('/api/actionfx/equip', { token: u.token, body: { category: c, itemId: it } })).status).toBe(200);
    expect(await verifyLedger(db, id)).toBe(true);
    // 対局開始時のスナップショット: 自分の装備が配信され、途中変更は反映されない
    const c = await connect(u.token);
    const r = await api('/api/matches/cpu', { token: u.token, body: { players: 4, length: 'tonpuu', cpus: [{ level: 1 }, { level: 1 }, { level: 1 }] } });
    c.ws.send(JSON.stringify({ t: 'watch', matchId: r.data.matchId }));
    const s1 = await c.wait((m) => m.t === 'state');
    expect(s1.players[s1.seat].fx.ron).toBe(lr);
    for (const [i, p] of (s1.players as { fx: Record<string, string> }[]).entries()) if (i !== s1.seat) expect(Object.keys(p.fx).sort()).toEqual(['chi', 'kan', 'other', 'pon', 'riichi', 'ron', 'stick', 'tsumo']);
    // リーチ演出・供託棒スキンも同じ仕組みで装備・配信される（他家にも見える装備情報のみ）
    expect(s1.players[s1.seat].fx.stick).toBe('fx_stick_amaterasu');
    expect(s1.players[s1.seat].fx.riichi).toBe('fx_riichi_genesis');
    expect(JSON.stringify(s1.players)).not.toContain('"hand"');
    await api('/api/actionfx/equip', { token: u.token, body: { category: 'ron', itemId: 'fx_ron_std' } });
    st = await api('/api/actionfx', { token: u.token });
    expect(st.data.loadout.ron).toBe('fx_ron_std');
    const n = c.msgs.length;
    c.ws.send(JSON.stringify({ t: 'watch', matchId: r.data.matchId }));
    const s2 = await c.wait((m) => m.t === 'state' && c.msgs.indexOf(m) >= n);
    expect(s2.players[s2.seat].fx.ron).toBe(lr);
    c.ws.close();
  }, 30000);
});

describe('交流', () => {
  it('フレンド申請→承認・DM権限・ブロック', async () => {
    const a = await user('carol'), b = await user('dave');
    // 初期状態では非フレンドからのDMは不可
    expect((await api(`/api/messages/${b.account.public_id}`, { token: a.token, body: { text: 'hi' } })).status).toBe(403);
    expect((await api('/api/friends/request', { token: a.token, body: { friendCode: b.account.friend_code } })).status).toBe(200);
    const fl = await api('/api/friends', { token: b.token });
    expect(fl.data.incoming.length).toBe(1);
    expect((await api(`/api/friends/requests/${fl.data.incoming[0].id}/accept`, { token: b.token, body: {} })).status).toBe(200);
    const m = await api(`/api/messages/${b.account.public_id}`, { token: a.token, body: { text: 'よろしく 090-1234-5678' } });
    expect(m.status).toBe(200);
    expect(m.data.personalInfoWarning).toBe(true);
    expect((await api(`/api/messages/${a.account.public_id}`, { token: b.token })).data.length).toBe(1);
    expect((await api('/api/notifications', { token: b.token })).data.length).toBeGreaterThan(0);
    await api('/api/blocks', { token: b.token, body: { publicId: a.account.public_id } });
    expect((await api(`/api/messages/${b.account.public_id}`, { token: a.token, body: { text: 'hi' } })).status).toBe(404);
    expect((await api(`/api/players/${b.account.public_id}`, { token: a.token })).status).toBe(404);
    expect((await api('/api/friends', { token: a.token })).data.friends.length).toBe(0);
    expect((await api('/api/reports', { token: b.token, body: { publicId: a.account.public_id, reason: 'spam' } })).status).toBe(200);
  });
  it('管理者のみ管理API', async () => {
    const u = await user('eve');
    expect((await api('/api/admin/economy', { token: u.token })).status).toBe(403);
    const ad = (await api('/api/auth/login', { body: { name: 'admin', password: 'password123' } })).data as { token: string };
    expect((await api('/api/admin/economy', { token: ad.token })).status).toBe(200);
    expect((await api(`/api/admin/players/${u.account.public_id}/currency`, { token: ad.token, body: { currency: 'CC', amount: 100, reason: 'お詫び' } })).status).toBe(200);
  });
});

function connect(token: string): Promise<{ ws: WebSocket; msgs: Record<string, any>[]; wait: (pred: (m: Record<string, any>) => boolean, ms?: number) => Promise<Record<string, any>> }> {
  return new Promise((resolve) => {
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws?token=' + token);
    const msgs: Record<string, any>[] = [];
    const waiters: { pred: (m: Record<string, any>) => boolean; res: (m: Record<string, any>) => void }[] = [];
    ws.on('message', (raw) => {
      const m = JSON.parse(String(raw));
      msgs.push(m);
      for (const w of waiters.slice()) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.res(m); }
    });
    const wait = (pred: (m: Record<string, any>) => boolean, ms = 20000) => new Promise<Record<string, any>>((res, rej) => {
      const hit = msgs.find(pred); if (hit) return res(hit);
      waiters.push({ pred, res }); setTimeout(() => rej(new Error('timeout')), ms);
    });
    ws.on('open', () => resolve({ ws, msgs, wait }));
  });
}

describe('対局（サーバー権威）', () => {
  it('CPU戦: 他家手牌非送信・不正操作拒否・完走・牌譜/報酬保存', async () => {
    const u = await user('player1');
    const c = await connect(u.token);
    const r = await api('/api/matches/cpu', { token: u.token, body: { players: 4, length: 'tonpuu', cpus: [{ level: 24, personality: 'attack' }, { level: 1 }, { level: 12, personality: 'call' }], walls: [[1, 2, 3]] } });
    expect(r.status).toBe(200);
    const matchId = r.data.matchId;
    c.ws.send(JSON.stringify({ t: 'watch', matchId }));
    const first = await c.wait((m) => m.t === 'state');
    expect(JSON.stringify(first)).not.toContain('"wall"');
    first.view.players.forEach((p: { hand: unknown }, s: number) => { if (s !== first.seat) expect(p.hand).toBeNull(); });
    // 古い decisionId・手番外操作は拒否
    c.ws.send(JSON.stringify({ t: 'act', matchId, decisionId: -1, action: { type: 'discard', tile: 0 } }));
    await c.wait((m) => m.t === 'error' && m.code === 'stale');
    // 人間は全て手動で即座にツモ切り/パス（自動処理で終局まで）
    let lastDid = -1;
    const loop = setInterval(() => {
      const st = [...c.msgs].reverse().find((m) => m.t === 'state');
      if (!st || st.finished || st.decisionId === lastDid) return;
      const acts = st.view.legalActions as { type: string; tile?: number }[];
      if (!acts.length) return;
      lastDid = st.decisionId;
      const a = acts.find((x) => x.type === 'tsumo' || x.type === 'ron') ?? (st.view.phase === 'turn' ? acts.find((x) => x.type === 'discard') : { type: 'pass' });
      c.ws.send(JSON.stringify({ t: 'act', matchId, decisionId: st.decisionId, action: a }));
    }, 5);
    const end = await c.wait((m) => m.t === 'state' && m.finished, 60000);
    clearInterval(loop);
    expect(end.final.length).toBe(4);
    // 演出用イベント列: 盤面と完全に一致し、非公開情報（ツモ牌・他家手牌）を含まない
    const kinds = new Set<string>();
    let checked = 0;
    for (const m of c.msgs.filter((x) => x.t === 'state' && x.ev)) {
      for (const e of m.ev) {
        if (e.t === 'draw') expect(Object.keys(e).sort()).toEqual(['i', 'rinshan', 'seat', 't']);
        if (e.t === 'discard') {
          const d = m.view.players[e.seat].discards[e.di];
          expect({ tile: d.tile, tsumogiri: d.tsumogiri, riichi: d.riichi }).toEqual({ tile: e.tile, tsumogiri: e.tsumogiri, riichi: e.riichi });
          checked++;
        }
        if (e.t === 'call') {
          kinds.add(e.meld.type);
          const vm = m.view.players[e.seat].melds[e.mi];
          expect(vm.tiles.slice(0, e.meld.tiles.length)).toEqual(e.meld.tiles);
          if (e.meld.type === 'pon' || e.meld.type === 'chi') expect(e.meld.tiles).toHaveLength(3);
          if (e.meld.type === 'chi') expect((e.seat - e.meld.from + 4) % 4).toBe(1);
          checked++;
        }
      }
      m.view.players.forEach((p: { hand: unknown }, s: number) => { if (s !== m.seat) expect(p.hand).toBeNull(); });
    }
    expect(checked).toBeGreaterThan(20);
    expect(kinds.size).toBeGreaterThan(0);
    const rewards = await c.wait((m) => m.t === 'rewards');
    // D-083: CPU戦は歩合報酬（基本300CC＋開始点超過分×0.1）
    const mine = end.final.find((f: { seat: number }) => f.seat === end.seat) ?? end.final[end.seat];
    expect(rewards.cc).toBe(300 + Math.max(0, Math.floor((mine.points - 25000) * 0.1)));
    const hist = await api('/api/matches', { token: u.token });
    expect(hist.data[0].id).toBe(matchId);
    expect(hist.data[0].players).toBe(4);
    expect(hist.data[0].seats).toHaveLength(4);
    const rep = await api(`/api/replays/${matchId}`, { token: u.token });
    expect(rep.data.verified).toBe(true);
    expect(rep.data.record.cpuReasons.length).toBeGreaterThan(0);
    const an = await api(`/api/replays/${matchId}/analysis`, { token: u.token });
    expect(an.data.stats.rounds).toBeGreaterThan(0);
    const st = await api('/api/stats?players=4', { token: u.token });
    expect(st.data.games).toBe(1);
    const other = await user('stranger');
    expect((await api(`/api/replays/${matchId}`, { token: other.token })).status).toBe(404);
    c.ws.close();
  }, 90000);

  it('友人戦: ルーム作成・参加・CPU補充・開始 / 段位戦キュー', async () => {
    const h = await user('host'), g = await user('guest');
    const room = await api('/api/rooms', { token: h.token, body: { players: 3, length: 'tonpuu', password: 'pw', rules: { aka: false } } });
    expect(room.data.rules.aka).toBe(false);
    expect((await api(`/api/rooms/${room.data.code}/join`, { token: g.token, body: { password: 'x' } })).status).toBe(403);
    expect((await api(`/api/rooms/${room.data.code}/join`, { token: g.token, body: { password: 'pw' } })).status).toBe(200);
    expect((await api(`/api/rooms/${room.data.code}/start`, { token: g.token, body: {} })).status).toBe(403);
    const s = await api(`/api/rooms/${room.data.code}/start`, { token: h.token, body: { fillCpu: true } });
    expect(s.status).toBe(200);
    const gr = app.mm.rooms.get(s.data.matchId)!;
    expect(gr.seats.filter((x) => x.cpu).length).toBe(1);
    gr.dispose();
    // D-087: 席のCPUの強さ・性格を変更でき、空席補充も指定した強さになる
    const h2 = await user('host2');
    const r2 = (await api('/api/rooms', { token: h2.token, body: { players: 4, length: 'tonpuu' } })).data;
    const set = await api(`/api/rooms/${r2.code}/cpu`, { token: h2.token, body: { seat: 1, cpu: { level: 3, personality: 'balance' } } });
    expect(set.data.seats[1].cpu.level).toBe(3);
    const ch = set.data.seats[1].characterId;
    const set2 = await api(`/api/rooms/${r2.code}/cpu`, { token: h2.token, body: { seat: 1, cpu: { level: 20, personality: 'balance', characterId: ch } } });
    expect(set2.data.seats[1]).toMatchObject({ characterId: ch, cpu: { level: 20 } });
    expect((await api(`/api/rooms/${r2.code}/cpu`, { token: g.token, body: { seat: 2, cpu: { level: 1 } } })).status).toBe(403);
    const s2 = await api(`/api/rooms/${r2.code}/start`, { token: h2.token, body: { fillCpu: true, cpu: { level: 15, personality: 'balance' } } });
    const g2 = app.mm.rooms.get(s2.data.matchId)!;
    expect(g2.seats.filter((x) => x.cpu).map((x) => x.cpu!.level).sort((a, b) => a - b)).toEqual([15, 15, 20]);
    g2.dispose();
    const q1 = await user('q1'), q2 = await user('q2'), q3 = await user('q3');
    expect((await api('/api/queue/join', { token: q1.token, body: { players: 3, length: 'tonpuu' } })).data.status).toBe('waiting');
    await api('/api/queue/join', { token: q2.token, body: { players: 3, length: 'tonpuu' } });
    const m = await api('/api/queue/join', { token: q3.token, body: { players: 3, length: 'tonpuu' } });
    expect(m.data.status).toBe('matched');
    const rr = app.mm.rooms.get(m.data.matchId)!;
    expect(rr.mode).toBe('ranked');
    expect(rr.seats.every((x) => x.cpu === null)).toBe(true);
    rr.dispose();
    // 人間が揃わなければ実力相当のボットで補充（CPU表記なし）
    app.mm.botFillMs = 30;
    const b1 = await user('bf1');
    const w = await api('/api/queue/join', { token: b1.token, body: { players: 4, length: 'tonpuu' } });
    expect(w.data.status).toBe('waiting');
    let br: any;
    for (let i = 0; i < 100 && !(br = app.mm.activeMatchOf(b1.account.id)); i++) await new Promise((r) => setTimeout(r, 20));
    expect(br).toBeTruthy();
    const bg = app.mm.rooms.get(br)!;
    expect(bg.mode).toBe('ranked');
    expect(bg.seats.filter((x) => x.cpu).length).toBe(3);
    const st = bg.stateFor(b1.account.id) as any;
    expect(st.players.every((p: any) => p.isCpu === false && p.cpu === null && !/CPU/.test(p.name))).toBe(true);
    bg.dispose();
    // 段位→ボットレベル
    expect(botLevelForTier(0)).toBe(3);
    expect(botLevelForTier(21)).toBe(MAX_LEVEL - 1);
    app.mm.botFillMs = 15000;
  });
});
