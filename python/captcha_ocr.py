import sys, io, json
import numpy as np
import cv2
from PIL import Image
import ddddocr

OCR = ddddocr.DdddOcr(show_ad=False)


def masks(a):
    hsv = cv2.cvtColor(a, cv2.COLOR_RGB2HSV)
    h, s, v = hsv[..., 0].astype(int), hsv[..., 1].astype(int), hsv[..., 2].astype(int)
    red = ((h <= 12) | (h >= 168)) & (s > 170) & (v > 70)
    blue = (h >= 100) & (h <= 135) & (s > 170) & (v > 60)
    yellow = (h >= 15) & (h <= 45) & (s > 120) & (v > 120)
    dark = v < 95
    return {"red": red, "blue": blue, "yellow": yellow, "dark": dark}


def cls(img):
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    r = OCR.classification(buf.getvalue(), probability=True)
    text = r.get("text", "") if isinstance(r, dict) else str(r)
    conf = None
    if isinstance(r, dict) and r.get("probabilities"):
        try:
            arr = np.array(r["probabilities"], dtype=float)
            p = arr.reshape(-1, arr.shape[-1])
            conf = float(p.max(axis=1).min())
        except Exception:
            conf = None
    return text, conf


def main():
    path = sys.argv[1]
    hint = sys.argv[2] if len(sys.argv) > 2 else ""
    a = np.array(Image.open(path).convert("RGB"))
    m = masks(a)
    if "\u7ea2" in hint:
        tgt, col = m["red"], "red"
    elif "\u84dd" in hint:
        tgt, col = m["blue"], "blue"
    elif "\u9ec4" in hint:
        tgt, col = m["yellow"], "yellow"
    else:
        tgt, col = (m["red"] | m["blue"] | m["yellow"] | m["dark"]), "all"
    im = Image.fromarray(np.where(tgt, 0, 255).astype(np.uint8), mode="L")
    pad = Image.new("L", (im.width + 8, im.height + 8), 255)
    pad.paste(im, (4, 4))
    text, conf = cls(pad)
    print(json.dumps({"color": col, "text": text, "conf": conf}))


if __name__ == "__main__":
    main()
