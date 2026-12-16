import sys, json
import winreg

KEY = r"Software\Microsoft\Windows\CurrentVersion\Internet Settings"
PROXIES = ["127.0.0.1:7897", "127.0.0.1:17890"]


def get():
    k = winreg.OpenKey(winreg.HKEY_CURRENT_USER, KEY, 0, winreg.KEY_READ)
    v, _ = winreg.QueryValueEx(k, "ProxyServer")
    winreg.CloseKey(k)
    return v


def setv(v):
    k = winreg.OpenKey(winreg.HKEY_CURRENT_USER, KEY, 0, winreg.KEY_SET_VALUE)
    winreg.SetValueEx(k, "ProxyServer", 0, winreg.REG_SZ, v)
    winreg.CloseKey(k)


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    cur = get()
    if cmd == "switch":
        nxt = PROXIES[1] if cur == PROXIES[0] else PROXIES[0]
        setv(nxt)
        print(json.dumps({"ok": True, "from": cur, "to": nxt, "message": "switched " + cur + " -> " + nxt}))
    else:
        print(json.dumps({"ok": True, "proxy": cur}))


if __name__ == "__main__":
    main()
