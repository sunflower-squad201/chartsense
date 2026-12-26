# Sarita source material (slot)

The owner will share Sarita's deployed system prompt, voice configuration and knowledge-base sources.
When they arrive, put them here, as reviewed text (no call recordings or transcripts):

- `system_prompt.txt`: the prompt as deployed on the Sarvam agent `Trading-Bud-4013cd7f-1a6b`, with the date it was copied.
- `knowledge_sources.md`: a list of the knowledge-base documents (title, what it covers, date). Copy content only if it contains no personal data.
- `output_variables.md`: the variable names and permitted values actually configured (compare with docs/M2_CONTRACTS.md section 3).

Then revisit `../cases.jsonl`: each case's `expected_behaviours` was written from the contract, not from Sarita's prompt,
and may need adjusting where the prompt intentionally differs (for example greeting wording or briefing order).

Sarita voice supports 12 languages (Agent 2's live finding, PR #2): English, Hindi, Bengali, Gujarati, Kannada,
Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu and Assamese. Cases in this suite stay inside that set
(a unit test enforces it); the text `multilingual/` suite may cover more.
