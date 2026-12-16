import os
import sys
import json
import time
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, ".data")


def save_result(fields, res):
    d = os.path.join(DATA, "results")
    os.makedirs(d, exist_ok=True)
    name = str(fields.get("invoiceNumber") or "invoice") + "-" + str(int(time.time() * 1000)) + ".json"
    with open(os.path.join(d, name), "w", encoding="utf-8") as f:
        json.dump({"fields": fields, "result": res}, f, ensure_ascii=False)
    return name


def run_runner(fields, clear_cookies):
    os.makedirs(DATA, exist_ok=True)
    with open(os.path.join(DATA, "verify_input.json"), "w", encoding="utf-8") as f:
        json.dump({"fields": fields, "clearCookies": clear_cookies}, f, ensure_ascii=False)
    runner = os.path.join(ROOT, "runner", "verify.mjs").replace(os.sep, "/")
    code = "await import('file:///" + runner + "')"
    p = subprocess.run(["ego-browser", "nodejs", "-e", code], capture_output=True, text=True, timeout=300)
    for line in (p.stdout or "").splitlines():
        if line.startswith("VERIFY_RESULT "):
            try:
                return json.loads(line[len("VERIFY_RESULT "):])
            except Exception:
                pass
    return {"ok": False, "message": "runner failed: " + (p.stderr or "")[-300:]}


def switch_proxy():
    p = subprocess.run([sys.executable, os.path.join(ROOT, "python", "proxy_ctl.py"), "switch"],
                       capture_output=True, text=True, timeout=60)
    try:
        return json.loads((p.stdout or "").strip().splitlines()[-1])
    except Exception:
        return {"ok": False, "message": p.stderr[-200:]}


def main():
    fields = json.loads(sys.argv[2]) if len(sys.argv) > 2 else {}
    clear = False
    res = None
    for attempt in range(3):
        res = run_runner(fields, clear)
        if res.get("outcome") != "rate-limited":
            res["attempts"] = attempt + 1
            res["saved"] = save_result(fields, res)
            print(json.dumps(res, ensure_ascii=False))
            return
        sw = switch_proxy()
        clear = True
        res = {"ok": False, "message": "rate-limited; switched proxy", "switch": sw}
    print(json.dumps(res or {"ok": False, "message": "no result"}, ensure_ascii=False))


if __name__ == "__main__":
    main()
