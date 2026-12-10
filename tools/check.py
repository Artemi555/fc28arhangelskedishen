#!/usr/bin/env python3
"""Быстрые проверки репозитория: синтаксис inline-скрипта и ссылки на ассеты.

Запуск:  python3 tools/check.py   (нужен node в PATH)
"""
import os
import pathlib
import re
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent


def check_script_syntax() -> bool:
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    blocks = re.findall(r"<script>(.*?)</script>", html, re.S)
    if not blocks:
        print("FAIL: <script> не найден в index.html")
        return False
    ok = True
    for i, src in enumerate(blocks):
        with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as f:
            f.write(src)
            tmp = f.name
        try:
            result = subprocess.run(["node", "--check", tmp], capture_output=True, text=True)
            if result.returncode != 0:
                ok = False
                print(f"FAIL: синтаксис script #{i}:")
                print(result.stderr)
        finally:
            os.unlink(tmp)
    if ok:
        print(f"OK: синтаксис {len(blocks)} script-блока(ов) index.html")
    return ok


def check_asset_refs() -> bool:
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    refs = sorted(set(re.findall(r"assets/[A-Za-z0-9_./-]+", html)))
    missing = [ref for ref in refs if not (ROOT / ref).is_file()]
    if missing:
        for ref in missing:
            print(f"MISSING: {ref}")
        return False
    print(f"OK: {len(refs)} ссылок на ассеты — все файлы на месте")
    return True


def main() -> int:
    results = [check_script_syntax(), check_asset_refs()]
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
