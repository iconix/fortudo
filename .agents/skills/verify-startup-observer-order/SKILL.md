---
name: verify-startup-observer-order
description: Replay browser download order when changing the startup fallback scripts, defer attributes, boot entry point or route fixture.
---

# Startup failure before the observer loads

A browser can pass the fallback test simply by caching the observer or delivering it first. Use the worktree's own server and the fixture's blocked service worker. Hold the real observer response, fail the app or its dependency, then release the observer. Also deliver the observer first as a control. Check the visible failure shell, reload link and saved local data.

Start in a disposable checkout of `c6af083` (#154) with the project's locked Python dependencies and Chromium installed. Keep the browser fixture constant and swap only the page:

```bash
s=tests/e2e/test_startup_fallback.py
git restore --source=0540612 --worktree -- public/index.html
uv run --locked pytest "$s" -q -k 'early or late'
git restore --worktree -- public/index.html
uv run --locked pytest "$s" -q -k 'early or late'
```

The #169 page passes both early controls and fails both late cases with the loading message still visible. All four pass on #154. When route filenames or script tags move, confirm the held request and the injected failure still match the new URLs. Use the whole file for observer-unavailable and initialization-error coverage.
