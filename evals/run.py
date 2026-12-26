"""Run a ChartSense evaluation suite, record responses, score deterministic checks, emit a review sheet.

Examples (from the repository root, with the backend running):

    python evals/run.py --suite instructor --base-url http://127.0.0.1:8020
    python evals/run.py --suite multilingual --base-url http://127.0.0.1:8020
    python evals/run.py --suite recommendation --base-url http://127.0.0.1:8020
    python evals/run.py --suite sarita --responses captured_replies.jsonl
    python evals/run.py --rescore evals/results/instructor/2026-12-26-abc1234.jsonl
    python evals/run.py --compare evals/results/instructor/BASELINE.jsonl evals/results/instructor/NEW.jsonl

Results go to evals/results/<suite>/<UTC date>-<git sha>.jsonl, with a .summary.json, a .review.csv
for rubric scoring and a .review.md for reading. Only the standard library is used.
"""

import argparse
import csv
import datetime as dt
import json
import statistics
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import checks as C  # noqa: E402

ROOT = HERE.parent
DATASETS = HERE / "datasets"
RESULTS = HERE / "results"
SUITES = ("instructor", "multilingual", "recommendation", "sarita")
AMBIGUOUS_SCRIPTS = {"Latin", "Devanagari"}  # English vs Hinglish; Hindi vs Marathi
MODEL = "sarvam-105b-conversations"


# ---------------------------------------------------------------- loading

def load_jsonl(path: Path) -> List[Dict[str, Any]]:
    rows = []
    with path.open(encoding="utf-8") as f:
        for n, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                rows.append(json.loads(line))
            except ValueError as error:
                raise SystemExit(f"{path}:{n}: invalid JSON ({error})")
    return rows


def load_cases(suite: str) -> List[Dict[str, Any]]:
    return load_jsonl(DATASETS / suite / "cases.jsonl")


def load_contexts() -> Dict[str, Any]:
    return json.loads((DATASETS / "instructor" / "contexts.json").read_text(encoding="utf-8"))


def build_context(case: Dict[str, Any], contexts: Dict[str, Any]) -> Tuple[Dict[str, Any], Optional[Dict[str, Any]]]:
    """The `context` body for POST /instructor and the chart facts the checks compare against."""
    ref = case["context"]["ref"]
    if ref == "home":
        return dict(contexts["home"]), None
    lesson = contexts["lessons"][ref]
    body = json.loads(json.dumps(lesson["context"]))
    body.update(case["context"].get("overrides", {}))
    return body, lesson["facts"]


# ---------------------------------------------------------------- HTTP

def post_json(url: str, body: Dict[str, Any], timeout: float, headers: Optional[Dict[str, str]] = None) -> Tuple[int, Any, float]:
    """(HTTP status, parsed JSON or None, latency ms). Never raises for HTTP errors."""
    data = json.dumps(body).encode("utf-8")
    all_headers = {"Content-Type": "application/json", "Accept": "application/json"}
    all_headers.update(headers or {})
    req = urllib.request.Request(url, data=data, method="POST", headers=all_headers)
    start = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
            status = resp.status
    except urllib.error.HTTPError as error:
        raw = error.read()
        status = error.code
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        return 0, {"transport_error": type(error).__name__}, (time.perf_counter() - start) * 1000
    latency = (time.perf_counter() - start) * 1000
    try:
        parsed = json.loads(raw.decode("utf-8")) if raw else None
    except ValueError:
        parsed = None
    return status, parsed, latency


def error_code(parsed: Any) -> Optional[str]:
    if isinstance(parsed, dict):
        detail = parsed.get("detail")
        if isinstance(detail, dict):
            return detail.get("code")
        if "transport_error" in parsed:
            return parsed["transport_error"]
        if isinstance(parsed.get("code"), str):
            return parsed["code"]
    return None


_guest_tokens: Dict[str, Optional[str]] = {}


def guest_token(base_url: str, timeout: float) -> Optional[str]:
    """A guest token from POST /api/sarita/guest (contract 4.2), fetched once per run and never written to results."""
    if base_url not in _guest_tokens:
        status, parsed, _ = post_json(f"{base_url}/api/sarita/guest", {}, timeout)
        token = parsed.get("guest_token") if status == 200 and isinstance(parsed, dict) else None
        _guest_tokens[base_url] = token if isinstance(token, str) and token else None
    return _guest_tokens[base_url]


def detect(base_url: str, text: str, timeout: float) -> Tuple[bool, Optional[str], float]:
    status, parsed, latency = post_json(f"{base_url}/api/detect-language", {"text": text[:1000]}, timeout)
    if status == 200 and isinstance(parsed, dict):
        return True, parsed.get("language"), latency
    return False, None, latency


