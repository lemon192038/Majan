"""立ち絵シート v2（docs/assets/chars_v2_1..5.jpg、白背景のカード型シート）から
各キャラの立ち絵（背景透過）と顔アイコンを切り出す。
使い方: python3 scripts/crop_characters.py [--sheet out.png]
  → apps/web/public/chars/<id>.webp, <id>_face.webp
処理: カード枠の内側を切り出し → 名前プレートより上だけ使用 → 外周から連結した白を背景として透過
      → レアリティバッジ・枠飾りなど小さな/隅の部品を除去 → 縁を軽くぼかす。"""
from PIL import Image, ImageDraw, ImageFilter
import numpy as np
import os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'apps/web/public/chars')
A = lambda n: os.path.join(ROOT, f'docs/assets/chars_v2_{n}.jpg')

def grid(x0, x1, y0, y1, nc, nr):
    w = (x1 - x0) / nc; h = (y1 - y0) / nr
    return [[(round(x0 + c * w), round(y0 + r * h), round(x0 + (c + 1) * w), round(y0 + (r + 1) * h)) for c in range(nc)] for r in range(nr)]

# シートごと: (ファイル, グリッド, [[行ごとのID]])
SHEETS = [
    (A(1), grid(8, 1992, 36, 1355, 5, 2), [['rino', 'misaki', 'yui', 'ren', 'noa'], ['yuma', 'amane', 'mio', 'philia', 'lisette']]),
    (A(2), grid(7, 1494, 26, 1015, 5, 2), [['albert', 'mireille', 'celestia', 'nox', 'elsia'], ['asteria']]),
    (A(3), grid(8, 1885, 5, 777, 4, 1), [['kohaku', 'chiyo', 'momiji', 'hayate']]),
    (A(4), grid(6, 1122, 15, 767, 5, 2), [['tamamo', 'shion', 'amaterasu', 'airi', 'rei'], ['no07', 'seraphim', 'chronoa', 'meru', 'veronica']]),
    (A(5), grid(3, 1122, 19, 767, 5, 2), [['alicia', 'luciela', 'evangeline', 'pipi', 'edgar'], ['victoria', 'michael', 'nova', 'iris', 'lucien']]),
]
TARGET_H = 960

def plate_top(cell):
    """名前プレートの上端（下部 25% の範囲で、中央付近に長い横線がある最上の行）"""
    a = np.asarray(cell.convert('L')).astype(int)
    h, w = a.shape
    mid = a[:, int(w * 0.3):int(w * 0.7)]
    for y in range(int(h * 0.75), h):
        if (mid[y] < 215).mean() > 0.85: return y
    return int(h * 0.9)

def components(mask, limit=400):
    """2値マスクの連結成分（PIL floodfill で列挙）"""
    im = Image.fromarray((mask * 255).astype(np.uint8))
    comps = []
    work = np.asarray(im).copy()
    for _ in range(limit):
        ys, xs = np.nonzero(work == 255)
        if not len(ys): break
        im = Image.fromarray(work).copy(); ImageDraw.floodfill(im, (int(xs[0]), int(ys[0])), 100, thresh=0)
        work = np.asarray(im).copy(); comp = work == 100; work[comp] = 0
        comps.append(comp)
    return comps

