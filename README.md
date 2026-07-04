# Cognitive Fingerprint

Passive behavioral monitoring for early cognitive-change signals.

Cognitive Fingerprint is a hackathon-stage product concept for a privacy-first desktop app that learns a person's normal typing, mouse, writing, and usage patterns, then flags sustained drift from that person's own baseline. It is explicitly non-diagnostic: the product surfaces an early signal that may be worth a human conversation or check-up.

## Status

This repository is currently being bootstrapped from the design documents:

- `cognitive-fingerprint-design-doc.md`
- `cognitive-fingerprint-architecture-hackathon.md`

Implementation code has not landed yet. The intended MVP is an Electron desktop app plus a Python/FastAPI API, with synthetic longitudinal data for the demo and a real local capture prototype.

## Quick Start

There are no install or test commands yet because package scaffolds have not been added. Start with the documentation map below, then follow the subproject `README.md` files once implementation begins.

## Project Layout

```text
.
  README.md                         Human quick start
  CLAUDE.md                         Primary agent implementation guide
  AGENTS.md                         Condensed agent rules and review checklist
  ARCHITECTURE.md                   Stable system architecture
  cognitive-fingerprint-*.md        Original design and hackathon architecture notes
  desktop/                          Planned Electron desktop app
  api/                              Planned FastAPI service
  docs/                             Source-of-truth project documentation
  tasks/                            Working plans, handovers, and implementation notes
```

## Documentation Map

- `CLAUDE.md` is the first file for implementation agents to read.
- `AGENTS.md` is the condensed guardrail and review checklist.
- `ARCHITECTURE.md` describes the durable system shape and trust boundaries.
- `docs/README.md` indexes source-of-truth docs and drift-control rules.
- `docs/DATA_GOVERNANCE.md` owns privacy, consent, storage, logging, and data-boundary rules.
- `docs/CONFIGURATION.md` owns runtime configuration once code is added.

## Core Invariants

- This is an early-signal wellness product, not a diagnostic or clinical classifier.
- Detection is per-person drift from baseline, not population scoring.
- Raw keystrokes, mouse coordinates, and text do not leave the user's device.
- Only anonymous numeric feature vectors and alert events may cross to the cloud.
- Absence of usage is missing data, not evidence of decline.
- Family alerts are opt-in, confidence-gated, and should avoid alarming language.

## License / Ownership

TBD.
