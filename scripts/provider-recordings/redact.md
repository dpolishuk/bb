# Recording redactor

`redact.mjs` prepares provider-bridge recordings so they can be committed. The script header stays the original usage note. This file describes the behavior that note does not.

- Environment maps are rewritten in full. `GROK_ACTIVE_AGENT_MESSAGES=1` is kept. The record-directory variable is dropped. `authMethods` is not treated as a secret field.
- Free-form user content is replaced. Long strings are trimmed on Unicode character boundaries.
- Output is written to a staging directory and published only after every file passes the survivor sweep. Malformed input or a surviving secret leaves the previous output directory in place.
