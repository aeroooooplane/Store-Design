"""Build a local search index from SI and optional approved store-building PDFs."""
import argparse
import json
from pathlib import Path

from pypdf import PageObject, PdfReader


def extract_rule_text(page: PageObject) -> str:
    # Keep labels and values in their original columns, without empty layout lines.
    layout = page.extract_text(extraction_mode="layout", layout_mode_space_vertically=False)
    return layout if layout and layout.strip() else page.extract_text() or ""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manual_directory", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--store-rule", type=Path, action="append", default=[])
    args = parser.parse_args()
    pages = []
    counts = {}
    for si in ("SI1.0", "SI2.0"):
        pdf = args.manual_directory / f"{si}手册-店铺形象设计标准.pdf"
        reader = PdfReader(pdf)
        counts[si] = len(reader.pages)
        # Cover and contents in the current local editions carry no rule evidence.
        first_rule_page = 4 if si == "SI1.0" else 3
        for number, page in enumerate(reader.pages, start=1):
            if number < first_rule_page:
                continue
            pages.append({"si": si, "page": number, "text": extract_rule_text(page)})
    if not any(page["text"].strip() for page in pages):
        raise RuntimeError("No searchable text was extracted.")
    store_rules = []
    for document in args.store_rule:
        for number, page in enumerate(PdfReader(document).pages, start=1):
            text = extract_rule_text(page)
            if text.strip():
                store_rules.append({"title": document.stem, "page": number, "text": text})
    args.output.parent.mkdir(parents=True, exist_ok=True)
    index = {"pages": pages, "storeRules": store_rules}
    args.output.write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(counts))


if __name__ == "__main__":
    main()
