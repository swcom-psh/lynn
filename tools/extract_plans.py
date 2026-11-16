#!/usr/bin/env python
"""공급안내 PDF의 '발코니 확장형' 평면도 이미지에서 벽·창·바닥·붙박이를 뽑아 JSON 으로 만든다.

  python tools/extract_plans.py          (PDF 경로는 아래 SRC 에서 수정)

평면도 이미지 특성 (직접 확인):
  - 벽은 순수 검정(gray<40), 붙박이장은 진회색, 바닥은 베이지
  - 창은 벽 띠가 끊긴 자리에 녹색기가 도는 회색선(G>R)으로 그려짐
출력 좌표는 모두 '이미지 픽셀' 이고, 미터 환산은 앱에서 scale(m/px)을 곱한다.
"""
import base64, io, json, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
import fitz

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "plans")
os.makedirs(OUT, exist_ok=True)

SRC = {
    "S": (r"H:\내 드라이브\우미린\원주2차_우미린_공급안내.pdf",
          {"S-A": (2, 214), "S-B": (2, 209), "S-C": (3, 262), "S-D": (3, 257), "S-E": (3, 272), "S-F": (3, 267)}),
    "K": (r"C:\Users\SDHS\Desktop\우미린\스카이 공급안내.pdf",
          {"K-A": (2, 160), "K-B": (2, 159), "K-C": (2, 161)}),
}


def load_images():
    out = {}
    for _, (path, mp) in SRC.items():
        doc = fitz.open(path)
        for k, (_, xref) in mp.items():
            pix = fitz.Pixmap(doc, xref)
            if pix.n > 3:
                pix = fitz.Pixmap(fitz.csRGB, pix)
            im = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
            im.save(os.path.join(OUT, k + "_ext.png"))
            out[k] = im
    return out


def cover(mask, minw=1, minh=1):
    """boolean 마스크를 축정렬 직사각형 몇 개로 덮는다 (행 런 → 세로 병합)."""
    H, W = mask.shape
    rects, open_ = [], {}
    for y in range(H + 1):
        runs = []
        if y < H:
            row = mask[y]
            d = np.diff(np.concatenate(([0], row.astype(np.int8), [0])))
            st, en = np.where(d == 1)[0], np.where(d == -1)[0]
            runs = list(zip(st.tolist(), en.tolist()))
        nxt = {}
        for r in runs:
            if r in open_:
                nxt[r] = open_.pop(r)
            else:
                nxt[r] = y
        for (x0, x1), y0 in open_.items():
            rects.append([x0, y0, x1, y])
        open_ = nxt
    return [r for r in rects if (r[2] - r[0]) >= minw and (r[3] - r[1]) >= minh]


