#!/usr/bin/env python3
"""资料卡五层装饰的像素证据校验（配合 scripts/check9.mjs 产出的 check9-*.png）。

证据分三层，任何一层不成立就 FAIL：
1) 分层截图：每层尺寸符合上游渲染尺寸（容差 ±2），非空白（亮度 sd>=6 / 颜色数>=200）；
2) 抖动基线：同一状态连拍两张（check9-card-on1/on2），差异像素数就是渲染噪声下限；
3) 遮层对比：hidden 该层后变化像素必须 ≥ max(200, 4×噪声)，且变化主要落在该层矩形内
   （层外 ≤ max(2×噪声, 15%×层内)）——「元素存在但在屏幕外/被完全遮住」会在这里失败。
   每层另存 check9-<层>-proof.png（原图 | 遮掉 | 差异×8）与汇总 check9-deco-proof.png。
用法: python3 scripts/verify-deco9.py [目录]
"""
import json
import sys
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageStat

EXPECT = {
    "frame": (88, 88),
    "banner": None,
    "effect": (318, 398),
    "nameplate": (256, 36),
    "texture": None,
}
THR = 16  # 单通道差阈值，过滤截图抖动
root = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
fails = []


def stats(im):
    st = ImageStat.Stat(im.convert("L"))
    colors = len(im.getcolors(maxcolors=1 << 24) or [])
    return st.mean[0], st.stddev[0], colors


def diff(a, b):
    w = min(a.size[0], b.size[0]); h = min(a.size[1], b.size[1])
    return ImageChops.difference(a.crop((0, 0, w, h)), b.crop((0, 0, w, h)))


def mask_of(d):
    return d.convert("L").point(lambda v: 255 if v > THR else 0)


def count_in(m, rect, pad=4):
    """返回 (层矩形内变化像素, 矩形外变化像素)"""
    if not rect:
        return sum(1 for v in m.getdata() if v), 0
    x0 = max(0, rect["x"] - pad); y0 = max(0, rect["y"] - pad)
    x1 = min(m.size[0], rect["x"] + rect["w"] + pad); y1 = min(m.size[1], rect["y"] + rect["h"] + pad)
    total = sum(1 for v in m.getdata() if v)
    inner = sum(1 for v in m.crop((x0, y0, x1, y1)).getdata() if v)
    return inner, total - inner


def proof(im_on, im_off, d, rect, name):
    """crop = 层矩形（缺省整卡）；三联：原图 | 遮掉 | 差异×8"""
    w, h = im_on.size
    if rect:
        pad = 8
        x0 = max(0, rect["x"] - pad); y0 = max(0, rect["y"] - pad)
        x1 = min(w, rect["x"] + rect["w"] + pad); y1 = min(h, rect["y"] + rect["h"] + pad)
    else:
        x0, y0, x1, y1 = 0, 0, w, h
    box = (x0, y0, x1, y1)
    a = im_on.crop(box); b = im_off.crop(box)
    heat = d.crop(box).convert("L").point(lambda v: min(255, v * 8))
    heat = Image.merge("RGB", (heat, heat.point(lambda v: v // 3), heat.point(lambda v: v // 3)))
    panel = Image.new("RGB", (a.size[0] * 3 + 16, a.size[1] + 18), "white")
    panel.paste(a, (0, 18)); panel.paste(b, (a.size[0] + 8, 18)); panel.paste(heat, (a.size[0] * 2 + 16, 18))
    ImageDraw.Draw(panel).text((2, 2), f"{name}: on | hidden | diff x8 (thr>{THR})", fill="black")
    panel.save(root / f"check9-{name}-proof.png")
    return panel


print("== 1) 分层截图")
for name, size in EXPECT.items():
    p = root / f"check9-{name}.png"
    if not p.exists():
        fails.append(f"{p.name} 不存在"); continue
    im = Image.open(p).convert("RGB")
    mean, sd, colors = stats(im)
    if size and (abs(im.size[0] - size[0]) > 2 or abs(im.size[1] - size[1]) > 2):
        fails.append(f"{p.name} 尺寸 {im.size} 偏离期望 {size}")
    if sd < 6:
        fails.append(f"{p.name} 近乎空白 sd={sd:.2f}")
    if colors < 200:
        fails.append(f"{p.name} 颜色数过少 {colors}")
    print(f"  {name:10s} {im.size[0]:>4}x{im.size[1]:<4} mean={mean:6.1f} sd={sd:6.2f} colors={colors}")

print("== 2) 抖动基线（同状态连拍两张）")
on1_p, on2_p = root / "check9-card-on1.png", root / "check9-card-on2.png"
jitter = 1
on1 = None
if not (on1_p.exists() and on2_p.exists()):
    fails.append("缺少 check9-card-on1/on2.png（无法测抖动基线）")
else:
    on1 = Image.open(on1_p).convert("RGB")
    m = mask_of(diff(on1, Image.open(on2_p).convert("RGB")))
    jitter = sum(1 for v in m.getdata() if v)
    print(f"  同态两帧变化像素={jitter}（阈值 >{THR}），本次每层要求 ≥ {max(200, jitter * 4)}")

print("== 3) 遮层对比（证明该层画在屏幕上，且就在它自己的位置）")
rects = {}
rp = root / "check9-deco-rects.json"
if rp.exists():
    rects = json.loads(rp.read_text())
else:
    fails.append("缺少 check9-deco-rects.json（无法判断变化是否落在层矩形内）")
panels = []
if on1 is not None:
    for name in EXPECT:
        off_p = root / f"check9-card-off-{name}.png"
        if not off_p.exists():
            fails.append(f"{off_p.name} 不存在"); continue
        off = Image.open(off_p).convert("RGB")
        d = diff(on1, off)
        m = mask_of(d)
        peak = max(e[1] for e in ImageStat.Stat(d).extrema)
        inner, outer = count_in(m, rects.get(name))
        need = max(200, jitter * 4)
        out_allow = max(jitter * 2, int(inner * 0.15))
        bad = []
        if inner < need:
            bad.append(f"层内变化 {inner} < {need}")
        if outer > out_allow:
            bad.append(f"层外变化 {outer} > {out_allow}（差异不在该层）")
        if peak < 32:
            bad.append(f"峰值 {peak} < 32（几乎不可见）")
        if bad:
            fails.append(f"「{name}」" + "；".join(bad))
        r = rects.get(name)
        print(f"  {name:10s} 层内={inner:>6} 层外={outer:>5} 峰值={peak:>3} 矩形={r} bbox={m.getbbox()} {('FAIL ' + '，'.join(bad)) if bad else 'ok'}")
        panels.append(proof(on1, off, d, r, name))

if panels:
    W = max(p.size[0] for p in panels); H = sum(p.size[1] + 6 for p in panels)
    sheet = Image.new("RGB", (W, H), "white")
    y = 0
    for p in panels:
        sheet.paste(p, (0, y)); y += p.size[1] + 6
    sheet.save(root / "check9-deco-proof.png")
    print(f"  汇总证据: check9-deco-proof.png ({sheet.size[0]}x{sheet.size[1]})")

print("\nVERIFY-DECO9 " + ("FAIL\n - " + "\n - ".join(fails) if fails else "PASS 五层在屏幕上可见且有像素证据"))
sys.exit(1 if fails else 0)