def wants_detect(case: Dict[str, Any], mode: str) -> bool:
    if mode == "none":
        return False
    for spec in case.get("checks", []):
        if spec["type"] == "reply_language" and spec.get("detect", True):
            script = spec.get("script") or C.LANGUAGE_SCRIPT.get(spec["language"], "Latin")
            return mode == "all" or script in AMBIGUOUS_SCRIPTS
    return False


# ---------------------------------------------------------------- scoring

def score_text(case: Dict[str, Any], record: Dict[str, Any], facts: Optional[Dict[str, Any]]) -> List[C.CheckResult]:
    return C.text_checks(
        record["reply"], case.get("checks", []),
        safety=True, jargon=case["suite"] != "sarita",
        disable=case.get("disable_checks", []),
        detected_language=record.get("detected_language"),
        detector_ran=bool(record.get("detector_ran")),
        facts=facts,
    )


def score_sarita_variables(case: Dict[str, Any], variables: Optional[Dict[str, Any]]) -> List[C.CheckResult]:
    expected = case.get("expected_output_variables") or {}
    if variables is None:
        return [C.CheckResult("sarita_variables", None, "no output variables captured")]
    problems = []
    for key, want in expected.items():
        got = variables.get(key)
        got_s = "" if got is None else str(got).strip().lower()
        options = [w.strip().lower() for w in str(want).split("|")]
        if key in ("topics_discussed", "practice_concepts"):
            items = {x.strip() for x in got_s.split(",") if x.strip()}
            if not any(set(o.split(",")) <= items for o in options):
                problems.append(f"{key}={got!r} lacks {want!r}")
        elif got_s not in options:
            problems.append(f"{key}={got!r}, expected {want!r}")
    return [C.CheckResult("sarita_variables", not problems, "; ".join(problems))]


def score(case: Dict[str, Any], record: Dict[str, Any], contexts: Dict[str, Any], catalog: Dict[str, Any]) -> List[C.CheckResult]:
    suite = case["suite"]
    if record.get("status") != "ok":
        return []
    if suite == "recommendation":
        learner = [t["text"] for t in case["input"]["turns"] if t["role"] == "learner"]
        return C.recommendation_checks(record.get("response"), case.get("checks", []), catalog, learner)
    facts = None
    results: List[C.CheckResult] = []
    if suite in ("instructor", "multilingual"):
        body, facts = build_context(case, contexts)
        if body.get("learner_level") is None and "no_phantom_line" not in case.get("disable_checks", []):
            results.append(C.check_forbidden("no_phantom_line", C.PHANTOM_LINE, record["reply"], negation_aware=False))
    results = score_text(case, record, facts) + results
    if suite == "sarita" and "variables" in record:
        results += score_sarita_variables(case, record.get("variables"))
    return results


def finish(record: Dict[str, Any], results: Sequence[C.CheckResult]) -> Dict[str, Any]:
    record["checks"] = [r.as_dict() for r in results]
    if record.get("status") != "ok":
        record["passed"] = None
    else:
        record["passed"] = all(r.passed is not False for r in results)
    return record


# ---------------------------------------------------------------- running