def process(key, im):
    a = np.asarray(im).astype(int)
    R, G, B = a[..., 0], a[..., 1], a[..., 2]
    gray = (R + G + B) / 3.0
    H, W = gray.shape

    wall = gray < 45
    wall = ndi.binary_opening(wall, np.ones((3, 3)))
    lab, n = ndi.label(wall)
    if n:
        sz = ndi.sum(wall, lab, range(1, n + 1))
        for i, s in enumerate(sz, 1):
            if s < 60:
                wall[lab == i] = False

    # 창: 녹색기 회색선 → 가까운 조각끼리 합쳐서 한 창으로
    wm = ((G - R) >= 4) & ((G - B) >= 1) & (gray > 70)
    wd = ndi.binary_dilation(wm, np.ones((3, 3)), iterations=7)
    wl, wn = ndi.label(wd)
    wins = []
    for i in range(1, wn + 1):
        ys, xs = np.where((wl == i) & wm)
        if len(xs) < 25:
            continue
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        w, h = x1 - x0, y1 - y0
        if max(w, h) < 14:
            continue
        wins.append([int(x0), int(y0), int(x1), int(y1)])

    # 창이 들어간 벽 띠: 창 양옆 벽(검정)의 두께를 따라 개구부 전체 두께로 확장
    def run_through(line, c, lim=60):
        """line(1차원 bool)에서 c 를 포함하는 True 구간. c 가 False 면 None."""
        if c < 0 or c >= len(line) or not line[c]:
            return None
        lo = c
        while lo > 0 and line[lo - 1] and c - lo < lim: lo -= 1
        hi = c
        while hi < len(line) - 1 and line[hi + 1] and hi - c < lim: hi += 1
        return lo, hi + 1

    def find_black(line, c, step, maxd=70):
        """c 에서 step 방향으로 maxd 안에 검정이 처음 나오는 위치."""
        i = c
        for _ in range(maxd):
            i += step
            if 0 <= i < len(line) and line[i]:
                return i
        return None

    wbox = np.zeros_like(wall)
    wins2 = []
    for x0, y0, x1, y1 in wins:
        horiz = (x1 - x0) >= (y1 - y0)
        if horiz:
            ymid = (y0 + y1) // 2
            ext = [y0, y1]
            for sx, st in ((x0, -1), (x1, 1)):
                bx = find_black(wall[ymid], sx - (1 if st < 0 else 0), st)
                if bx is not None:
                    rr = run_through(wall[:, bx + (-st) * 2], ymid) or run_through(wall[:, bx], ymid)
                    if rr: ext = [min(ext[0], rr[0]), max(ext[1], rr[1])]
            xx0, xx1 = x0, x1
            for sx, st in ((x0, -1), (x1, 1)):
                bx = find_black(wall[ymid], sx - (1 if st < 0 else 0), st)
                if bx is not None:
                    if st < 0: xx0 = bx + 1
                    else: xx1 = bx
            ext = [max(ext[0], y0 - 9), min(ext[1], y1 + 9)]
            wins2.append(dict(x0=int(xx0), x1=int(xx1), y0=int(ext[0]), y1=int(ext[1]), o="h"))
            wbox[ext[0]:ext[1], xx0:xx1] = True
        else:
            xmid = (x0 + x1) // 2
            ext = [x0, x1]
            for sy, st in ((y0, -1), (y1, 1)):
                by = find_black(wall[:, xmid], sy - (1 if st < 0 else 0), st)
                if by is not None:
                    rr = run_through(wall[by + (-st) * 2, :], xmid) or run_through(wall[by, :], xmid)
                    if rr: ext = [min(ext[0], rr[0]), max(ext[1], rr[1])]
            yy0, yy1 = y0, y1
            for sy, st in ((y0, -1), (y1, 1)):
                by = find_black(wall[:, xmid], sy - (1 if st < 0 else 0), st)
                if by is not None:
                    if st < 0: yy0 = by + 1
                    else: yy1 = by
            ext = [max(ext[0], x0 - 9), min(ext[1], x1 + 9)]
            wins2.append(dict(x0=int(ext[0]), x1=int(ext[1]), y0=int(yy0), y1=int(yy1), o="v"))
            wbox[yy0:yy1, ext[0]:ext[1]] = True

    # 크기 상식 필터: 벽 두께 8~30px, 길이 14~170px
    def ok_size(w):
        L = (w["x1"] - w["x0"]) if w["o"] == "h" else (w["y1"] - w["y0"])
        T = (w["y1"] - w["y0"]) if w["o"] == "h" else (w["x1"] - w["x0"])
        return 14 <= L <= 170 and 6 <= T <= 30
    wins2 = [w for w in wins2 if ok_size(w)]

    def silhouette(ws):
        wb = np.zeros_like(wall)
        for w in ws:
            wb[w["y0"]:w["y1"], w["x0"]:w["x1"]] = True
        bar = ndi.binary_closing(wall | wb, np.ones((43, 43)))   # 현관문 같은 좁은 개구부는 외부 판정에서만 막는다
        lab2, _ = ndi.label(~bar)
        ext = lab2 == lab2[0, 0]
        return ndi.binary_fill_holes(~ext), ext, wb

    sil, ext, wbox = silhouette(wins2)
    # 색으로 못 잡은 창: 바깥 경계를 따라 '벽 사이 틈'을 직접 찾는다.
    # 바깥(ext)과 실내 사이에서, 가로/세로 한 줄(행/열)에서 벽(검정) 두 조각 사이가 170px 이하로 비어 있고
    # 그 틈의 위(또는 아래)가 바깥과 이어진 경우를 창으로 본다.
    def gap_windows(horiz):
        found = []
        Wm = wall if horiz else wall.T
        Em = ext if horiz else ext.T
        Hh, Ww = Wm.shape
        # 벽 띠의 중간 행을 후보로: 각 행에서 검정 런 사이 틈
        for y in range(Hh):
            row = Wm[y]
            d = np.diff(np.concatenate(([0], row.astype(np.int8), [0])))
            st = np.where(d == 1)[0]; en = np.where(d == -1)[0]
            for k in range(len(st) - 1):
                x0, x1 = en[k], st[k + 1]
                if not (14 <= x1 - x0 <= 170):
                    continue
                # 틈의 위나 아래로 7px 안에 바깥이 있어야 함 (+ 반대쪽은 벽이 아니어야 함)
                up = Em[max(0, y - 9):y, x0:x1]
                dn = Em[y + 1:y + 10, x0:x1]
                if (up.size and up.mean() > 0.8) or (dn.size and dn.mean() > 0.8):
                    found.append((y, x0, x1))
        return found

    def add_gaps(horiz):
        fs = gap_windows(horiz)
        if not fs:
            return 0
        # 같은 (x0,x1)에 연속된 행을 묶어 하나의 창으로
        fs.sort(key=lambda t: (t[1], t[2], t[0]))
        groups = []
        for y, x0, x1 in fs:
            if groups and groups[-1]["x0"] == x0 and groups[-1]["x1"] == x1 and y - groups[-1]["y1"] <= 1:
                groups[-1]["y1"] = y
            else:
                groups.append(dict(x0=int(x0), x1=int(x1), y0=int(y), y1=int(y)))
        n = 0
        for g in groups:
            T = g["y1"] - g["y0"] + 1
            if not (6 <= T <= 30):
                continue
            if horiz:
                w = dict(x0=g["x0"], x1=g["x1"], y0=g["y0"], y1=g["y1"] + 1, o="h")
            else:
                w = dict(x0=g["y0"], x1=g["y1"] + 1, y0=g["x0"], y1=g["x1"], o="v")
            # 이미 있는 창과 겹치면 건너뜀
            dup = any(not (w["x1"] <= q["x0"] or q["x1"] <= w["x0"] or w["y1"] <= q["y0"] or q["y1"] <= w["y0"]) for q in wins2)
            if not dup:
                wins2.append(w); n += 1
        return n

    for _ in range(2):
        n = add_gaps(True) + add_gaps(False)
        if not n:
            break
        sil, ext, wbox = silhouette(wins2)
    # 바깥과 맞닿은 창만 인정 (실내 칸막이 유리 등은 열린 개구부로 둔다)
    keep = []
    for w in wins2:
        reg = ext[max(0, w["y0"] - 7):w["y1"] + 7, max(0, w["x0"] - 7):w["x1"] + 7]
        if reg.any():
            keep.append(w)
    wins2 = keep
    sil, ext, wbox = silhouette(wins2)
    # 각 창이 바깥을 향하는 방향 (바깥 영역이 더 많이 닿는 쪽)
    for w in wins2:
        def frac(y0, y1, x0, x1):
            r = ext[max(0, y0):max(0, y1), max(0, x0):max(0, x1)]
            return float(r.mean()) if r.size else 0.0
        if w["o"] == "h":
            up = frac(w["y0"] - 8, w["y0"], w["x0"], w["x1"]); dn = frac(w["y1"], w["y1"] + 8, w["x0"], w["x1"])
            w["out"] = [0, -1] if up >= dn else [0, 1]
        else:
            lf = frac(w["y0"], w["y1"], w["x0"] - 8, w["x0"]); rt = frac(w["y0"], w["y1"], w["x1"], w["x1"] + 8)
            w["out"] = [-1, 0] if lf >= rt else [1, 0]

    floor = sil & ~wall & ~wbox
    floor = ndi.binary_opening(floor, np.ones((2, 2)))

    # 진회색 붙박이 (벽과 구분: gray 45~125, 무채색에 가까움, 실내)
    sat = np.max(a, axis=2) - np.min(a, axis=2)
    fix = (gray >= 45) & (gray < 125) & (sat < 22) & sil & ~wall
    fix = ndi.binary_opening(fix, np.ones((3, 3)))
    fl, fn = ndi.label(fix)
    fixrects = []
    for i in range(1, fn + 1):
        m = fl == i
        if m.sum() < 120:
            continue
        for r in cover(ndi.binary_closing(m, np.ones((3, 3)))):
            if (r[2] - r[0]) * (r[3] - r[1]) >= 30:
                fixrects.append(r)

    ys, xs = np.where(sil)
    bb = [int(xs.min()), int(ys.min()), int(xs.max() + 1), int(ys.max() + 1)]
    return dict(key=key, W=W, H=H, bbox=bb,
                walls=cover(wall), floor=cover(floor), windows=wins2, fixtures=fixrects,
                silhouette_px=int(sil.sum()), wall_px=int(wall.sum())), (wall, wbox, sil, fix)


