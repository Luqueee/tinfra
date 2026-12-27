---
'tinfra': patch
---

On Bun before 1.5.0, a Playwright browser launched after another one could hang on launch, on a new page or on `close()` until the test timed out. The driver now collects earlier pipes before it starts the browser. Upgrading Bun to 1.5.0 or later removes the underlying fault.