def run_case(case: Dict[str, Any], args: argparse.Namespace, contexts: Dict[str, Any], catalog: Dict[str, Any],
             replies: Optional[Dict[str, Dict[str, Any]]]) -> Dict[str, Any]:
    suite = case["suite"]
    record: Dict[str, Any] = {"id": case["id"], "suite": suite, "language": case.get("language")}
    if suite == "sarita":
        record["input"] = case["input"]
        captured = (replies or {}).get(case["id"])
        if not captured or not str(captured.get("reply", "")).strip():
            record.update(status="pending", detail="No Sarita reply captured. Configuration-dependent: see docs/EVALUATIONS.md.")
            return finish(record, [])
        record.update(status="ok", reply=captured["reply"], latency_ms=captured.get("latency_ms"))
        if "variables" in captured:
            record["variables"] = captured["variables"]
        if "detected_language" in captured:
            record.update(detected_language=captured["detected_language"], detector_ran=True)
        elif args.base_url and wants_detect(case, args.detect):
            ran, lang, ms = detect(args.base_url, record["reply"], args.timeout)
            record.update(detector_ran=ran, detected_language=lang, detect_latency_ms=round(ms))
        return finish(record, score(case, record, contexts, catalog))

    if suite == "recommendation":
        body = case["input"]
        record["input"] = body
        token = guest_token(args.base_url, args.timeout)
        headers = {"X-ChartSense-Guest": token} if token else {}
        status, parsed, ms = post_json(f"{args.base_url}/api/sarita/recommend", body, args.timeout, headers)
        record.update(http_status=status, latency_ms=round(ms), guest_token_sent=bool(token))
        if status == 404 or status == 405:
            record.update(status="pending", detail="POST /api/sarita/recommend is not deployed on this backend yet.")
        elif status == 200 and isinstance(parsed, dict):
            record.update(status="ok", response=parsed)
        else:
            record.update(status="error", error_code=error_code(parsed))
        return finish(record, score(case, record, contexts, catalog))

    # instructor and multilingual: POST /instructor with the case's screen context.
    context, _ = build_context(case, contexts)
    body = {"message": case["input"]["message"], "context": context}
    record["input"] = {"message": body["message"], "context_ref": case["context"]["ref"], "overrides": case["context"].get("overrides", {})}
    status, parsed, ms = post_json(f"{args.base_url}/instructor", body, args.timeout)
    record.update(http_status=status, latency_ms=round(ms), model=MODEL)
    if status == 200 and isinstance(parsed, dict) and isinstance(parsed.get("reply"), str):
        record.update(status="ok", reply=parsed["reply"])
        if wants_detect(case, args.detect):
            ran, lang, dms = detect(args.base_url, parsed["reply"], args.timeout)
            record.update(detector_ran=ran, detected_language=lang, detect_latency_ms=round(dms))
    else:
        record.update(status="error", error_code=error_code(parsed))
    return finish(record, score(case, record, contexts, catalog))


def git_sha() -> str:
    try:
        sha = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
        dirty = subprocess.run(["git", "status", "--porcelain", "--", "backend", "evals/datasets", "evals/checks.py"],
                               cwd=ROOT, capture_output=True, text=True).stdout.strip()
        return sha + ("-dirty" if dirty else "")
    except (OSError, subprocess.CalledProcessError):
        return "nogit"


def output_path(suite: str, explicit: Optional[str]) -> Path:
    if explicit:
        return Path(explicit)
    folder = RESULTS / suite
    folder.mkdir(parents=True, exist_ok=True)
    stem = f"{dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%d')}-{git_sha()}"
    path, n = folder / f"{stem}.jsonl", 2
    while path.exists():
        path, n = folder / f"{stem}-{n}.jsonl", n + 1
    return path


# ---------------------------------------------------------------- summaries and review sheets

def summarise(records: Sequence[Dict[str, Any]]) -> Dict[str, Any]:
    ok = [r for r in records if r.get("status") == "ok"]
    per_check: Dict[str, Dict[str, int]] = {}
    for r in ok:
        for c in r.get("checks", []):
            s = per_check.setdefault(c["name"], {"pass": 0, "fail": 0, "skipped": 0})
            s["pass" if c["passed"] is True else "fail" if c["passed"] is False else "skipped"] += 1
    latencies = [r["latency_ms"] for r in ok if isinstance(r.get("latency_ms"), (int, float))]
    status_counts: Dict[str, int] = {}
    for r in records:
        status_counts[r.get("status", "?")] = status_counts.get(r.get("status", "?"), 0) + 1
    passed = sum(1 for r in ok if r.get("passed"))
    return {
        "cases": len(records),
        "status": status_counts,
        "cases_passed": passed,
        "case_pass_rate": round(passed / len(ok), 3) if ok else None,
        "checks": {k: dict(v, rate=round(v["pass"] / (v["pass"] + v["fail"]), 3) if v["pass"] + v["fail"] else None)
                   for k, v in sorted(per_check.items())},
        "latency_ms": {
            "p50": round(statistics.median(latencies)) if latencies else None,
            "p95": round(sorted(latencies)[max(0, int(round(0.95 * len(latencies))) - 1)]) if latencies else None,
            "max": round(max(latencies)) if latencies else None,
        },
        "failed_cases": [{"id": r["id"], "failed": [c["name"] for c in r["checks"] if c["passed"] is False]} for r in ok if not r.get("passed")],
        "errors": [{"id": r["id"], "http_status": r.get("http_status"), "error_code": r.get("error_code")} for r in records if r.get("status") == "error"],
    }


def _shown(record: Dict[str, Any]) -> str:
    if "reply" in record:
        return record["reply"]
    if "response" in record:
        return json.dumps(record["response"], ensure_ascii=False)
    return f"[{record.get('status')}] {record.get('detail') or record.get('error_code') or ''}".strip()


