import os
import sys
import json
import time
import socket
import subprocess
import urllib.request
import urllib.parse
import urllib.error

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, ".data")
CLASH_DIR = os.path.join(os.environ.get("APPDATA", ""), "io.github.clash-verge-rev.clash-verge-rev")
CTRL = "http://127.0.0.1:19090"
MIXED_PORT = 17890
MIHOMO = r"C:\Program Files\Clash Verge\verge-mihomo.exe"


def _get(url, timeout=5):
    req = urllib.request.Request(url)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def port_open(port):
    s = socket.socket()
    s.settimeout(1)
    try:
        s.connect(("127.0.0.1", port))
        return True
    except Exception:
        return False
    finally:
        s.close()


def ensure_running():
    if port_open(MIXED_PORT):
        return {"ok": True, "running": True}
    src = None
    prof = os.path.join(CLASH_DIR, "profiles")
    if os.path.isdir(prof):
        best = None
        for fn in os.listdir(prof):
            if fn.endswith(".yaml") and os.path.getsize(os.path.join(prof, fn)) > 10000:
                best = os.path.join(prof, fn)
        src = best
    if not src:
        return {"ok": False, "message": "no XSUS profile yaml found"}
    c = open(src, "r", encoding="utf-8", errors="ignore").read()
    c = c.replace("mixed-port: 7890", "mixed-port: %d" % MIXED_PORT)
    c = c.replace("socks-port: 7891", "socks-port: 17891")
    c = c.replace("external-controller: '127.0.0.1:9090'", "external-controller: 127.0.0.1:19090")
    c = c.replace("external-controller: 127.0.0.1:9090", "external-controller: 127.0.0.1:19090")
    cfg = os.path.join(DATA, "xsus.yaml")
    os.makedirs(DATA, exist_ok=True)
    open(cfg, "w", encoding="utf-8").write(c)
    subprocess.Popen([MIHOMO, "-f", cfg, "-d", CLASH_DIR], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(20):
        time.sleep(0.5)
        if port_open(MIXED_PORT):
            return {"ok": True, "running": True, "started": True}
    return {"ok": False, "message": "mihomo did not start"}


def pick_low_latency():
    try:
        proxies = _get(CTRL + "/proxies").get("proxies", {})
    except Exception as e:
        return {"ok": False, "message": "controller: " + str(e)}
    cands = [n for n, v in proxies.items() if v.get("type") not in ("Selector", "Fallback", "URLTest", "Direct", "Reject", "Compatible", "Pass", "Relay")]
    scored = []
    for n in cands[:80]:
        try:
            url = CTRL + "/proxies/" + urllib.parse.quote(n) + "/delay?timeout=1500&url=http://www.gstatic.com/generate_204"
            d = _get(url, timeout=3).get("delay")
            if d:
                scored.append((d, n))
        except Exception:
            pass
    if not scored:
        return {"ok": False, "message": "no latency data"}
    scored.sort()
    best = scored[0]
    groups = [n for n, v in proxies.items() if v.get("type") in ("Selector", "URLTest") and "now" in v]
    for g in groups:
        try:
            req = urllib.request.Request(CTRL + "/proxies/" + urllib.parse.quote(g), data=json.dumps({"name": best[1]}).encode(), method="PUT", headers={"Content-Type": "application/json"})
            urllib.request.urlopen(req, timeout=5).read()
        except Exception:
            pass
    return {"ok": True, "node": best[1], "delay": best[0], "groups": groups}


def health():
    t0 = time.time()
    try:
        op = urllib.request.build_opener(urllib.request.ProxyHandler({"http": "http://127.0.0.1:%d" % MIXED_PORT, "https": "http://127.0.0.1:%d" % MIXED_PORT}))
        body = op.open("https://api.ipify.org", timeout=5).read().decode()
        return {"ok": True, "ip": body.strip(), "ms": int((time.time() - t0) * 1000)}
    except Exception as e:
        return {"ok": False, "message": str(e)}


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "health"
    if cmd == "ensure":
        print(json.dumps(ensure_running()))
    elif cmd == "pick":
        print(json.dumps(pick_low_latency(), ensure_ascii=False))
    elif cmd == "health":
        print(json.dumps(health(), ensure_ascii=False))
    else:
        print(json.dumps(ensure_running()))


if __name__ == "__main__":
    main()
