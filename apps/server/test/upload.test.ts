import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AddressInfo } from 'node:net';
import { openPglite } from '../src/db/pglite.js';
import { createApp } from '../src/app.js';
import { LARGE_VIDEO_MAX, PART_SIZE, memoryBlobStore } from '../src/content.js';

// 大容量動画の分割アップロード（D-074）。本番は R2、テストは同じインターフェースのメモリ保存
let base = '';
let app: ReturnType<typeof createApp>;
let noR2: ReturnType<typeof createApp>;
let baseNo = '';
beforeAll(async () => {
  app = createApp({ db: await openPglite(), blobs: memoryBlobStore() });
  await new Promise<void>((r) => app.server.listen(0, r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  noR2 = createApp({ db: await openPglite() });
  await new Promise<void>((r) => noR2.server.listen(0, r));
  baseNo = `http://127.0.0.1:${(noR2.server.address() as AddressInfo).port}`;
});
afterAll(async () => { for (const a of [app, noR2]) { a.server.close(); await a.db.close(); } });

async function api(b: string, path: string, opts: { method?: string; body?: unknown; token?: string; bin?: Uint8Array } = {}) {
  const res = await fetch(b + path, { method: opts.method ?? (opts.body || opts.bin ? 'POST' : 'GET'), headers: { 'content-type': opts.bin ? 'application/octet-stream' : 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) }, body: (opts.bin as unknown as BodyInit) ?? (opts.body ? JSON.stringify(opts.body) : undefined) });
  return { status: res.status, data: await res.json().catch(() => null) };
}
async function admin(b: string, a: typeof app, name: string) {
  const r = await api(b, '/api/auth/register', { body: { name, password: 'password123' } });
  await a.db.prepare("UPDATE accounts SET role = 'super_admin' WHERE id = ?").run(r.data.account.id);
  return r.data.token as string;
}
const video = (size: number) => { const b = new Uint8Array(size); b.set([0, 0, 0, 24], 0); b.set(Buffer.from('ftypisom'), 4); for (let i = 64; i < size; i += 4096) b[i] = i % 251; return b; };

describe('大容量動画の分割アップロード（D-074）', () => {
  it('R2 未設定では使えない（従来の 8MB まで）', async () => {
    const t = await admin(baseNo, noR2, 'up_no');
    expect((await api(baseNo, '/api/admin/assets', { token: t })).data.largeUpload).toBeNull();
    expect((await api(baseNo, '/api/admin/assets/uploads', { token: t, body: { kind: 'video', name: 'v', mime: 'video/mp4', size: 1000 } })).status).toBe(400);
  });

  it('開始 → 分割送信 → 完了で素材登録、部分取得で配信。入力検証・権限・中止', async () => {
    const t = await admin(base, app, 'up_boss');
    const info = (await api(base, '/api/admin/assets', { token: t })).data.largeUpload;
    expect(info).toEqual({ max: LARGE_VIDEO_MAX, partSize: PART_SIZE });
    expect(LARGE_VIDEO_MAX).toBe(30 * 1024 ** 3);
    // 入力検証
    const start = (b: object) => api(base, '/api/admin/assets/uploads', { token: t, body: { kind: 'video', name: 'big', mime: 'video/mp4', size: 1000, ...b } });
    expect((await start({ size: LARGE_VIDEO_MAX + 1 })).status).toBe(413);
    expect((await start({ mime: 'image/png' })).status).toBe(400);
    expect((await start({ kind: 'character' })).status).toBe(400);
    expect((await start({ size: -1 })).status).toBe(400);
    // 一般ユーザーは不可
    const u = (await api(base, '/api/auth/register', { body: { name: 'up_user', password: 'password123' } })).data.token;
    expect((await api(base, '/api/admin/assets/uploads', { token: u, body: { kind: 'video', name: 'v', mime: 'video/mp4', size: 1000 } })).status).toBe(403);

    const size = PART_SIZE + 12345;
    const file = video(size);
    const s = await start({ size });
    expect(s.status).toBe(200);
    expect(s.data).toMatchObject({ partSize: PART_SIZE, parts: 2 });
    const id = s.data.id;
    // 大きさ違い・番号違いは拒否
    expect((await api(base, `/api/admin/assets/uploads/${id}/parts/1`, { method: 'PUT', token: t, bin: file.slice(0, 100) })).status).toBe(400);
    expect((await api(base, `/api/admin/assets/uploads/${id}/parts/3`, { method: 'PUT', token: t, bin: file.slice(PART_SIZE) })).status).toBe(400);
    expect((await api(base, `/api/admin/assets/uploads/${id}/parts/2`, { method: 'PUT', token: u, bin: file.slice(PART_SIZE) })).status).toBe(403);
    const p2 = await api(base, `/api/admin/assets/uploads/${id}/parts/2`, { method: 'PUT', token: t, bin: file.slice(PART_SIZE) });
    expect(p2.status).toBe(200);
    // 未送信の分割があると完了できない
    expect((await api(base, `/api/admin/assets/uploads/${id}/complete`, { token: t, body: { parts: [p2.data] } })).status).toBe(400);
    const p1 = await api(base, `/api/admin/assets/uploads/${id}/parts/1`, { method: 'PUT', token: t, bin: file.slice(0, PART_SIZE) });
    expect(p1.status).toBe(200);
    const done = await api(base, `/api/admin/assets/uploads/${id}/complete`, { token: t, body: { parts: [p2.data, p1.data] } });
    expect(done.status).toBe(200);
    expect(done.data).toMatchObject({ id, kind: 'video', mime: 'video/mp4', size, storage: 'memory' });
    // 配信（部分取得）
    const r = await fetch(`${base}/api/assets/${id}`, { headers: { range: `bytes=${PART_SIZE}-${PART_SIZE + 3}` } });
    expect(r.status).toBe(206);
    expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([...file.slice(PART_SIZE, PART_SIZE + 4)]);
    // 完了後は同じアップロードに送れない
    expect((await api(base, `/api/admin/assets/uploads/${id}/parts/1`, { method: 'PUT', token: t, bin: file.slice(0, PART_SIZE) })).status).toBe(404);

    // 動画でない中身は完了時に拒否され、素材は残らない
    const bad = await start({ size: 2000 });
    const bp = await api(base, `/api/admin/assets/uploads/${bad.data.id}/parts/1`, { method: 'PUT', token: t, bin: new Uint8Array(2000) });
    expect((await api(base, `/api/admin/assets/uploads/${bad.data.id}/complete`, { token: t, body: { parts: [bp.data] } })).status).toBe(400);
    expect((await fetch(`${base}/api/assets/${bad.data.id}`)).status).toBe(404);
    // 中止
    const ab = await start({ size: 2000 });
    expect((await api(base, `/api/admin/assets/uploads/${ab.data.id}`, { method: 'DELETE', token: t })).status).toBe(200);
    expect((await api(base, `/api/admin/assets/uploads/${ab.data.id}/parts/1`, { method: 'PUT', token: t, bin: video(2000) })).status).toBe(404);
  });
});
