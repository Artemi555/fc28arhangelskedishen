#!/usr/bin/env python3
"""Быстрые проверки репозитория: синтаксис, ссылки на ассеты, юнит-тесты.

Запуск:  python3 tools/check.py   (нужен node в PATH)
"""
import os
import pathlib
import re
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent


def _node_check(source: str, label: str) -> bool:
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as f:
        f.write(source)
        tmp = f.name
    try:
        result = subprocess.run(["node", "--check", tmp], capture_output=True, text=True)
        if result.returncode != 0:
            print(f"FAIL: синтаксис {label}:")
            print(result.stderr)
            return False
        return True
    finally:
        os.unlink(tmp)


def check_script_syntax() -> bool:
    """Инлайн-скрипт index.html + все внешние модули js/*.js + цели <script src>."""
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    ok = True

    blocks = re.findall(r"<script>(.*?)</script>", html, re.S)
    if not blocks:
        print("FAIL: инлайн <script> не найден в index.html")
        ok = False
    for i, src in enumerate(blocks):
        if not _node_check(src, f"index.html inline #{i}"):
            ok = False
    if blocks and ok:
        print(f"OK: синтаксис {len(blocks)} инлайн-блока(ов) index.html")

    srcs = re.findall(r'<script src="([^"]+)"', html)
    if not srcs:
        print("FAIL: внешние <script src> не найдены — игра должна грузить js/*.js")
        ok = False
    for rel in srcs:
        target = ROOT / rel
        if not target.is_file():
            print(f"MISSING: {rel} (referenced from index.html)")
            ok = False
            continue
        if not _node_check(target.read_text(encoding="utf-8"), rel):
            ok = False
    if srcs and ok:
        print(f"OK: {len(srcs)} внешних скриптов существуют и проходят node --check")

    for path in sorted((ROOT / "js").glob("*.js")):
        rel = path.relative_to(ROOT)
        if str(rel) in srcs:
            continue  # уже проверен выше
        if not _node_check(path.read_text(encoding="utf-8"), str(rel)):
            ok = False
    return ok


def check_asset_refs() -> bool:
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    # Ссылки-префиксы («assets/x/» для динамических сборок путей) — не файлы.
    refs = sorted({r for r in re.findall(r"assets/[A-Za-z0-9_./-]+", html) if not r.endswith("/")})
    missing = [ref for ref in refs if not (ROOT / ref).is_file()]
    if missing:
        for ref in missing:
            print(f"MISSING: {ref}")
        return False
    print(f"OK: {len(refs)} ссылок на ассеты — все файлы на месте")
    return True


def run_unit_tests() -> bool:
    tests_dir = ROOT / "tests"
    if not tests_dir.is_dir():
        print("FAIL: папка tests/ не найдена")
        return False
    result = subprocess.run(
        ["node", "--test", *sorted(str(p.relative_to(ROOT)) for p in tests_dir.glob("*.test.js"))],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    # Показываем сводку тестов (последние строки), при ошибке — полный вывод.
    output = (result.stdout + result.stderr).strip()
    if result.returncode != 0:
        print(output)
        print("FAIL: юнит-тесты упали")
        return False
    summary = [
        ln[2:].strip()
        for ln in output.splitlines()
        if ln.startswith("# ") and ln[2:].strip().split()[0] in {"tests", "pass", "fail", "cancelled"}
    ]
    print("OK: юнит-тесты — " + "; ".join(summary) if summary else "OK: юнит-тесты")
    return True


def check_html_tail() -> bool:
    """После </html> не должно лежать ничего: браузер показывает этот мусор
    текстом, а check_script_syntax его не видит (он берёт первый </script>)."""
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    end = html.find("</html>")
    if end < 0:
        print("FAIL: index.html — нет закрывающего </html>")
        return False
    tail = html[end + len("</html>"):].strip()
    if tail:
        print(f"FAIL: index.html — после </html> лежит мусор ({len(tail)} символов): {tail[:80]!r}")
        return False
    print("OK: index.html заканчивается на </html>, хвост чист")
    return True


def main() -> int:
    results = [
        check_script_syntax(),
        check_html_tail(),
        check_asset_refs(),
        run_unit_tests(),
    ]
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