def cut(sheet, box, badge=False):
    x0, y0, x1, y1 = box
    cell = sheet.crop(box)
    w, h = cell.size
    ins = max(10, int(w * 0.05))
    py = plate_top(cell)
    region = cell.crop((ins, ins, w - ins, py - 3)).convert('RGB')
    a = np.asarray(region).astype(int)
    white = (a.min(axis=2) > 243) & ((a.max(axis=2) - a.min(axis=2)) < 12)
    # 白い衣装への漏れ込み防止: 白領域を細らせて（=輪郭線の隙間を塞いで）から外周連結を取り、後で戻す
    white_t = np.asarray(Image.fromarray((white * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(5))) > 0
    # 外周から連結する白 = 背景
    bim = Image.fromarray((white_t * 255).astype(np.uint8)).copy()
    rh, rw = white.shape
    border = [(x, 0) for x in range(rw)] + [(x, rh - 1) for x in range(rw)] + [(0, y) for y in range(rh)] + [(rw - 1, y) for y in range(rh)]
    for pt in border:
        if bim.getpixel(pt) == 255: ImageDraw.floodfill(bim, pt, 128, thresh=0)
    bg = np.asarray(Image.fromarray(((np.asarray(bim) == 128) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))) > 0
    fg = ~(bg & white)
    if badge:  # レアリティバッジ（左上）
        fg[:int(rh * 0.15), :int(rw * badge)] = False
    # 小さな破片を除去して成分分け
    fg_s = np.asarray(Image.fromarray((fg * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))) > 0
    comps = sorted(components(fg_s), key=lambda c: -c.sum())
    if not comps: raise SystemExit(f'empty {box}')
    big = comps[0].sum(); keep = np.zeros_like(fg)
    for c in comps:
        if c.sum() < big * 0.004: continue
        ys, xs = np.nonzero(c)
        bx0, bx1, by0, by1 = xs.min(), xs.max(), ys.min(), ys.max()
        corner = (bx1 < rw * 0.28 or bx0 > rw * 0.72) and (by1 < rh * 0.18 or by0 > rh * 0.85)
        thin = (bx1 - bx0) < rw * 0.03 or (by1 - by0) < rh * 0.015
        if c is not comps[0] and (corner or thin or c.sum() < big * 0.02 and (bx0 <= 1 or by0 <= 1 or bx1 >= rw - 2)): continue
        keep |= c
    # 成分化で落ちた細部（髪の毛先など）を元マスクから復元: 残した成分の近傍のみ
    near = np.asarray(Image.fromarray((keep * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(7))) > 0
    alpha = fg & near
    ys, xs = np.nonzero(alpha)
    pad = 6
    bx0, bx1, by0, by1 = max(0, xs.min() - pad), min(rw, xs.max() + pad + 1), max(0, ys.min() - pad), min(rh, ys.max() + pad + 1)
    am = Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
    rgba = region.convert('RGBA'); rgba.putalpha(am)
    fig = rgba.crop((bx0, by0, bx1, by1))
    k = min(2.5, TARGET_H / fig.height)
    if k > 1.02:
        fig = fig.resize((round(fig.width * k), round(fig.height * k)), Image.LANCZOS)
        rgb = fig.convert('RGB').filter(ImageFilter.UnsharpMask(2, 50, 2)); rgb.putalpha(fig.getchannel('A')); fig = rgb
    return fig

# 自動検出が外れるキャラの顔中心（立ち絵に対する x, y の割合）
FACE = {'amane': (0.52, 0.085), 'no07': (0.48, 0.09), 'victoria': (0.43, 0.165), 'iris': (0.54, 0.11), 'pipi': (0.48, 0.13), 'chronoa': (0.5, 0.10), 'airi': (0.52, 0.10)}

def face_of(fig, cid=''):
    """顔アイコン: 上部の肌色領域（顔）を中心に正方形で切り出し。見つからなければマスク上端中心"""
    rgba = np.asarray(fig).astype(int)
    al = rgba[..., 3] > 160
    h, w = al.shape
    ys = np.nonzero(al.any(axis=1))[0]; top = ys[0]
    r, g, b = rgba[..., 0], rgba[..., 1], rgba[..., 2]
    skin = al & (r > 215) & (g > 170) & (b > 150) & (r - b > 18) & (r - b < 75) & (r >= g) & (g >= b)
    size = int(h * 0.17)
    lim = top + int(h * 0.26)
    skin[:, :int(w * 0.2)] = False; skin[:, int(w * 0.8):] = False  # 顔は中央寄り（杖・歯車などを除外）
    cnt = skin[:lim].sum(axis=1)
    win = max(4, int(h * 0.05))
    sums = np.convolve(cnt, np.ones(win, int), 'valid') if len(cnt) > win else np.array([0])
    strong = np.nonzero(sums > win * max(4, w * 0.02))[0]
    if len(strong):
        sy = int(strong[0])
        band = skin[sy:sy + win]
        cx = int(np.median(np.nonzero(band)[1]))
        y0 = max(0, sy - int(size * 0.3))
    else:
        cols = np.nonzero(al[top:top + int(h * 0.1)])[1]
        cx = int(np.median(cols)) if len(cols) else w // 2
        y0 = top
    if cid in FACE: cx, y0 = int(w * FACE[cid][0]), max(0, int(h * FACE[cid][1]) - size // 2)
    box = (cx - size // 2, y0, cx + size // 2, y0 + size)
    sq = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    sq.paste(fig.crop(box), (0, 0))
    return sq.resize((240, 240), Image.LANCZOS)

def main():
    os.makedirs(OUT, exist_ok=True)
    ids = []
    for path, cells, names in SHEETS:
        badge = 0.24 if path in (A(2), A(5)) else 0
        sheet = Image.open(path).convert('RGB') if '--faces' not in sys.argv else None
        for r, row in enumerate(names):
            for c, cid in enumerate(row):
                if '--faces' in sys.argv: fig = Image.open(os.path.join(OUT, f'{cid}.webp')).convert('RGBA')
                else:
                    fig = cut(sheet, cells[r][c], 0.2 if cid == 'alicia' else badge)
                    fig.save(os.path.join(OUT, f'{cid}.webp'), quality=88, method=6)
                face_of(fig, cid).save(os.path.join(OUT, f'{cid}_face.webp'), quality=88, method=6)
                ids.append(cid)
    print(len(ids), 'characters')
    if '--sheet' in sys.argv:  # 確認用コンタクトシート（世界観色に近い背景で）
        H = 300; cols = 10; cw = 150
        out = Image.new('RGB', (cols * cw, ((len(ids) + cols - 1) // cols) * (H + 80)), (60, 52, 110))
        for n, cid in enumerate(ids):
            t = Image.open(os.path.join(OUT, f'{cid}.webp')).convert('RGBA')
            t = t.resize((max(1, int(t.width * H / t.height)), H))
            if t.width > cw: t = t.resize((cw, int(t.height * cw / t.width)))
            r, c = divmod(n, cols)
            out.paste(t, (c * cw + (cw - t.width) // 2, r * (H + 80) + H - t.height), t)
            f = Image.open(os.path.join(OUT, f'{cid}_face.webp')).convert('RGBA').resize((74, 74))
            out.paste(f, (c * cw + 38, r * (H + 80) + H + 3), f)
        out.save(sys.argv[-1])

main()
