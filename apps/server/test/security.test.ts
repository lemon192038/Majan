import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { AddressInfo } from 'node:net';
import { openPglite } from '../src/db/pglite.js';
import { createApp } from '../src/app.js';

/** Phase 8（D-068）: 管理APIの権限・総当たり対策・素材配信ヘッダーの横断検査 */
let base = '';
let app: ReturnType<typeof createApp>;
beforeAll(async () => {
  app = createApp({ db: await openPglite() });
  await new Promise<void>((r) => app.server.listen(0, r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
afterAll(async () => { app.server.close(); for (const r of app.mm.rooms.values()) r.dispose(); await app.db.close(); });
const api = async (path: string, o: { method?: string; body?: unknown; token?: string } = {}) => {
  const res = await fetch(base + path, { method: o.method ?? (o.body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(o.token ? { authorization: `Bearer ${o.token}` } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined });
  return { status: res.status, headers: res.headers, data: await res.json().catch(() => null) };
};
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('管理APIの権限（全ルート）', () => {
  it('未ログインは401、一般ユーザーは403（管理APIのルートをソースから列挙）', async () => {
    const src = readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8');
    const routes = [...src.matchAll(/route\('(GET|POST|PUT|DELETE)', '(\/api\/admin\/[^']+)'/g)].map((m) => [m[1], m[2].replace(/:\w+/g, '1')] as const);
    expect(routes.length).toBeGreaterThan(50);
    const u = (await api('/api/auth/register', { body: { name: 'sec_user', password: 'password123' } })).data;
    // 一般ユーザーが role を自称しても権限にならない
    expect((await api('/api/me', { token: u.token })).data.account.role ?? 'user').toBe('user');
    const bad: string[] = [];
    for (const [m, path] of routes) {
      const body = m === 'GET' ? undefined : { role: 'super_admin', banners: [], items: [] };
      const anon = await api(path, { method: m, body });
      const user = await api(path, { method: m, body, token: u.token });
      if (anon.status !== 401 || user.status !== 403) bad.push(`${m} ${path}: ${anon.status}/${user.status}`);
    }
    expect(bad).toEqual([]);
  });
});

describe('総当たり・入力', () => {
  it('同じアカウント名へのログイン試行は10回を超えると429', async () => {
    await api('/api/auth/register', { body: { name: 'sec_brute', password: 'password123' } });
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await api('/api/auth/login', { body: { name: 'sec_brute', password: 'wrong-pass' } })).status);
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes[10]).toBe(429);
    // 正しいパスワードでも上限中は拒否（試行回数の推測を防ぐ）
    expect((await api('/api/auth/login', { body: { name: 'sec_brute', password: 'password123' } })).status).toBe(429);
  });

  it('素材配信は nosniff・CSP sandbox。レアリティのアイコンに任意文字列は保存されない', async () => {
    const r = (await api('/api/auth/register', { body: { name: 'sec_admin', password: 'password123' } })).data;
    await app.db.prepare("UPDATE accounts SET role = 'super_admin' WHERE id = ?").run(r.account.id);
    const a = (await api('/api/admin/assets', { token: r.token, body: { kind: 'icon', name: 'i', data: PNG } })).data;
    const res = await fetch(`${base}/api/assets/${a.id}`);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy') ?? '').toContain('sandbox');
    expect((await api('/api/assets/../admin/assets')).status).not.toBe(200);
    const rs = (await api('/api/admin/rarities', { token: r.token })).data.items;
    const put = await api('/api/admin/rarities', { token: r.token, method: 'PUT', body: { items: rs.map((x: any, i: number) => (i === 0 ? { ...x, icon: '../../evil', introAnim: 'javascript:alert(1)' } : x)), reason: 't' } });
    expect(put.status).toBe(200);
    const saved = (await api('/api/admin/rarities', { token: r.token })).data.items[0];
    expect(saved.icon).toBeNull();
    expect(saved.introAnim).toBeNull();
  });
});
