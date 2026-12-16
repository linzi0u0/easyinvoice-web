import os
import sys
import json
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(ROOT, ".data")
SRC = os.path.join(DATA, "results")


def main():
    os.makedirs(SRC, exist_ok=True)
    out = os.path.join(DATA, "results.zip")
    n = 0
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for fn in os.listdir(SRC):
            p = os.path.join(SRC, fn)
            if os.path.isfile(p):
                z.write(p, arcname=fn)
                n += 1
    print(json.dumps({"ok": True, "zip": out, "files": n}))


if __name__ == "__main__":
    main()
