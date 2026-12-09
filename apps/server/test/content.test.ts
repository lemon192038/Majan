import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AddressInfo } from 'node:net';
import { openPglite } from '../src/db/pglite.js';
import { createApp } from '../src/app.js';
import { imageSize, sniff } from '../src/content.js';

// 1x1 透過PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

let base = '';
let app: ReturnType<typeof createApp>;
beforeAll(async () => {
  app = createApp({ db: await openPglite() });
  await new Promise<void>((r) => app.server.listen(0, r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
afterAll(async () => { app.server.close(); for (const r of app.mm.rooms.values()) r.dispose(); await app.db.close(); });

async function api(path: string, opts: { method?: string; body?: unknown; token?: string } = {}) {
  const res = await fetch(base + path, { method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  return { status: res.status, data: await res.json() };
}
async function user(name: string) {
  const r = await api('/api/auth/register', { body: { name, password: 'password123' } });
  return r.data as { token: string; account: { id: number } };
}

describe('ファイル判定', () => {
  it('先頭バイトで形式を判定し、SVG/HTML は拒否', () => {
    expect(sniff(new Uint8Array(Buffer.from(PNG, 'base64')))).toBe('image/png');
    expect(imageSize(new Uint8Array(Buffer.from(PNG, 'base64')), 'image/png')).toEqual({ w: 1, h: 1 });
    expect(sniff(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull();
    expect(sniff(new TextEncoder().encode('<html><body>hello world</body></html>'))).toBeNull();
  });
});

describe('コンテンツ制作（D-060）', () => {
  let sup: Awaited<ReturnType<typeof user>>, u: Awaited<ReturnType<typeof user>>;
  let img = '';
  beforeAll(async () => {
    sup = await user('studio_boss');
    await app.db.prepare("UPDATE accounts SET role = 'super_admin' WHERE id = ?").run(sup.account.id);
    u = await user('studio_user');
  });

  it('素材: 一般ユーザーは操作不可。管理者はアップロード・検索・配信できる', async () => {
    expect((await api('/api/admin/assets', { token: u.token, body: { kind: 'character', name: 'x', data: PNG } })).status).toBe(403);
    expect((await api('/api/admin/assets', { token: u.token })).status).toBe(403);
    const bad = await api('/api/admin/assets', { token: sup.token, body: { kind: 'character', name: 'svg', data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64') } });
    expect(bad.status).toBe(400);
    expect((await api('/api/admin/assets', { token: sup.token, body: { kind: 'se', name: '音のはず', data: PNG } })).status).toBe(400); // 種類と中身の不一致
    const up = await api('/api/admin/assets', { token: sup.token, body: { kind: 'character', name: 'テスト立ち絵', tags: 'テスト, 立ち絵', data: `data:image/png;base64,${PNG}` } });
    expect(up.status).toBe(200);
    expect(up.data).toMatchObject({ mime: 'image/png', width: 1, height: 1, tags: ['テスト', '立ち絵'] });
    img = up.data.id;
    const list = await api('/api/admin/assets?q=立ち絵', { token: sup.token });
    expect(list.data.items.map((a: { id: string }) => a.id)).toContain(img);
    const res = await fetch(`${base}/api/assets/${img}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await res.arrayBuffer()).toString('base64')).toBe(PNG);
    expect((await fetch(`${base}/api/assets/a_000000000000000000000000`)).status).toBe(404);
  });

  it('キャラクター: 作成→公開→カタログ・恒常ガチャへ合流→所持者がいれば削除不可', async () => {
    expect((await api('/api/admin/characters', { token: u.token, body: { name: 'x' } })).status).toBe(403);
    const c = await api('/api/admin/characters', { token: sup.token, body: { name: '星詠みのテスト', rarity: 'MR', world: 'ファンタジー', attribute: '星', description: '説明', tags: ['新キャラ'] } });
    expect(c.status).toBe(200);
    const id = c.data.id as string;
    expect(c.data.status).toBe('draft');
    // 下書きはカタログに出ない
    expect((await api('/api/catalog')).data.characters.some((x: { id: string }) => x.id === id)).toBe(false);
    // 画像なしでは公開できない
    expect((await api(`/api/admin/characters/${id}/status`, { token: sup.token, body: { status: 'published' } })).status).toBe(400);
    const up = await api(`/api/admin/characters/${id}`, { method: 'PUT', token: sup.token, body: { ...c.data, images: { art: img, thumb: img }, fx: { showMs: 4000, pos: 'left', scale: 1.2, order: 1 } } });
    expect(up.status).toBe(200);
    expect(up.data.version).toBe(2);
    // 古い version での更新は競合
    expect((await api(`/api/admin/characters/${id}`, { method: 'PUT', token: sup.token, body: { ...c.data, version: 1 } })).status).toBe(409);
    expect((await api(`/api/admin/characters/${id}/status`, { token: sup.token, body: { status: 'published' } })).status).toBe(200);
    const cat = (await api('/api/catalog')).data;
    const ch = cat.characters.find((x: { id: string }) => x.id === id);
    expect(ch).toMatchObject({ name: '星詠みのテスト', rarity: 'LR', rarityLabel: 'MR', custom: true, art: `/api/assets/${img}`, acquisition: 'event' });
    expect(cat.costumes.some((x: { id: string }) => x.id === `${id}_default`)).toBe(true);
    expect(cat.rarities.map((r: { id: string }) => r.id)).toEqual(expect.arrayContaining(['N', 'LR', 'MR', 'EX', 'SP']));
    // 恒常ガチャへ登録 → 提供割合に入る
    expect((await api(`/api/admin/characters/${id}/gacha`, { token: sup.token, body: { bannerId: 'standard', on: true } })).status).toBe(200);
    const std = (await api('/api/catalog')).data.banners.find((b: { id: string }) => b.id === 'standard');
    expect(std.items.some((x: { itemId: string }) => x.itemId === id)).toBe(true);
    expect(std.items.reduce((a: number, x: { rate: number }) => a + x.rate, 0)).toBeCloseTo(100, 6);
    // 使用中の素材は削除不可
    const del = await api(`/api/admin/assets/${img}`, { method: 'DELETE', token: sup.token });
    expect(del.status).toBe(409);
    expect((await api(`/api/admin/assets/${img}/usage`, { token: sup.token })).data.usage[0]).toMatchObject({ type: 'character', id });
    // 複製
    const dup = await api(`/api/admin/characters/${id}/duplicate`, { token: sup.token, body: {} });
    expect(dup.data).toMatchObject({ status: 'draft', name: '星詠みのテスト（複製）' });
    expect((await api(`/api/admin/characters/${dup.data.id}`, { method: 'DELETE', token: sup.token })).status).toBe(200);
    // 所持者がいると削除・下書き戻し不可、非公開は可（所持者の表示は維持）
    await app.db.prepare("INSERT INTO inventory (account_id, item_type, item_id, acquired_at, source) VALUES (?, 'character', ?, ?, 'test')").run(u.account.id, id, Date.now());
    expect((await api(`/api/admin/characters/${id}`, { method: 'DELETE', token: sup.token })).status).toBe(409);
    expect((await api(`/api/admin/characters/${id}/status`, { token: sup.token, body: { status: 'draft' } })).status).toBe(409);
    expect((await api(`/api/admin/characters/${id}/status`, { token: sup.token, body: { status: 'hidden' } })).status).toBe(200);
    const after = (await api('/api/catalog')).data;
    expect(after.characters.find((x: { id: string }) => x.id === id)).toMatchObject({ releaseStatus: 'hidden', acquisition: 'event' });
    expect(after.banners.find((b: { id: string }) => b.id === 'standard').items.some((x: { itemId: string }) => x.itemId === id)).toBe(false);
    // 非公開キャラは交換P・CCで入手できない（D-081）
    const v = await user('hiddenbuyer');
    await post(app.db, v.account.id, 'EP', 100000, 'test', null, null);
    expect((await api('/api/exchange', { token: v.token, body: { characterId: id } })).status).toBe(404);
    expect((await api('/api/shop/buy', { token: v.token, body: { itemType: 'character', itemId: id, idempotencyKey: 'k-hidden' } })).status).toBe(404);
    // 公開に戻すと交換できる
    expect((await api(`/api/admin/characters/${id}/status`, { token: sup.token, body: { status: 'published' } })).status).toBe(200);
    expect((await api('/api/exchange', { token: v.token, body: { characterId: id } })).status).toBe(200);
  });

  it('レアリティ: 追加・編集でき、初期レアリティと使用中のものは削除不可', async () => {
    const cur = (await api('/api/admin/rarities', { token: sup.token })).data.items;
    const add = [...cur, { id: 'GOD', label: 'GOD', base: 'LR', color: '#ff00ff', frame: 'rainbow', bgEffect: 'galaxy', rate: 0.1 }];
    const r = await api('/api/admin/rarities', { method: 'PUT', token: sup.token, body: { items: add } });
    expect(r.status).toBe(200);
    expect(r.data.items.at(-1)).toMatchObject({ id: 'GOD', base: 'LR' });
    expect((await api('/api/admin/rarities', { method: 'PUT', token: sup.token, body: { items: add.filter((x: { id: string }) => x.id !== 'MR') } })).status).toBe(400);
    expect((await api('/api/admin/rarities', { method: 'PUT', token: sup.token, body: { items: [...add, { ...add[0], id: 'BAD', base: 'XX' }] } })).status).toBe(400);
    expect((await api('/api/admin/rarities', { method: 'PUT', token: u.token, body: { items: add } })).status).toBe(403);
  });
});

describe('アニメーション制作（D-061）', () => {
  let sup: Awaited<ReturnType<typeof user>>, u: Awaited<ReturnType<typeof user>>;
  let img = '';
  beforeAll(async () => {
    sup = await user('anim_boss');
    await app.db.prepare("UPDATE accounts SET role = 'super_admin' WHERE id = ?").run(sup.account.id);
    u = await user('anim_user');
    img = (await api('/api/admin/assets', { token: sup.token, body: { kind: 'logo', name: 'アニメ用ロゴ', data: PNG } })).data.id;
  });

  it('権限・入力検証・作成〜公開〜カタログ配信〜削除', async () => {
    const body = { name: '登場演出A', dur: 2500, rarities: ['MR', 'nope'], logo: img, layers: [
      { type: 'image', asset: img, start: 100, end: 2000, fadeIn: 200, fadeOut: 300, x: 0, y: -20, w: 60, scaleFrom: 2, scaleTo: 1, move: 'up', ease: 'back', glow: '#ffcc00' },
      { type: 'text', text: '降臨', start: 500, end: 2500, w: 40, color: '#ff0000' },
      { type: 'effect', effect: 'rays', start: 0, end: 1200 },
    ], kind: 'mahjong', item: { category: 'riichi', rarity: 'SR' }, auto: { on: true, actions: ['riichi'] } };
    expect((await api('/api/admin/animations', { token: u.token, body })).status).toBe(403);
    expect((await api('/api/admin/animations', { token: u.token })).status).toBe(403);
    // 不正値
    expect((await api('/api/admin/animations', { token: sup.token, body: { ...body, name: '' } })).status).toBe(400);
    expect((await api('/api/admin/animations', { token: sup.token, body: { ...body, dur: 99999 } })).status).toBe(400);
    // 最大60秒（D-078）
    expect((await api('/api/admin/animations', { token: sup.token, body: { ...body, dur: 60001 } })).status).toBe(400);
    expect((await api('/api/admin/animations', { token: sup.token, body: { ...body, dur: 60000, layers: [{ type: 'image', asset: img, start: 30000, end: 60000 }] } })).data.dur).toBe(60000);
    expect((await api('/api/admin/animations', { token: sup.token, body: { ...body, layers: [{ type: 'image', asset: img, start: 500, end: 400 }] } })).status).toBe(400);
    expect((await api('/api/admin/animations', { token: sup.token, body: { ...body, layers: [{ type: 'image', asset: img, start: 0, end: 500, fadeIn: 400, fadeOut: 400 }] } })).status).toBe(400);
    expect((await api('/api/admin/animations', { token: sup.token, body: { ...body, layers: [{ type: 'sound', asset: img, start: 0 }] } })).status).toBe(400); // 画像を効果音に
    expect((await api('/api/admin/animations', { token: sup.token, body: { ...body, layers: [{ type: 'image', asset: 'a_000000000000000000000000', start: 0, end: 500 }] } })).status).toBe(404);
    expect((await api('/api/admin/animations', { token: sup.token, body: { ...body, layers: [{ type: 'image', x: 500, asset: img }] } })).status).toBe(400);
    const c = await api('/api/admin/animations', { token: sup.token, body });
    expect(c.status).toBe(200);
    // 自動挿入は廃止（D-070）: 常に OFF で保存
    expect(c.data).toMatchObject({ kind: 'mahjong', item: { category: 'riichi', rarity: 'SR', pool: null, icon: '🎬' }, status: 'draft', version: 1, rarities: ['MR'], auto: { on: false } });
    // 麻雀演出は所属・レアリティ必須
    expect((await api('/api/admin/animations', { token: sup.token, body: { ...body, item: { rarity: 'SR' } } })).status).toBe(400);
    expect((await api('/api/admin/animations', { token: sup.token, body: { ...body, item: { category: 'stick', rarity: 'SR' } } })).status).toBe(400);
    expect((await api('/api/admin/animations', { token: sup.token, body: { ...body, item: { category: 'pon', rarity: 'XX' } } })).status).toBe(400);
    expect((await api('/api/admin/animations', { token: sup.token, body: { ...body, kind: 'bogus' } })).status).toBe(400);
    expect(c.data.layers).toHaveLength(3);
    expect(c.data.layers[0]).toMatchObject({ scaleFrom: 2, move: 'up', ease: 'back', glow: '#ffcc00' });
    const id = c.data.id;
    // 下書きはカタログに出ない → 公開で出る
    expect((await api('/api/catalog')).data.animations.some((a: { id: string }) => a.id === id)).toBe(false);
    expect((await api(`/api/admin/animations/${id}/status`, { token: sup.token, body: { status: 'published' } })).status).toBe(200);
    const pub = (await api('/api/catalog')).data.animations.find((a: { id: string }) => a.id === id);
    expect(pub).toMatchObject({ name: '登場演出A', dur: 2500 });
    expect(pub.created_by).toBeUndefined();
    // 楽観ロック
    expect((await api(`/api/admin/animations/${id}`, { token: sup.token, method: 'PUT', body: { ...body, version: 1 } })).status).toBe(409);
    const up = await api(`/api/admin/animations/${id}`, { token: sup.token, method: 'PUT', body: { ...body, name: '登場演出B', version: 2 } });
    expect(up.data).toMatchObject({ name: '登場演出B', version: 3 });
    // 素材の使用箇所にアニメーションが出る
    expect((await api(`/api/admin/assets/${img}/usage`, { token: sup.token })).data.usage).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'animation', id })]));
    // 複製
    const d = await api(`/api/admin/animations/${id}/duplicate`, { token: sup.token, body: {} });
    expect(d.data).toMatchObject({ status: 'draft', name: '登場演出B（複製）' });
    // 種類（D-069）: 麻雀演出はガチャ系（キャラ登場・レアリティ・ガチャ）に使えない
    expect((await api('/api/admin/characters', { token: sup.token, body: { name: '演出NG', rarity: 'N', fx: { introAnim: id } } })).status).toBe(400);
    expect((await api('/api/admin/rarities', { token: sup.token, method: 'PUT', body: { items: [{ id: 'N', introAnim: id }] } })).status).toBe(400);
    // ガチャ演出に変更すると自動挿入は強制OFF
    const g = await api(`/api/admin/animations/${id}`, { token: sup.token, method: 'PUT', body: { ...body, name: '登場演出B', kind: 'gacha', version: 3 } });
    expect(g.data).toMatchObject({ kind: 'gacha', version: 4, item: null });
    // キャラの専用登場演出に使われていると削除不可
    const ch = await api('/api/admin/characters', { token: sup.token, body: { name: '演出テスト', rarity: 'N', fx: { introAnim: id } } });
    expect(ch.status).toBe(200);
    const list = await api('/api/admin/animations', { token: sup.token });
    expect(list.data.items.find((a: { id: string }) => a.id === id).usedBy[0]).toContain('演出テスト');
    // 使用中は種類を変更できない
    expect((await api(`/api/admin/animations/${id}`, { token: sup.token, method: 'PUT', body: { ...body, kind: 'mahjong', version: 4 } })).status).toBe(409);
    expect((await api(`/api/admin/animations/${id}`, { token: sup.token, method: 'DELETE' })).status).toBe(409);
    expect((await api(`/api/admin/characters/${ch.data.id}`, { token: sup.token, method: 'DELETE' })).status).toBe(200);
    expect((await api(`/api/admin/animations/${id}`, { token: sup.token, method: 'DELETE' })).status).toBe(200);
    expect((await api('/api/catalog')).data.animations.some((a: { id: string }) => a.id === id)).toBe(false);
    // 監査ログ
    const audit = await app.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE 'anim_%'").get() as { n: number };
    expect(Number(audit.n)).toBeGreaterThanOrEqual(5);
  });
});

import { pickWeighted, post } from '../src/economy.js';
describe('ガチャ制作（D-065）', () => {
  let sup: Awaited<ReturnType<typeof user>>;
  let original: any[] = [];
  beforeAll(async () => {
    sup = await user('gacha_boss');
    await app.db.prepare("UPDATE accounts SET role = 'super_admin' WHERE id = ?").run(sup.account.id);
    original = (await api('/api/admin/banners', { token: sup.token })).data.banners;
  });
  afterAll(async () => { await api('/api/admin/banners', { token: sup.token, method: 'PUT', body: { banners: original, reason: 'テスト後の復元' } }); });

  it('重み付き抽選（サーバー乱数）', () => {
    const b: any = { weights: { a: 1, b: 3, c: 0 } };
    const hit = (x: number) => pickWeighted(b, ['a', 'b'], () => x);
    expect([0, 1, 2, 3].map(hit)).toEqual(['a', 'b', 'b', 'b']);
  });

  it('個別比率・画像/説明・回数上限・日時指定の期間を保存し、提供割合と抽選に反映', async () => {
    const std = original.find((b) => b.id === 'standard');
    const cat0 = (await api('/api/catalog')).data;
    const ns = cat0.characters.filter((c: any) => c.rarity === 'N' && c.acquisition === 'gacha').map((c: any) => c.id);
    expect(ns.length).toBeGreaterThanOrEqual(3);
    const img = (await api('/api/admin/assets', { token: sup.token, body: { kind: 'background', name: 'バナー', data: PNG } })).data.id;
    const mine = { ...structuredClone(std), id: 'test_custom', pool: 'test_custom', name: 'テスト制作ガチャ', visible: true, freeDaily: true, limit: 2,
      items: ns.slice(0, 3), weights: { [ns[0]]: 3, [ns[1]]: 1, [ns[2]]: 0 }, image: img, logo: null, description: 'テスト用の説明',
      startAt: '2026-01-01T00:00', endAt: null, rates: { N: 100 }, guaranteedRates: { N: 100 }, pity: {} };
    // 不正値
    for (const bad of [{ weights: { x: -1 } }, { weights: { x: 1.5 } }, { image: 'javascript:alert(1)' }, { limit: 0 }, { startAt: '2026-01-01 10:00' }, { description: 'x'.repeat(501) }]) {
      expect((await api('/api/admin/banners', { token: sup.token, method: 'PUT', body: { banners: [...original, { ...mine, ...bad }], reason: 'テスト' } })).status).toBe(400);
    }
    expect((await api('/api/admin/banners', { token: sup.token, method: 'PUT', body: { banners: [...original, mine], reason: 'テスト' } })).status).toBe(200);
    const cat = (await api('/api/catalog')).data;
    const b = cat.banners.find((x: any) => x.id === 'test_custom');
    expect(b).toMatchObject({ image: img, description: 'テスト用の説明', limit: 2 });
    const rate = (id: string) => b.items.find((i: any) => i.itemId === id)?.rate;
    expect(rate(ns[0])).toBeCloseTo(75);
    expect(rate(ns[1])).toBeCloseTo(25);
    expect(rate(ns[2])).toBeUndefined(); // 比率0は排出しない
    // 回数上限（無料分を含む）
    const u = await user('gacha_limit_user');
    const f = await api('/api/gacha/pull', { token: u.token, body: { bannerId: 'test_custom', count: 1, free: true, idempotencyKey: 'tc-free' } });
    expect(f.status).toBe(200);
    expect([ns[0], ns[1]]).toContain(f.data.results[0].itemId);
    expect((await api('/api/gacha/state', { token: u.token })).data.used.test_custom).toBe(1);
    const ten = await api('/api/gacha/pull', { token: u.token, body: { bannerId: 'test_custom', count: 10, idempotencyKey: 'tc-10' } });
    expect(ten.status).toBe(409);
    expect(JSON.stringify(ten.data)).toMatch(/"limit"/);
    // 開始前（日時指定）は引けない
    const future = { ...mine, startAt: '2099-01-01T10:00' };
    expect((await api('/api/admin/banners', { token: sup.token, method: 'PUT', body: { banners: [...original, future], reason: 'テスト' } })).status).toBe(200);
    expect((await api('/api/catalog')).data.banners.some((x: any) => x.id === 'test_custom')).toBe(false);
    expect((await api('/api/gacha/pull', { token: u.token, body: { bannerId: 'test_custom', count: 1, idempotencyKey: 'tc-f2' } })).status).toBe(400);
  });
});

describe('ガチャ演出の連動（D-066）', () => {
  it('バナーのアニメーション指定を検証し、使用中は削除できない', async () => {
    const sup = await user('gfx_boss');
    await app.db.prepare("UPDATE accounts SET role = 'super_admin' WHERE id = ?").run(sup.account.id);
    const original = (await api('/api/admin/banners', { token: sup.token })).data.banners;
    const img = (await api('/api/admin/assets', { token: sup.token, body: { kind: 'logo', name: 'g', data: PNG } })).data.id;
    const an = (await api('/api/admin/animations', { token: sup.token, body: { name: 'ガチャ開始', dur: 1000, layers: [{ type: 'image', asset: img, start: 0, end: 1000 }] } })).data.id;
    const put = (anims: unknown) => api('/api/admin/banners', { token: sup.token, method: 'PUT', body: { banners: original.map((b: any) => (b.id === 'standard' ? { ...b, anims } : b)), reason: 'テスト' } });
    expect((await put({ start: 'javascript:x' })).status).toBe(400);
    expect((await put({ byRarity: { ssr: an } })).status).toBe(400);
    expect((await put({ start: an, byRarity: { SSR: an, MR: an } })).status).toBe(200);
    expect((await api('/api/catalog')).data.banners.find((b: any) => b.id === 'standard').anims).toMatchObject({ start: an, byRarity: { SSR: an } });
    const list = (await api('/api/admin/animations', { token: sup.token })).data.items;
    expect(list.find((x: any) => x.id === an).usedBy.join()).toContain('恒常キャラクター募集');
    expect((await api(`/api/admin/animations/${an}`, { token: sup.token, method: 'DELETE' })).status).toBe(409);
    await api('/api/admin/banners', { token: sup.token, method: 'PUT', body: { banners: original, reason: '復元' } });
    expect((await api(`/api/admin/animations/${an}`, { token: sup.token, method: 'DELETE' })).status).toBe(200);
  });
});

describe('ガチャのテスト抽選（D-067）', () => {
  it('管理者のみ。保存前の設定で抽選でき、CC・所持品・天井・履歴は変わらない。集計は設定確率に近い', async () => {
    const sup = await user('gtest_boss');
    await app.db.prepare("UPDATE accounts SET role = 'super_admin' WHERE id = ?").run(sup.account.id);
    const u = await user('gtest_user');
    expect((await api('/api/admin/gacha/test', { token: u.token, body: { bannerId: 'standard', count: 1 } })).status).toBe(403);
    const snap = async () => JSON.stringify(await Promise.all([
      app.db.prepare('SELECT COUNT(*) AS n FROM gacha_history WHERE account_id = ?').get(sup.account.id),
      app.db.prepare('SELECT COUNT(*) AS n FROM inventory WHERE account_id = ?').get(sup.account.id),
      app.db.prepare('SELECT COUNT(*) AS n FROM gacha_state WHERE account_id = ?').get(sup.account.id),
      app.db.prepare('SELECT COUNT(*) AS n FROM currency_ledger WHERE account_id = ?').get(sup.account.id),
    ]));
    const before = await snap();
    const ten = await api('/api/admin/gacha/test', { token: sup.token, body: { bannerId: 'standard', count: 10 } });
    expect(ten.status).toBe(200);
    expect(ten.data.results).toHaveLength(10);
    expect(['SSR', 'UR', 'LR']).toContain(ten.data.results[9].rarity); // 確定枠
    // 保存前の非公開ガチャ（N:R=50:50、個別比率つき）で10万回シミュレーション
    const cat = (await api('/api/catalog')).data;
    const std = (await api('/api/admin/banners', { token: sup.token })).data.banners.find((b: any) => b.id === 'standard');
    const n1 = cat.characters.find((c: any) => c.rarity === 'N' && c.acquisition === 'gacha').id;
    const draft = { ...std, id: 'draft_test', pool: 'draft_test', visible: false, rates: { N: 50, R: 50 }, guaranteedRates: { R: 100 }, pity: {}, weights: { [n1]: 0 } };
    const sim = await api('/api/admin/gacha/test', { token: sup.token, body: { banner: draft, count: 1, sims: 100000 } });
    expect(sim.status).toBe(200);
    expect(sim.data.stats.pulls).toBe(100000);
    expect(Math.abs(sim.data.stats.rarity.N / 1000 - 50)).toBeLessThan(1.5);
    expect(sim.data.stats.items[n1]).toBeUndefined();
    expect((await api('/api/admin/gacha/test', { token: sup.token, body: { banner: { ...draft, rates: { N: 60 } }, count: 1 } })).status).toBe(400);
    expect(await snap()).toBe(before);
    expect((await api('/api/catalog')).data.banners.some((b: any) => b.id === 'draft_test')).toBe(false);
  });
});

describe('麻雀演出のアイテム化（D-070）', () => {
  it('所属・レアリティ設定 → 公開で演出アイテム化 → ガチャに配置して排出 → 装備 → 所持者がいると変更・削除不可', async () => {
    const sup = await user('animitem_boss');
    await app.db.prepare("UPDATE accounts SET role = 'super_admin' WHERE id = ?").run(sup.account.id);
    const original = (await api('/api/admin/banners', { token: sup.token })).data.banners;
    const body = { name: 'ポン雷鳴', kind: 'mahjong', item: { category: 'pon', rarity: 'SSR', icon: '⚡', color: '#ffee00' }, dur: 1500, layers: [{ type: 'text', text: 'ポン', start: 0, end: 1500 }] };
    const a = (await api('/api/admin/animations', { token: sup.token, body })).data;
    const fxId = `fx_anim_${a.id.slice(3)}`;
    // 表示位置（D-075）: 未指定は全画面。不正値は400。手元に変更できる
    expect(a.item.display).toBe('full');
    expect((await api(`/api/admin/animations/${a.id}`, { method: 'PUT', token: sup.token, body: { ...body, item: { ...body.item, display: 'corner' } } })).status).toBe(400);
    expect((await api(`/api/admin/animations/${a.id}`, { method: 'PUT', token: sup.token, body: { ...body, item: { ...body.item, display: 'seat' } } })).data.item.display).toBe('seat');
    // 下書きはアイテムにならない
    expect((await api('/api/catalog')).data.actionFx.items.some((f: any) => f.id === fxId)).toBe(false);
    const total0 = (await api('/api/admin/dashboard', { token: sup.token })).data.actionFx.total;
    await api(`/api/admin/animations/${a.id}/status`, { token: sup.token, body: { status: 'published' } });
    // 公開した時点で演出として数えられ、管理画面の演出一覧に出る（D-071）
    expect((await api('/api/admin/dashboard', { token: sup.token })).data.actionFx.total).toBe(total0 + 1);
    expect((await api('/api/admin/actionfx', { token: sup.token })).data.items.find((f: any) => f.id === fxId)).toMatchObject({ category: 'pon', rarity: 'SSR', anim: a.id });
    let cat = (await api('/api/catalog')).data;
    expect(cat.animations.find((x: any) => x.id === a.id).item.display).toBe('seat');
    expect(cat.actionFx.items.find((f: any) => f.id === fxId)).toMatchObject({ name: 'ポン雷鳴', category: 'pon', rarity: 'SSR', icon: '⚡', anim: a.id, published: true });
    expect(cat.animations.some((x: any) => x.id === a.id)).toBe(true);
    // 恒常の演出ガチャには勝手に入らない（プール未指定）
    expect(cat.banners.find((b: any) => b.id === 'actionfx').items.some((i: any) => i.itemId === fxId)).toBe(false);
    // ガチャに配置（排出対象に指定）
    const fxb = original.find((b: any) => b.id === 'actionfx');
    const mine = { ...structuredClone(fxb), id: 'anim_fx_test', pool: 'anim_fx_test', name: '麻雀演出テストガチャ', visible: true, freeDaily: true, startAt: '2026-01-01', endAt: null,
      items: [fxId], weights: undefined, rates: { SSR: 100 }, guaranteedRates: { SSR: 100 }, pity: {} };
    expect((await api('/api/admin/banners', { token: sup.token, method: 'PUT', body: { banners: [...original, mine], reason: 'テスト' } })).status).toBe(200);
    // レシピ演出の保存には混ざらない
    const fxList = (await api('/api/admin/actionfx', { token: sup.token })).data.items;
    expect((await api('/api/admin/actionfx', { token: sup.token, method: 'PUT', body: { items: fxList, reason: 'テスト' } })).status).toBe(200);
    expect((await api('/api/admin/actionfx', { token: sup.token })).data.items.filter((f: any) => f.id === fxId)).toHaveLength(1);
    const u = await user('animitem_player');
    const pull = await api('/api/gacha/pull', { token: u.token, body: { bannerId: 'anim_fx_test', count: 1, free: true, idempotencyKey: 'ai-1' } });
    expect(pull.status).toBe(200);
    expect(pull.data.results[0]).toMatchObject({ itemId: fxId, rarity: 'SSR' });
    // 所属カテゴリにのみ装備できる
    expect((await api('/api/actionfx/equip', { token: u.token, body: { category: 'chi', itemId: fxId } })).status).toBe(400);
    expect((await api('/api/actionfx/equip', { token: u.token, body: { category: 'pon', itemId: fxId } })).data.loadout.pon).toBe(fxId);
    // 所持者がいると所属・レアリティ・種類の変更、下書き化、削除は不可。名前など見た目の更新は可
    const v = (await api('/api/admin/animations', { token: sup.token })).data.items.find((x: any) => x.id === a.id).version;
    expect((await api(`/api/admin/animations/${a.id}`, { token: sup.token, method: 'PUT', body: { ...body, item: { ...body.item, category: 'chi' }, version: v } })).status).toBe(409);
    expect((await api(`/api/admin/animations/${a.id}`, { token: sup.token, method: 'PUT', body: { ...body, item: { ...body.item, rarity: 'N' }, version: v } })).status).toBe(409);
    expect((await api(`/api/admin/animations/${a.id}`, { token: sup.token, method: 'PUT', body: { ...body, name: 'ポン雷鳴改', version: v } })).status).toBe(200);
    expect((await api(`/api/admin/animations/${a.id}/status`, { token: sup.token, body: { status: 'draft' } })).status).toBe(409);
    // 非公開: 排出は止まるが、所持者は引き続き再生できる（カタログに残る）
    expect((await api(`/api/admin/animations/${a.id}/status`, { token: sup.token, body: { status: 'hidden' } })).status).toBe(200);
    cat = (await api('/api/catalog')).data;
    expect(cat.actionFx.items.find((f: any) => f.id === fxId)).toMatchObject({ published: false, name: 'ポン雷鳴改' });
    expect(cat.animations.some((x: any) => x.id === a.id)).toBe(true);
    expect((await api('/api/gacha/pull', { token: u.token, body: { bannerId: 'anim_fx_test', count: 1, idempotencyKey: 'ai-2' } })).status).not.toBe(200);
    expect((await api(`/api/admin/animations/${a.id}`, { token: sup.token, method: 'DELETE' })).status).toBe(409);
    await api('/api/admin/banners', { token: sup.token, method: 'PUT', body: { banners: original, reason: 'テスト後の復元' } });
  });
});

describe('アニメーションの動画枠（D-073）', () => {
  it('動画をアップロードでき、部分取得（Range）に対応。動画レイヤーはガチャ演出のみ', async () => {
    const sup = await user('video_boss');
    await app.db.prepare("UPDATE accounts SET role = 'super_admin' WHERE id = ?").run(sup.account.id);
    const mp4 = Buffer.alloc(1000); mp4.writeUInt32BE(24, 0); mp4.write('ftypisom', 4, 'latin1'); for (let i = 24; i < 1000; i++) mp4[i] = i % 251;
    const up = await api('/api/admin/assets', { token: sup.token, body: { kind: 'video', name: '登場ムービー', data: mp4.toString('base64') } });
    expect(up.status).toBe(200);
    expect(up.data).toMatchObject({ mime: 'video/mp4', size: 1000 });
    const vid = up.data.id;
    // 画像の種類に動画は不可
    expect((await api('/api/admin/assets', { token: sup.token, body: { kind: 'character', name: 'x', data: mp4.toString('base64') } })).status).toBe(400);
    // Range（iPad Safari の動画再生に必須）
    const full = await fetch(`${base}/api/assets/${vid}`);
    expect(full.headers.get('accept-ranges')).toBe('bytes');
    const part = await fetch(`${base}/api/assets/${vid}`, { headers: { range: 'bytes=0-1' } });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe('bytes 0-1/1000');
    expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([0, 0]);
    const tail = await fetch(`${base}/api/assets/${vid}`, { headers: { range: 'bytes=990-' } });
    expect(tail.status).toBe(206);
    expect((await tail.arrayBuffer()).byteLength).toBe(10);
    expect((await fetch(`${base}/api/assets/${vid}`, { headers: { range: 'bytes=5000-' } })).status).toBe(416);
    // 動画レイヤー
    const layer = { type: 'video', asset: vid, start: 0, end: 2000, w: 100, loop: true, volume: 0.5 };
    const g = await api('/api/admin/animations', { token: sup.token, body: { name: '動画ガチャ演出', kind: 'gacha', dur: 2000, layers: [layer] } });
    expect(g.status).toBe(200);
    expect(g.data.layers[0]).toMatchObject({ type: 'video', asset: vid, loop: true, volume: 0.5 });
    expect((await api(`/api/admin/animations/${g.data.id}/status`, { token: sup.token, body: { status: 'published' } })).status).toBe(200);
    // 麻雀演出には使えない／動画以外の素材は不可／動画未選択は不可
    expect((await api('/api/admin/animations', { token: sup.token, body: { name: 'NG', kind: 'mahjong', item: { category: 'pon', rarity: 'N' }, dur: 2000, layers: [layer] } })).status).toBe(400);
    const img = (await api('/api/admin/assets', { token: sup.token, body: { kind: 'logo', name: 'img', data: PNG } })).data.id;
    expect((await api('/api/admin/animations', { token: sup.token, body: { name: 'NG', kind: 'gacha', dur: 2000, layers: [{ ...layer, asset: img }] } })).status).toBe(400);
    expect((await api('/api/admin/animations', { token: sup.token, body: { name: 'NG', kind: 'gacha', dur: 2000, layers: [{ ...layer, asset: null }] } })).status).toBe(400);
  });
});

describe('ガチャ専用交換ポイント（D-085）', () => {
  it('重複は専用ポイント（標準キャラは1.3倍）→ このガチャの管理者作成キャラと交換。台帳は整合', async () => {
    const sup = await user('bp_boss');
    await app.db.prepare("UPDATE accounts SET role = 'super_admin' WHERE id = ?").run(sup.account.id);
    const original = (await api('/api/admin/banners', { token: sup.token })).data.banners;
    const img = (await api('/api/admin/assets', { token: sup.token, body: { kind: 'character', name: 'bp', data: PNG } })).data.id;
    const c = await api('/api/admin/characters', { token: sup.token, body: { name: '専用テスト', rarity: 'N', world: 'ファンタジー', attribute: '水' } });
    const X = c.data.id as string;
    await api(`/api/admin/characters/${X}`, { method: 'PUT', token: sup.token, body: { ...c.data, images: { art: img, thumb: img } } });
    expect((await api(`/api/admin/characters/${X}/status`, { token: sup.token, body: { status: 'published' } })).status).toBe(200);
    const cat0 = (await api('/api/catalog')).data;
    const Y = cat0.characters.find((x: any) => x.rarity === 'N' && x.acquisition === 'gacha' && !x.custom).id as string;
    const std = original.find((b: any) => b.id === 'standard');
    const mk = (items: string[], exchange: any = { name: 'テスト交換P', outsiderMult: 1.3 }) => ({ ...structuredClone(std), id: 'bp_test', pool: 'bp_test', name: 'テスト専用ガチャ', visible: true, freeDaily: false, items, rates: { N: 100 }, guaranteedRates: { N: 100 }, pity: {}, exchange });
    const put = (b: any) => api('/api/admin/banners', { token: sup.token, method: 'PUT', body: { banners: [...original, b], reason: 'テスト' } });
    for (const bad of [{ name: '', outsiderMult: 1.3 }, { name: 'x', outsiderMult: 0.5 }, { name: 'x'.repeat(21), outsiderMult: 1 }]) expect((await put(mk([Y], bad))).status).toBe(400);
    expect((await put({ ...mk([Y]), kind: 'costume', pool: 'bp_c' })).status).toBe(400);
    expect((await put(mk([Y]))).status).toBe(200);
    const u = await user('bp_user');
    await app.db.prepare("INSERT INTO currency_ledger (account_id, currency, amount, balance_after, transaction_type, reference_id, idempotency_key, created_at) VALUES (?, 'CC', 100000, (SELECT COALESCE(MAX(balance_after),0) FROM currency_ledger WHERE account_id = ? AND currency='CC') + 100000, 'test', null, null, 0)").run(u.account.id, u.account.id);
    const owned = (await api('/api/inventory', { token: u.token })).data.items.some((i: any) => i.item_id === Y);
    const p1 = await api('/api/gacha/pull', { token: u.token, body: { bannerId: 'bp_test', count: 10, idempotencyKey: 'bp1' } });
    expect(p1.status).toBe(200);
    const dups = p1.data.results.filter((r: any) => !r.isNew);
    expect(dups.length).toBe(owned ? 10 : 9);
    expect(dups.every((r: any) => r.points === 130)).toBe(true); // 標準キャラは N100 × 1.3
    expect(p1.data.bp).toEqual({ bp_test: 130 * dups.length });
    expect(p1.data.ep).toBe(0); // 通常の交換Pは増えない
    // 交換所: このガチャの管理者作成キャラだけ（標準キャラ Y は対象外）
    expect((await api('/api/gacha/exchange', { token: u.token, body: { bannerId: 'bp_test', characterId: X } })).status).toBe(404);
    expect((await put(mk([X, Y]))).status).toBe(200);
    const ex = (await api('/api/catalog')).data.bannerExchanges.find((x: any) => x.bannerId === 'bp_test');
    expect(ex).toMatchObject({ name: 'テスト交換P', outsiderMult: 1.3, items: [X] });
    expect((await api('/api/gacha/exchange', { token: u.token, body: { bannerId: 'bp_test', characterId: Y } })).status).toBe(404);
    const r = await api('/api/gacha/exchange', { token: u.token, body: { bannerId: 'bp_test', characterId: X } });
    expect(r.status).toBe(200);
    expect(r.data.bp.bp_test).toBe(130 * dups.length - 300);
    expect((await api('/api/gacha/exchange', { token: u.token, body: { bannerId: 'bp_test', characterId: X } })).status).toBe(409);
    expect((await api('/api/me', { token: u.token })).data.bp).toEqual({ bp_test: 130 * dups.length - 300 });
    // 管理者作成キャラの重複は倍率なし（100）
    expect((await put(mk([X]))).status).toBe(200);
    const p2 = await api('/api/gacha/pull', { token: u.token, body: { bannerId: 'bp_test', count: 1, idempotencyKey: 'bp2' } });
    expect(p2.data.results[0]).toMatchObject({ itemId: X, isNew: false, points: 100 });
    // 残高不足
    const poor = await user('bp_poor');
    expect((await api('/api/gacha/exchange', { token: poor.token, body: { bannerId: 'bp_test', characterId: X } })).status).toBe(400);
    const { verifyLedger } = await import('../src/economy.js');
    expect(await verifyLedger(app.db, u.account.id)).toBe(true);
    await api('/api/admin/banners', { token: sup.token, method: 'PUT', body: { banners: original, reason: 'テスト後の復元' } });
  });
});
