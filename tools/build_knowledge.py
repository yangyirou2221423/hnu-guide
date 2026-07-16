from __future__ import annotations

import json
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VENDOR_DIR = ROOT / "tools" / "vendor"
if VENDOR_DIR.exists():
    sys.path.insert(0, str(VENDOR_DIR))

import pandas as pd
import pdfplumber
from docx import Document


SOURCE_DIR = ROOT / "source_files"
DATA_DIR = ROOT / "data"
OUTPUT_JSON = DATA_DIR / "learned-knowledge.json"
OUTPUT_JS = DATA_DIR / "learned-knowledge.js"


def clean_text(value: object) -> str:
    text = "" if value is None else str(value)
    text = re.sub(r"\s+", " ", text.replace("\u3000", " ")).strip()
    return text


def make_id(source: str, index: int) -> str:
    slug = re.sub(r"[^0-9A-Za-z\u4e00-\u9fff]+", "-", source).strip("-")
    return f"learned-{slug[:36]}-{index}"


def title_from_text(text: str, fallback: str) -> str:
    compact = clean_text(text)
    compact = re.split(r"[。！？!?；;]", compact)[0]
    return compact[:30] or fallback


def chunk_text(text: str, max_len: int = 900) -> list[str]:
    text = clean_text(text)
    if not text:
        return []

    sentences = re.split(r"(?<=[。！？!?；;])", text)
    chunks: list[str] = []
    current = ""

    for sentence in sentences:
        sentence = clean_text(sentence)
        if not sentence:
            continue
        if len(current) + len(sentence) <= max_len:
            current = f"{current}{sentence}"
        else:
            if current:
                chunks.append(current)
            current = sentence

    if current:
        chunks.append(current)

    result: list[str] = []
    for chunk in chunks:
        if len(chunk) <= max_len * 1.3:
            result.append(chunk)
            continue
        for start in range(0, len(chunk), max_len):
            result.append(chunk[start : start + max_len])
    return result


def read_docx(path: Path) -> list[dict]:
    doc = Document(path)
    blocks: list[str] = []

    for para in doc.paragraphs:
        text = clean_text(para.text)
        if text:
            blocks.append(text)

    for table in doc.tables:
        for row in table.rows:
            cells = [clean_text(cell.text) for cell in row.cells]
            cells = [cell for cell in cells if cell]
            if cells:
                blocks.append(" | ".join(cells))

    entries = []
    for idx, chunk in enumerate(chunk_text("\n".join(blocks)), 1):
        entries.append(
            {
                "id": make_id(path.stem, idx),
                "title": title_from_text(chunk, path.stem),
                "category": category_for(path),
                "content": chunk,
                "source": str(path.relative_to(ROOT)),
                "createdAt": now_ms(),
            }
        )
    return entries


def read_pdf(path: Path) -> list[dict]:
    pages: list[str] = []
    with pdfplumber.open(path) as pdf:
        for page_number, page in enumerate(pdf.pages, 1):
            text = clean_text(page.extract_text() or "")
            if text:
                pages.append(f"第{page_number}页：{text}")

            tables = page.extract_tables() or []
            for table_index, table in enumerate(tables, 1):
                rows = []
                for row in table:
                    cells = [clean_text(cell) for cell in row if clean_text(cell)]
                    if cells:
                        rows.append(" | ".join(cells))
                if rows:
                    pages.append(f"第{page_number}页表格{table_index}：" + "；".join(rows[:30]))

    entries = []
    for idx, chunk in enumerate(chunk_text("\n".join(pages)), 1):
        entries.append(
            {
                "id": make_id(path.stem, idx),
                "title": title_from_text(chunk, path.stem),
                "category": category_for(path),
                "content": chunk,
                "source": str(path.relative_to(ROOT)),
                "createdAt": now_ms(),
            }
        )
    return entries


def read_excel(path: Path) -> list[dict]:
    entries: list[dict] = []
    sheets = pd.read_excel(path, sheet_name=None, dtype=str)

    for sheet_name, frame in sheets.items():
        frame = frame.dropna(how="all").dropna(axis=1, how="all")
        if frame.empty:
            continue

        frame = frame.fillna("")
        headers = [clean_text(col) or f"列{i + 1}" for i, col in enumerate(frame.columns)]
        rows: list[str] = []

        for _, row in frame.iterrows():
            parts = []
            for header, value in zip(headers, row.tolist()):
                value_text = clean_text(value)
                if value_text:
                    parts.append(f"{header}：{value_text}")
            if parts:
                rows.append("；".join(parts))

        if not rows:
            continue

        if "课程" in path.name or "选课" in path.name:
            batch_size = 18
        elif "社团" in path.name:
            batch_size = 25
        else:
            batch_size = 20

        for start in range(0, len(rows), batch_size):
            batch = rows[start : start + batch_size]
            index = len(entries) + 1
            content = f"{path.stem} - {sheet_name}，第{start + 1}-{start + len(batch)}条：\n" + "\n".join(batch)
            entries.append(
                {
                    "id": make_id(f"{path.stem}-{sheet_name}", index),
                    "title": f"{path.stem}：{sheet_name} 第{start + 1}-{start + len(batch)}条",
                    "category": category_for(path),
                    "content": content,
                    "source": str(path.relative_to(ROOT)),
                    "createdAt": now_ms(),
                }
            )

    return entries


def category_for(path: Path) -> str:
    name = path.name
    if "课程" in name or "选课" in name:
        return "选课与课程"
    if "社团" in name:
        return "社团活动"
    if "试卷" in name or "高数" in name:
        return "学习资料"
    if "物理" in name:
        return "专业介绍"
    return "导入资料"


def now_ms() -> int:
    return int(datetime.now().timestamp() * 1000)


def extract_nested_rars() -> None:
    rar_paths = list(SOURCE_DIR.rglob("*.rar"))
    for rar_path in rar_paths:
        target = rar_path.with_suffix("")
        if target.exists():
            continue
        target.mkdir(parents=True, exist_ok=True)
        result = subprocess.run(
            ["tar", "-xf", str(rar_path), "-C", str(target)],
            capture_output=True,
            text=True,
            check=False,
        )
        if result.returncode != 0:
            print(f"Skipped nested archive: {rar_path.name}")


def build() -> list[dict]:
    extract_nested_rars()
    entries: list[dict] = []

    for path in sorted(SOURCE_DIR.rglob("*")):
        if not path.is_file():
            continue
        suffix = path.suffix.lower()
        try:
            if suffix == ".docx":
                entries.extend(read_docx(path))
            elif suffix == ".pdf":
                entries.extend(read_pdf(path))
            elif suffix in {".xls", ".xlsx"}:
                entries.extend(read_excel(path))
        except Exception as exc:
            print(f"Failed to parse {path}: {exc}")

    seen: set[str] = set()
    unique_entries = []
    for entry in entries:
        key = clean_text(entry["content"])
        if key and key not in seen:
            seen.add(key)
            unique_entries.append(entry)

    return unique_entries


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    entries = build()
    payload = {
        "generatedAt": datetime.now().isoformat(timespec="seconds"),
        "count": len(entries),
        "knowledge": entries,
    }

    OUTPUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    OUTPUT_JS.write_text(
        "window.PRELOADED_KNOWLEDGE = "
        + json.dumps(payload["knowledge"], ensure_ascii=False, indent=2)
        + ";\n",
        encoding="utf-8",
    )
    print(f"Generated {len(entries)} knowledge entries")
    print(OUTPUT_JS)


if __name__ == "__main__":
    main()
