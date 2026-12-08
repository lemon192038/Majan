import { useEffect, useState } from 'preact/hooks';

/**
 * 小数を入力できる数値欄（D-084）。
 * type="number" を親の数値で毎回書き戻すと、入力途中の「1.」が「1」に戻され「.」が打てない（iPad Safari で顕著）。
 * 入力中の文字列は手元に保持し、数値として読める時だけ親へ渡す。全角数字・全角ピリオドも受け付ける。
 */
const norm = (s: string) => s.replace(/[０-９．－]/g, (c) => (c === '．' ? '.' : c === '－' ? '-' : String.fromCharCode(c.charCodeAt(0) - 0xfee0))).replace(/[,，\s]/g, '');
const show = (v: unknown) => (v === undefined || v === null || v === '' || (typeof v === 'number' && !Number.isFinite(v)) ? '' : String(v));

export function NumInput(p: { value: number | string | undefined | null; onValue: (n: number) => void; class?: string; style?: any; placeholder?: string; disabled?: boolean; title?: string }) {
  const [txt, setTxt] = useState(show(p.value));
  // 外から値が変わった時だけ表示を更新（入力途中の「1.」「0.0」は同じ数値なので保持）
  useEffect(() => { if (Number(norm(txt)) !== Number(p.value ?? '')) setTxt(show(p.value)); }, [p.value]);
  return <input type="text" inputMode="decimal" autoComplete="off" class={p.class} style={p.style} placeholder={p.placeholder} disabled={p.disabled} title={p.title} value={txt}
    onInput={(e) => {
      const raw = norm((e.target as HTMLInputElement).value);
      if (!/^-?\d*\.?\d*$/.test(raw)) { (e.target as HTMLInputElement).value = txt; return; }
      setTxt(raw);
      const n = Number(raw);
      if (raw !== '-' && raw !== '.' && raw !== '-.' && Number.isFinite(n)) p.onValue(n);
    }} />;
}
