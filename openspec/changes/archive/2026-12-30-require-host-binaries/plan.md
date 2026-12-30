# Declare the host executables a service needs

A service that spawns a helper which is not installed fails far from the cause: in the motivating case every download was silently discarded because `mp3val` was not on `PATH`. A service declares what it needs, and Tinfra says so before starting anything.

## Phase 1 — Declare and check before starting

- [x] `service({ requires: [{ bin, hint? }] })`: carried by `Resource.missing`, resolved with the `PATH` the service gets (its literal `env.PATH`, else the process one), node APIs only, `PATHEXT` on Windows.
- [x] Check in `acquire`, before any resource of the session starts, and report every missing executable at once as a `TinfraError` with code `missing_binary`.
- [x] Limit: a `PATH` computed from other resources (a `ref` or template) is unknown before they start, so the process `PATH` is used instead; there is no second evaluation phase.

## Phase 2 — `tinfra doctor`

- [x] `Tinfra.missingBinaries(names?)` inspects the declared executables of the selected bindings (and what they need) without starting anything, like `webBinding`; `doctorProjects` and `tinfra doctor [--only=<binding>,...]` print one line per missing executable and exit 1, or 0 when none is missing.
- [x] Public surface (needs maintainer approval for the API report): `ServiceOptions.requires`, `Requirement` and `Resource.missing`; `TinfraInspection.missingBinaries` and `MissingBinary`; `doctorProjects`/`DoctorOptions`; the `tinfra doctor` command. The inspection method and the operation exist only because the CLI needs a start-free check.
- [x] Document it in the CLI README and reference; test found, missing, several, custom `PATH`, nothing started and the CLI exit codes.

## Open questions

- Should `job` accept `requires` too?
