# Backend

`experiment.py` makes the independent provider call. `app.py` defines the local API, including `POST /instructor`, which accepts an optional description of the learner's visible chart. `sarvam_provider.py` holds the instructor prompt and calls Sarvam's `sarvam-105b-conversations` model on the server, and `tests/` exercises the application with an in-memory provider transport.

Follow the [Milestone 01 setup](../docs/milestone-01.md) from the repository root for run and test commands.
