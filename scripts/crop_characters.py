"""立ち絵シート（docs/assets/character_sheet.jpg）から各キャラの立ち絵・顔アイコンを切り出す。
使い方: python3 scripts/crop_characters.py  → apps/web/public/chars/<id>.webp, <id>_face.webp
シートに無いキャラは apps/web/src/components/ui.tsx 側でシルエット表示（補完）。"""
from PIL import Image, ImageFilter
import os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'docs/assets/character_sheet.jpg')
OUT = os.path.join(ROOT, 'apps/web/public/chars')
# パネルごと: (y上端, y下端, 顔の高さ, 切り出し幅, [(id, x中心), ...])
PANELS = [
    (124, 366, 70, 74, [('rino', 50), ('misaki', 116), ('yui', 182), ('ren', 248), ('noa', 315), ('yuma', 381), ('amane', 448), ('mio', 514)]),
    (124, 366, 70, 74, [('philia', 610), ('lisette', 673), ('albert', 740), ('mireille', 806), ('celestia', 875), ('nox', 944), ('elsia', 1012), ('asteria', 1080)]),
    (442, 702, 80, 78, [('kohaku', 52), ('chiyo', 130), ('momiji', 202), ('hayate', 277), ('tamamo', 352), ('shion', 420), ('amaterasu', 487)]),
    (450, 702, 54, 56, [('airi', 565), ('no07', 615), ('rei', 665), ('seraphim', 712), ('meru', 770), ('victoria', 820), ('pipi', 865),
                        ('edgar', 905), ('luciela', 945), ('veronica', 985), ('evangeline', 1025), ('lucien', 1077)]),
]
SCALE = 3
# 追加シート（docs/assets/character_sheet2.jpg、高解像度の5人）: (id, x中心, 顔の上端y)
SRC2 = os.path.join(ROOT, 'docs/assets/character_sheet2.jpg')
SHEET2 = [('chronoa', 122, 28), ('alicia', 338, 52), ('michael', 562, 22), ('nova', 790, 52), ('iris', 1012, 50)]

def fade(im, edge=0.2):  # 既存アルファと乗算
    """左右端をフェードさせ、隣のキャラの写り込みを目立たなくする"""
    w, h = im.size
    mask = Image.new('L', (w, h), 255)
    px = mask.load()
    e = max(1, int(w * edge))
    for x in range(w):
        a = 255 if e <= x < w - e else int(255 * (min(x, w - 1 - x) / e))
        for y in range(h):
            px[x, y] = a
    im = im.convert('RGBA')
    from PIL import ImageChops
    im.putalpha(ImageChops.multiply(im.getchannel('A'), mask)); return im

def main():
    sheet = Image.open(SRC).convert('RGB')
    os.makedirs(OUT, exist_ok=True)
    ids = []
    for top, bottom, face_h, cw, chars in PANELS:
        for cid, cx in chars:
            box = (cx - cw // 2, top, cx + cw // 2, bottom)
            full = sheet.crop(box).resize(((box[2] - box[0]) * SCALE, (bottom - top) * SCALE), Image.LANCZOS).filter(ImageFilter.UnsharpMask(2, 60, 2))
            fade(full).save(os.path.join(OUT, f'{cid}.webp'), quality=88)
            fw = face_h
            face = sheet.crop((cx - fw // 2, top, cx + fw // 2, top + fw)).resize((fw * SCALE, fw * SCALE), Image.LANCZOS).filter(ImageFilter.UnsharpMask(2, 60, 2))
            face.save(os.path.join(OUT, f'{cid}_face.webp'), quality=88)
            ids.append(cid)
    sheet2 = Image.open(SRC2).convert('RGB')
    for cid, cx, ft in SHEET2:
        full = sheet2.crop((cx - 112, 12, cx + 112, 650)).resize((224 * 3 // 2, 638 * 3 // 2), Image.LANCZOS)
        fade(full, 0.14).save(os.path.join(OUT, f'{cid}.webp'), quality=88)
        sheet2.crop((cx - 52, ft, cx + 52, ft + 104)).resize((210, 210), Image.LANCZOS).save(os.path.join(OUT, f'{cid}_face.webp'), quality=88)
        ids.append(cid)
    print(len(ids), 'characters:', ' '.join(ids))
    if '--sheet' in sys.argv:  # 確認用コンタクトシート
        tiles = [Image.open(os.path.join(OUT, f'{i}.webp')).convert('RGBA') for i in ids]
        faces = [Image.open(os.path.join(OUT, f'{i}_face.webp')).convert('RGB') for i in ids]
        H = 260; row = Image.new('RGB', (12 * 90, 4 * (H + 90)), (40, 40, 60))
        ids_ = ids
        for n, (t, f) in enumerate(zip(tiles, faces)):
            r, c = divmod(n, 12)
            t = t.resize((int(t.width * H / t.height), H)); row.paste(t, (c * 90, r * (H + 90)), t)
            row.paste(f.resize((84, 84)), (c * 90, r * (H + 90) + H + 2))
        row.save(sys.argv[-1])

main()
