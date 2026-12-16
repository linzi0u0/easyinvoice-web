import sys, json


def main():
    print(json.dumps({
        "ok": False,
        "message": "verify runner not wired in this commit (needs browser automation runner; see README)",
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
