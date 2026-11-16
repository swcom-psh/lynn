#!/usr/bin/env python
"""extract_plans.py 가 만든 raw_plans.json 을 앱용 PLANS 로 다듬어 index.html 에 넣는다.

  python tools/extract_plans.py     # 먼저 (평면 이미지 → raw_plans.json)
  python tools/build_plans.py       # index.html 의 /*PLANS-BEGIN*/ ~ /*PLANS-END*/ 를 교체

방별 창 번호는 tools/plans/*_overlay.png 의 빨간 번호를 보고 정한 값(아래 ROOMS).
f0 = 거실 창이 있는 면의 바깥 방향, f1 = 그 면과 직각인 면(침실 등)의 바깥 방향. 이미지 좌표(y 아래).
"""
import base64, io, json, os, re
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
PL = os.path.join(HERE, "plans")

SCALE = {"S": 0.02398, "K": 0.02390}   # m/px — 거실창 3.36~3.43m, 침실창 1.68~1.73m 가 공고 치수와 맞는 값

DOWN, RIGHT, LEFT = (0, 1), (1, 0), (-1, 0)
# 타입 : (f0, f1, {방: (창번호, 면)}, 거실 두 번째 창 번호 또는 -1)
ROOMS = {
    "S-A": (DOWN, None,  {"liv": (5, 0), "mst": (6, 0), "bd1": (3, 0), "bd2": (4, 0)}, -1),
    "S-B": (DOWN, None,  {"liv": (5, 0), "mst": (6, 0), "bd1": (3, 0), "bd2": (4, 0)}, -1),
    "S-C": (DOWN, None,  {"liv": (5, 0), "mst": (6, 0), "bd1": (3, 0), "bd2": (4, 0)}, -1),
    "S-D": (RIGHT, DOWN, {"liv": (3, 0), "mst": (2, 0), "bd1": (4, 1), "bd2": (5, 1)}, -1),
    "S-E": (RIGHT, DOWN, {"liv": (4, 0), "mst": (2, 0), "bd1": (7, 1), "bd2": (6, 1)}, 5),
    "S-F": (DOWN, None,  {"liv": (8, 0), "mst": (10, 0), "bd1": (6, 0), "bd2": (7, 0)}, -1),
    "K-A": (DOWN, None,  {"liv": (5, 0), "mst": (6, 0), "bd1": (3, 0), "bd2": (4, 0)}, -1),
    "K-B": (DOWN, None,  {"liv": (1, 0), "mst": (7, 0), "bd1": (2, 0), "bd2": (3, 0)}, -1),
    "K-C": (LEFT, DOWN,  {"liv": (4, 0), "mst": (2, 0), "bd1": (5, 1), "bd2": (6, 1)}, -1),
}
MARGIN = 4


def main():
    raw = json.load(open(os.path.join(PL, "raw_plans.json")))
    out = {}
    for k, v in raw.items():
        f0, f1, rooms, liv2 = ROOMS[k]
        im = Image.open(os.path.join(PL, k + "_ext.png")).convert("RGB")
        x0, y0, x1, y1 = v["bbox"]
        ox, oy = max(0, x0 - MARGIN), max(0, y0 - MARGIN)
        ex, ey = min(im.width, x1 + MARGIN), min(im.height, y1 + MARGIN)
        crop = im.crop((ox, oy, ex, ey))
        buf = io.BytesIO()
        crop.save(buf, "JPEG", quality=80, optimize=True)
        tex = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()

        def sh(r):
            return [r[0] - ox, r[1] - oy, r[2] - ox, r[3] - oy]

        out[k] = dict(
            s=SCALE[k[0]], W=ex - ox, H=ey - oy,
            walls=[sh(r) for r in v["walls"]],
            floor=[sh(r) for r in v["floor"]],
            fix=[sh(r) for r in v["fixtures"]],
            win=[[w["x0"] - ox, w["y0"] - oy, w["x1"] - ox, w["y1"] - oy, w["out"][0], w["out"][1]] for w in v["windows"]],
            f0=list(f0), f1=list(f1) if f1 else None,
            room={r: list(t) for r, t in rooms.items()}, liv2=liv2, tex=tex)
        print(k, "jpeg %d KB" % (len(buf.getvalue()) // 1024), "crop", crop.size)

    js = "/*PLANS-BEGIN*/\nvar PLANS=" + json.dumps(out, separators=(",", ":")) + ";\n/*PLANS-END*/"
    p = os.path.join(ROOT, "index.html")
    h = open(p, encoding="utf-8").read()
    if "/*PLANS-BEGIN*/" in h:
        h = re.sub(r"/\*PLANS-BEGIN\*/.*?/\*PLANS-END\*/", lambda m: js, h, flags=re.S)
    else:
        marker = "/* ===== 실내 모형 (선택한 방 치수로 재생성) ===== */"
        assert marker in h
        h = h.replace(marker, js + "\n" + marker, 1)
    open(p, "w", encoding="utf-8").write(h)
    print("index.html 갱신: PLANS %d KB" % (len(js) // 1024))


if __name__ == "__main__":
    main()
