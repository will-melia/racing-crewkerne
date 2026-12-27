#!/usr/bin/env python3
"""HDR sky photo -> ordinary images the web can serve: NAME.webp (colour / gain) + NAME_gain.png (log2 of gain, small). Prints the sun direction.
usage: python tools/build_sky.py IN.hdr OUT_DIR NAME"""
import math, sys
import numpy as np
from PIL import Image
src, out, name = sys.argv[1:4]
b = open(src, 'rb').read(); i = b.index(b'\n\n') + 2; j = b.index(b'\n', i); d = b[i:j].split(); h, w = int(d[1]), int(d[3]); p = j + 1
px = np.zeros((h, w, 4), np.uint8)
for y in range(h):
    assert b[p] == 2 and b[p + 1] == 2; p += 4
    for c in range(4):
        x = 0
        while x < w:
            n = b[p]; p += 1
            if n > 128: px[y, x:x + n - 128, c] = b[p]; p += 1; x += n - 128
            else: px[y, x:x + n, c] = np.frombuffer(b, np.uint8, n, p); p += n; x += n
f = px[..., :3] * np.exp2(px[..., 3:4].astype(float) - 136)
k = int(np.argmax(f[:h // 2].sum(2))); u, v = (k % w + .5) / w, (k // w + .5) / h
ph, el = (u - .5) * 2 * math.pi, max(.35, (.5 - v) * math.pi)
print(name, 'sun:', [round(q, 4) for q in (math.cos(el) * math.cos(ph), math.sin(el), math.cos(el) * math.sin(ph))])
f = np.minimum(f, 60)
W, H = 256, 128; s = w // W
m = f.max(2).reshape(H, s, W, s).max((1, 3)); q = np.pad(m, 1, mode='edge'); q = np.max([q[a:a + H, c:c + W] for a in range(3) for c in range(3)], 0)
g = np.ceil(np.clip(np.log2(np.maximum(q, 1)) / 6, 0, 1) * 255) / 255
def up(a):  # same bilinear as gfx.js
    y = np.clip((np.arange(h) + .5) / s - .5, 0, H - 1); x = np.clip((np.arange(w) + .5) / s - .5, 0, W - 1); y0, x0 = y.astype(int), x.astype(int); y1, x1 = np.minimum(y0 + 1, H - 1), np.minimum(x0 + 1, W - 1); fy, fx = (y - y0)[:, None], (x - x0)[None]
    return (a[y0][:, x0] * (1 - fx) + a[y0][:, x1] * fx) * (1 - fy) + (a[y1][:, x0] * (1 - fx) + a[y1][:, x1] * fx) * fy
c = np.clip(f / np.exp2(up(g) * 6)[..., None], 0, 1); c = np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
Image.fromarray(np.round(c * 255).astype(np.uint8)).save(f'{out}/sky_{name}.webp', quality=94, method=6)
Image.fromarray(np.round(g * 255).astype(np.uint8)).save(f'{out}/sky_{name}_gain.png', optimize=True)
