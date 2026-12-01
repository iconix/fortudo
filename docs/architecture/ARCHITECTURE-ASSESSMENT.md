# Architecture assessment before Activities

The coordinator review at [#52](https://github.com/iconix/fortudo/pull/52) assessed task orchestration before Activities shipped. Its lasting design decision was to let handlers report successful mutations through named coordinator events, leaving the manager responsible for task state. The Activities implementation subsequently adopted that boundary.

For the implemented domains, entry points and room workflows, use the [production subsystem map](PRODUCTION-SUBSYSTEMS.md). The March implementation plans refer to this path; the [original assessment](https://github.com/iconix/fortudo/blob/7a9a7c7/docs/architecture/ARCHITECTURE-ASSESSMENT.md) preserves the contemporary tradeoffs and proposed follow-ups.
