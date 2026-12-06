import { ApiErr, api } from '../api';
import { PullItem, PullRequest, PullResponse, RevealItem } from './types';

/**
 * 抽選結果の取得と保護。
 * - 送信前に「未確認の募集」を端末に保存し、通信が切れても同じキーで再送すれば
 *   サーバーが確定済みの同じ結果を返す（再抽選・二重課金なし）。
 * - 結果画面まで到達したら記録を消す。
 */
const KEY = 'mc_gacha_pending';
const MAX_AGE = 24 * 3600 * 1000;

export class NetworkLost extends Error {}

export const GachaResultManager = {
  pending(): (PullRequest & { at: number }) | null {
    try {
      const p = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      if (p && Date.now() - p.at < MAX_AGE && typeof p.key === 'string') return p;
    } catch { /* 破損は無視 */ }
    return null;
  },
  save(req: PullRequest) { try { localStorage.setItem(KEY, JSON.stringify({ ...req, at: Date.now() })); } catch { /* 保存不可でもサーバー側で保護 */ } },
  clear() { try { localStorage.removeItem(KEY); } catch { /* 無視 */ } },

  /** 募集の実行。通信エラーは同じキーで自動再試行し、それでも失敗したら NetworkLost */
  async execute(req: PullRequest, retries = 3): Promise<PullResponse> {
    if (req.test) return api<PullResponse>('/api/admin/gacha/test', { banner: req.test, count: req.count });
    this.save(req);
    let lastErr: unknown = null;
    for (let i = 0; i <= retries; i++) {
      try {
        const r = await api<PullResponse>('/api/gacha/pull', { bannerId: req.bannerId, count: req.count, free: req.free, idempotencyKey: req.key });
        return r;
      } catch (e) {
        lastErr = e;
        // 通信断・サーバー一時障害（5xx はトランザクションが巻き戻るので同じキーで安全に再送できる）
        if (!(e instanceof ApiErr) || (e.status !== 0 && e.status < 500)) { this.clear(); throw e; }
        if (i < retries) await new Promise((r) => setTimeout(r, 600 * (i + 1)));
      }
    }
    throw new NetworkLost((lastErr as Error)?.message ?? 'network');
  },

  /** サーバー結果 → 表示用データ（名前・世界観などをカタログから付与） */
  toReveal(results: PullItem[], cat: any): RevealItem[] {
    return results.map((r) => {
      const fx = cat.actionFx?.items?.find((f: any) => f.id === r.itemId);
      if (fx) {
        const word = ({ pon: 'ポン', chi: 'チー', kan: 'カン', tsumo: 'ツモ', ron: 'ロン', riichi: 'リーチ' } as Record<string, string>)[fx.category] ?? '';
        return { ...r, kind: 'actionfx', fxId: fx.id, charId: '', name: fx.name, sub: fx.category === 'stick' ? '供託棒スキン' : `${word}演出`, world: 'アクション演出', attribute: fx.icon };
      }
      const ch = cat.characters.find((c: any) => c.id === r.itemId);
      if (ch) return { ...r, kind: 'character', charId: ch.id, name: ch.name, world: ch.world, attribute: ch.attribute };
      const cos = cat.costumes.find((c: any) => c.id === r.itemId);
      const owner = cat.characters.find((c: any) => c.id === cos?.characterId) ?? cat.characters[0];
      return { ...r, kind: 'costume', charId: owner.id, name: owner.name, sub: cos?.name ?? r.itemId, world: owner.world, attribute: owner.attribute };
    });
  },
};