def overlay(key, im, masks, data):
    wall, wbox, sil, fix = masks
    o = np.asarray(im).copy()
    o[sil & ~wall] = (o[sil & ~wall] * 0.6 + np.array([255, 255, 200]) * 0.4).astype(np.uint8)
    o[wall] = (0, 0, 0)
    o[fix] = (120, 120, 255)
    o[wbox & ~wall] = (255, 60, 60)
    img = Image.fromarray(o)
    from PIL import ImageDraw
    d = ImageDraw.Draw(img)
    for i, w in enumerate(data["windows"]):
        d.text((w["x0"], w["y0"] - 12), str(i), fill=(255, 0, 255))
    img.save(os.path.join(OUT, key + "_overlay.png"))


if __name__ == "__main__":
    ims = load_images()
    only = sys.argv[1:] or list(ims)
    allp = {}
    for k in only:
        data, masks = process(k, ims[k])
        overlay(k, ims[k], masks, data)
        allp[k] = data
        print(k, "walls", len(data["walls"]), "floor", len(data["floor"]), "windows", len(data["windows"]),
              "fix", len(data["fixtures"]), "bbox", data["bbox"], "sil px", data["silhouette_px"])
    json.dump(allp, open(os.path.join(OUT, "raw_plans.json"), "w"))
