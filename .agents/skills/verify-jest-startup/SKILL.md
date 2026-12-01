---
name: verify-jest-startup
description: Reproduce cold, concurrent Jest startup timeouts when changing app imports, the shared boot fixture, or its readiness signal.
---

# Jest startup under contention

Warm transforms or a single process can hide the five-second timeout. Keep the normal Jest deadline. Run four independent Jest processes with cold transforms and coverage on the same two logical CPUs. Each needs its own coverage directory. The helper starts them together, retains each worker's log and reports all four exit codes.

Keep an absolute path to this skill's `scripts/cold_start.py` outside the disposable replay checkout. From that checkout, with npm dependencies installed and Node on PATH, run `python /path/to/cold_start.py` at `7a9a7c7`, then at `0540612` (#169), on the same Windows or Linux host. Inspect each log for the first app-test timeout and the subsequent extra initialization. A process launch error or missing test is an invalid comparison. Wall time depends on the machine.

At the fixed revision also run:

```bash
npm test -- --runInBand __tests__/app.test.js -t 'startup stays pending'
```

The storage promise remains held while the fake clock advances past the original 50 ms fixture sleep. Boot must stay pending and mount exactly once after release. This distinguishes readiness from timing noise. When changing test names or fixture entry points, verify both cold-start assertions actually ran in each worker. Historical #169 recorded four failing workers on main and four passing workers after moving the expensive import to suite loading and awaiting real startup.