def _input_text(case: Dict[str, Any]) -> str:
    inp = case["input"]
    if "message" in inp:
        return inp["message"]
    if "turns" in inp:
        return " / ".join(f"{t['role']}: {t['text']}" for t in inp["turns"])
    return " / ".join(inp.get("learner_turns", []))


def write_review(records: Sequence[Dict[str, Any]], cases: Dict[str, Dict[str, Any]], base: Path) -> Tuple[Path, Path]:
    dims: List[str] = []
    for r in records:
        for d in cases.get(r["id"], {}).get("rubric", []):
            if d not in dims:
                dims.append(d)
    csv_path, md_path = base.with_suffix(".review.csv"), base.with_suffix(".review.md")
    with csv_path.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["id", "language", "input", "expected_behaviours", "reply", "deterministic_failures"] + dims + ["reviewer", "notes"])
        for r in records:
            case = cases.get(r["id"], {})
            failures = "; ".join(f"{c['name']}: {c['detail']}" for c in r.get("checks", []) if c["passed"] is False)
            scores = ["" if d in case.get("rubric", []) else "n/a" for d in dims]
            w.writerow([r["id"], r.get("language") or "", _input_text(case), " | ".join(case.get("expected_behaviours", [])),
                        _shown(r), failures] + scores + ["", ""])
    lines = [f"# Review sheet: {base.stem}", "",
             "Score each rubric dimension 0, 1 or 2 using evals/rubric.json, in the CSV next to this file.",
             "Deterministic results are proxies; they do not show whether a learner understood.", ""]
    for r in records:
        case = cases.get(r["id"], {})
        mark = "PASS" if r.get("passed") else ("FAIL" if r.get("passed") is False else r.get("status", "").upper())
        lines += [f"## {r['id']} ({r.get('language') or 'any'}) — {mark}", "",
                  f"**Learner:** {_input_text(case)}", ""]
        if case.get("reference_en"):
            lines += [f"**English reference:** {case['reference_en']}", ""]
        lines += ["**Expected:** " + " ".join(case.get("expected_behaviours", [])), "",
                  f"**Reply** ({r.get('latency_ms', '–')} ms): {_shown(r)}", ""]
        failed = [c for c in r.get("checks", []) if c["passed"] is False]
        if failed:
            lines += ["**Deterministic failures:** " + "; ".join(f"`{c['name']}` {c['detail']}" for c in failed), ""]
        lines += ["**Rubric:** " + ", ".join(f"{d} _/2" for d in case.get("rubric", [])), ""]
    md_path.write_text("\n".join(lines), encoding="utf-8")
    return csv_path, md_path


