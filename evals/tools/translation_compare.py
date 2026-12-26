"""Before/after comparison of lesson-line translations (live Sarvam calls, no cache).

before: the old English line through the old path (Mayura classic-colloquial, then Sarvam Translate).
after:  the reworded English line through the context-aware path (Sarvam chat model + glossary).

Run from the repository root:
    .venv/bin/PYTHONPATH=. .venv/bin/python evals/tools/translation_compare.py hi-IN bn-IN ta-IN
Writes evals/results/translation/<date>-compare.md for human review. Judging meaning needs a fluent reader.
"""
import datetime
import json
import sys
from pathlib import Path

from dotenv import dotenv_values

from backend.sarvam_language import _client, _translate_one, _translate_with_context

ROOT = Path(__file__).resolve().parents[2]
DATASET = ROOT / "evals/datasets/translation/lesson_lines.jsonl"


def main(languages):
    key = dotenv_values(ROOT / ".env").get("SARVAM_API_KEY") or ""
    http, client = _client(key, None)
    rows = [json.loads(line) for line in DATASET.read_text(encoding="utf-8").splitlines() if line.strip()]
    out = [f"# Lesson translation: before and after ({datetime.date.today().isoformat()})", "",
           "Before: old English through Mayura (Sarvam Translate as fallback), one line at a time with no context.",
           "After: reworded English through the Sarvam chat model with lesson context and a glossary.",
           "Meaning must be judged by a fluent reader; the notes column is for that review.", ""]
    for to in languages:
        after = _translate_with_context(client, [r["new"] for r in rows], to)
        out += [f"## {to}", "", "| id | English (new) | Before | After | Notes |", "|---|---|---|---|---|"]
        for r in rows:
            try:
                before = _translate_one(client, r["old"], to)
            except Exception as error:  # a failed line is recorded, not hidden
                before = f"(failed: {type(error).__name__})"
            a = after.get(r["new"], "(no valid context translation; fallback would be used)")
            cell = lambda x: x.replace("|", "\\|")
            out.append(f"| {r['id']} | {cell(r['new'])} | {cell(before)} | {cell(a)} | |")
        out.append("")
    http.close()
    path = ROOT / f"evals/results/translation/{datetime.date.today().isoformat()}-compare.md"
    path.write_text("\n".join(out), encoding="utf-8")
    print(path)


if __name__ == "__main__":
    main(sys.argv[1:] or ["hi-IN", "bn-IN", "ta-IN"])
