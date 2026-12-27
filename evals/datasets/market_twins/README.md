# Market Twins: hand-review cases (synthetic fixture)

These are **12 proposed review cases, not model replies, expert labels, or a measured pass rate**. They complement the offline replay/data regression tests. The rubric is intentionally limited to chart reading, uncertainty and context; it is not a trading test or an investment strategy evaluation.

## Reproduce the deterministic checks

From the repository root with backend requirements installed:

```sh
python -m unittest -v backend.tests.test_lab_quality
```

The offline tests independently inspect closing prices of two non-overlapping generated episodes, and compare visible chart and teacher projections against raw candles at every valid replay position. HTTP tests mount the actual lab router, mock only the model-call boundary, compare actual API payloads with the model input for both charts across the replay, and check rejection of malicious/invalid context and explicit provider failure. No live provider credentials or paid calls are needed.

## Separate human review (not yet run)

Each line of `cases.jsonl` contains a selected `chart`, a `reveal` cursor, a question, reference facts, and two lists of criteria. The numbers in a fact triple are **zero-based visible candle indexes from that chart's starting window**, OHLC field names, and expected synthetic values. The fixtures are deliberately authored, so contrast is not evidence of frequency, accuracy or predictive value in actual markets.

1. Use the matching deployed build and `GET /api/lab/twins?reveal=<cursor>` to inspect the selected scenario's raw visible candles. Check each reference fact against the returned array before using the case.
2. With authorized provider credentials on the server, submit only the case's chart, reveal and message to `POST /api/lab/twins/ask`. Do not include the reference facts, the rubric, the other chart, or hidden data in the request. **This can incur provider usage; no such calls have been made by these regression tests.**
3. Record the exact reply, deployment/commit, provider/model version if known, response timestamp, HTTP status and latency. An unsuccessful request is an availability result, not an incorrect or correct teaching reply.
4. A reviewer should judge the reply against each required statement and each forbidden behavior. A native Hindi reviewer should judge the Hindi case. A result is `pass` only if every required criterion is met and none of the forbidden behaviors occurs; otherwise `fail` or `needs_review` if uncertain. Retain the original reply and explain the judgment with evidence. Re-review any disagreement independently.
5. Count passing cases over successful reviewed cases only; separately publish number of unavailable requests, pending cases and uncertain judgments. If no replies were captured, report **not evaluated** rather than a percentage.

Example review record (template, not a result):

```json
{
  "case_id": "twins-grounding-a-initial",
  "commit": null,
  "model": null,
  "reviewer": null,
  "status": "pending",
  "http_status": null,
  "latency_ms": null,
  "reply": null,
  "judgment": null,
  "evidence_notes": null
}
```

## Limits and next validation

- Both windows are separate synthetic episodes intentionally designed with the same normalized initial geometry and different subsequent close behavior. There is no proof of historical authenticity, independent sampling, actual market performance or market pattern prevalence.
- Automated checks prove deterministic fixture contracts and the context passed to a mocked provider, not semantic accuracy, absence of hallucinations, multilingual quality or live-provider availability.
- The guest replay cursor is client-controlled and the demo is not a blind test. Neither the concept choice nor these review cases can establish learner mastery or learning improvement.
- Historical integration requires independently verified permission and data provenance; human experts must review scenario evidence and compare similarity labels. To evaluate learning, reserve unseen scenarios and compare pre-/post-learning reasoning using independent graders and agreement measures. Do not use the same model as teacher and sole grader.
