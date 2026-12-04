import { useEffect, useState } from 'preact/hooks';
import { api, call, catalog, me, refreshMe, showToast } from '../api';
import { go } from '../nav';
import { Chara, Modal, Seg } from '../components/ui';

const TYPE_NAMES: Record<string, string> = { tileSkin: '麻雀牌', table: '卓', background: '背景', stampSet: 'スタンプ', frame: 'フレーム', title: '称号' };
const PROFILE_KEY: Record<string, string> = { tileSkin: 'tile_skin_id', table: 'table_id', background: 'background_id', frame: 'frame_id', title: 'title_id' };

export function useInventory() {
  const [inv, setInv] = useState<any>(null);
  const load = () => call(api('/api/inventory')).then((r) => r && setInv(r));
  useEffect(() => { void load(); }, []);
  const owns = (type: string, id: string) => !!inv?.items.some((i: any) => i.item_type === type && i.item_id === id);
  return { inv, owns, reload: load };
}

export function Collection() {
  const cat = catalog.value;
  const { inv, owns, reload } = useInventory();
  const [tab, setTab] = useState<'chara' | 'cos'>('chara');
  const [world, setWorld] = useState('all');
  const [detail, setDetail] = useState<any>(null);
  const prof = me.value.profile;
  if (!inv) return <div class="page">読み込み中…</div>;
  const worlds = [...new Set(cat.characters.map((c: any) => c.world))] as string[];
  const chars = cat.characters.filter((c: any) => world === 'all' || c.world === world);
  const ownedCount = cat.characters.filter((c: any) => owns('character', c.id)).length;
  const update = async (body: any) => { if (await call(api('/api/me/profile', body, 'PATCH'))) { await refreshMe(); showToast('設定しました'); } };
  const toggleList = (key: 'favorite_ids' | 'support_ids', id: string, max: number) => {
    const cur: string[] = prof[key];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    if (next.length > max) return showToast(`最大${max}人までです`);
    void update({ [key]: next });
  };
  return (
    <div class="page">
      <div class="row" style={{ marginBottom: 10 }}>
        <Seg value={tab} options={[['chara', 'キャラクター'], ['cos', '装飾']]} onChange={setTab} />
        <span class="muted">収集 {ownedCount}/{cat.characters.length}</span>
        <span class="spacer" /><button class="btn small" onClick={() => go('/shop')}>入手する</button>
      </div>
      {tab === 'chara' ? (
        <>
          <div class="row" style={{ marginBottom: 10 }}>
            <select value={world} onChange={(e) => setWorld((e.target as HTMLSelectElement).value)}><option value="all">すべての世界観</option>{worlds.map((w) => <option>{w}</option>)}</select>
            <span class="muted">レアリティは収集価値のみで、対局性能には影響しません。</span>
          </div>
          <div class="grid">
            {chars.map((c: any) => (
              <div>
                <Chara id={c.id} h={170} locked={!owns('character', c.id)} onClick={() => setDetail(c)} />
                <div class="row muted" style={{ fontSize: 12 }}>{prof.main_character_id === c.id && '★メイン'}{prof.favorite_ids.includes(c.id) && ' ♥お気に入り'}{prof.support_ids.includes(c.id) && ' ✚サポート'}</div>
              </div>
            ))}
          </div>
        </>
      ) : (
        Object.keys(TYPE_NAMES).map((type) => (
          <div class="panel">
            <h2>{TYPE_NAMES[type]}</h2>
            <div class="grid">
              {cat.cosmetics.filter((c: any) => c.type === type).map((c: any) => {
                const o = owns(type, c.id);
                const equipped = PROFILE_KEY[type] && prof[PROFILE_KEY[type]] === c.id;
                return (
                  <div class="panel" style={{ background: c.color ? `linear-gradient(135deg, ${c.color}, #1a1f5c)` : '#1a1f5c', opacity: o ? 1 : 0.5 }}>
                    <b>{c.name}</b>
                    {type === 'stampSet' && <div style={{ fontSize: 22 }}>{cat.stamps.filter((s: any) => s.setId === c.id).map((s: any) => s.emoji).join(' ')}</div>}
                    <div class="row" style={{ marginTop: 6 }}>
                      {!o ? <span class="muted">未所持（{c.price} CC）</span> : equipped ? <span class="chip ok">使用中</span> : PROFILE_KEY[type] ? <button class="btn small" onClick={() => update({ [PROFILE_KEY[type]]: c.id })}>使用する</button> : <span class="chip ok">所持</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}
      {detail && (
        <Modal title={detail.name} onClose={() => setDetail(null)}>
          <div class="row" style={{ alignItems: 'flex-start' }}>
            <Chara id={detail.id} costumeId={prof.main_character_id === detail.id ? prof.main_costume_id : undefined} w={160} h={220} locked={!owns('character', detail.id)} />
            <div style={{ flex: 1, minWidth: 200 }}>
              <p><span class={`rar ${detail.rarity}`}>{detail.rarity}</span> ・ {detail.world} ・ 属性: {detail.attribute}</p>
              <p>{detail.profile}</p>
              <p class="muted">誕生日 {detail.birthday} ／ 入手方法: {detail.acquisition === 'initial' ? '初期配布' : 'ガチャ・ショップ・交換所'}</p>
              {owns('character', detail.id) ? (
                <div class="row">
                  <button class="btn small" disabled={prof.main_character_id === detail.id} onClick={() => update({ main_character_id: detail.id })}>メインに設定</button>
                  <button class="btn small" onClick={() => toggleList('favorite_ids', detail.id, 3)}>{prof.favorite_ids.includes(detail.id) ? 'お気に入り解除' : 'お気に入り(最大3)'}</button>
                  <button class="btn small" onClick={() => toggleList('support_ids', detail.id, 2)}>{prof.support_ids.includes(detail.id) ? 'サポート解除' : 'サポート(最大2)'}</button>
                </div>
              ) : <p class="muted">未所持</p>}
            </div>
          </div>
          <h3>衣装</h3>
          <div class="grid">
            {cat.costumes.filter((c: any) => c.characterId === detail.id).map((c: any) => {
              const o = c.acquisition === 'default' ? owns('character', detail.id) : owns('costume', c.id);
              const isMain = prof.main_character_id === detail.id;
              return (
                <div class="panel" style={{ opacity: o ? 1 : 0.5 }}>
                  <b>{c.name}</b> <span class={`rar ${c.rarity}`}>{c.rarity}</span><div class="muted">{c.category}</div>
                  {o && isMain && (prof.main_costume_id === c.id ? <span class="chip ok">着用中</span> : <button class="btn small" onClick={() => update({ main_costume_id: c.id })}>着替える</button>)}
                  {!o && <span class="muted">{c.acquisition === 'login' ? 'ログイン報酬' : c.acquisition === 'shop' ? 'ショップ' : '衣装募集・ショップ'}</span>}
                </div>
              );
            })}
          </div>
          <p class="muted">衣装は見た目・演出のみを変更し、対局能力には影響しません。イラスト・ボイスは準備中のためプレースホルダー表示です。</p>
        </Modal>
      )}
      {void reload}
    </div>
  );
}