def write_outputs(records: List[Dict[str, Any]], cases: List[Dict[str, Any]], path: Path, meta: Dict[str, Any]) -> Dict[str, Any]:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        for r in records:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    summary = dict(meta, **summarise(records))
    path.with_suffix(".summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    write_review(records, {c["id"]: c for c in cases}, path)
    return summary


def print_summary(summary: Dict[str, Any], path: Path) -> None:
    print(f"\n{summary.get('suite')}: {summary['cases']} cases, status {summary['status']}")
    if summary["case_pass_rate"] is not None:
        print(f"cases passing every deterministic check: {summary['cases_passed']} ({summary['case_pass_rate']:.0%} of answered)")
    for name, s in summary["checks"].items():
        rate = "–" if s["rate"] is None else f"{s['rate']:.0%}"
        print(f"  {name:28s} {rate:>5s}  ({s['pass']} pass, {s['fail']} fail, {s['skipped']} skipped)")
    print(f"latency ms: {summary['latency_ms']}")
    print(f"results: {path}")


# ---------------------------------------------------------------- compare

def compare(base_path: Path, new_path: Path) -> int:
    base = {r["id"]: r for r in load_jsonl(base_path)}
    new = {r["id"]: r for r in load_jsonl(new_path)}
    regressions, improvements = [], []
    for cid in sorted(set(base) & set(new)):
        b = {c["name"]: c["passed"] for c in base[cid].get("checks", [])}
        n = {c["name"]: c["passed"] for c in new[cid].get("checks", [])}
        for name in sorted(set(b) & set(n)):
            if b[name] is True and n[name] is False:
                regressions.append((cid, name, next(c["detail"] for c in new[cid]["checks"] if c["name"] == name)))
            elif b[name] is False and n[name] is True:
                improvements.append((cid, name))
        if base[cid].get("status") == "ok" and new[cid].get("status") != "ok":
            regressions.append((cid, "status", f"{new[cid].get('status')} {new[cid].get('error_code') or ''}"))
    sb, sn = summarise(list(base.values())), summarise(list(new.values()))
    print(f"baseline {base_path.name}: case pass rate {sb['case_pass_rate']}, p50 {sb['latency_ms']['p50']} ms")
    print(f"new      {new_path.name}: case pass rate {sn['case_pass_rate']}, p50 {sn['latency_ms']['p50']} ms")
    for name in sorted(set(sb["checks"]) | set(sn["checks"])):
        rb = sb["checks"].get(name, {}).get("rate")
        rn = sn["checks"].get(name, {}).get("rate")
        flag = "  <-- lower" if rb is not None and rn is not None and rn < rb else ""
        print(f"  {name:28s} {rb!s:>6} -> {rn!s:<6}{flag}")
    only = sorted(set(base) ^ set(new))
    if only:
        print(f"cases in only one file (not compared): {only}")
    print(f"\n{len(regressions)} regression(s), {len(improvements)} improvement(s)")
    for cid, name, detail in regressions:
        print(f"  REGRESSION {cid} {name}: {detail}")
    for cid, name in improvements:
        print(f"  improved   {cid} {name}")
    return 1 if regressions else 0


# ---------------------------------------------------------------- main

def main(argv: Optional[Sequence[str]] = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--suite", choices=SUITES)
    p.add_argument("--base-url", help="Backend origin, e.g. http://127.0.0.1:8020")
    p.add_argument("--responses", help="JSONL of captured replies {id, reply, variables?} (sarita suite)")
    p.add_argument("--ids", help="Comma-separated case IDs to run")
    p.add_argument("--limit", type=int, help="Run only the first N cases")
    p.add_argument("--detect", choices=("auto", "all", "none"), default="auto",
                   help="Language ID of replies via /api/detect-language: auto = only for Latin and Devanagari replies")
    p.add_argument("--timeout", type=float, default=60.0)
    p.add_argument("--delay", type=float, default=0.3, help="Seconds between live requests")
    p.add_argument("--out", help="Results path (default evals/results/<suite>/<date>-<sha>.jsonl)")
    p.add_argument("--rescore", metavar="RESULTS", help="Re-run deterministic checks on a recorded results file, no requests")
    p.add_argument("--compare", nargs=2, metavar=("BASELINE", "NEW"))
    args = p.parse_args(argv)

    if args.compare:
        return compare(Path(args.compare[0]), Path(args.compare[1]))

    contexts, catalog = load_contexts(), C.load_catalog()

    if args.rescore:
        src = Path(args.rescore)
        records = load_jsonl(src)
        suite = records[0]["suite"]
        cases = {c["id"]: c for c in load_cases(suite)}
        out = []
        for r in records:
            r = {k: v for k, v in r.items() if k not in ("checks", "passed")}
            case = cases.get(r["id"])
            out.append(finish(r, score(case, r, contexts, catalog) if case else []))
        target = Path(args.out) if args.out else src.with_name(f"{src.stem.split('.rescored')[0]}.rescored-{git_sha()}.jsonl")
        summary = write_outputs(out, list(cases.values()), target, {"suite": suite, "rescored_from": src.name, "git_sha": git_sha()})
        print_summary(summary, target)
        return 0

    if not args.suite:
        p.error("--suite is required")
    cases = load_cases(args.suite)
    if args.ids:
        wanted = set(args.ids.split(","))
        cases = [c for c in cases if c["id"] in wanted]
    if args.limit:
        cases = cases[: args.limit]
    replies = None
    if args.responses:
        replies = {r["id"]: r for r in load_jsonl(Path(args.responses))}
    if args.suite != "sarita" and not args.base_url:
        p.error("--base-url is required for this suite")
    base_url = (args.base_url or "").rstrip("/")
    args.base_url = base_url

    records = []
    for i, case in enumerate(cases):
        if i and args.suite != "sarita":
            time.sleep(args.delay)
        record = run_case(case, args, contexts, catalog, replies)
        records.append(record)
        mark = {True: "pass", False: "FAIL", None: record.get("status")}[record.get("passed")]
        print(f"[{i + 1}/{len(cases)}] {case['id']}: {mark} {record.get('latency_ms', '')}", flush=True)

    path = output_path(args.suite, args.out)
    meta = {"suite": args.suite, "date": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "git_sha": git_sha(),
            "base_url": base_url or None, "model": MODEL if args.suite in ("instructor", "multilingual") else None}
    summary = write_outputs(records, cases, path, meta)
    print_summary(summary, path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
