# Proposed 1.0 delta: incremental host loss ([D04](../../plan.md), TINFRA-SPECIFICATION §§7, 11)

## ADDED Requirements

### Requirement: Lose an incremental host without adopting its resources

A managed worker SHALL NOT silently create a replacement session, use a stale ready entry or wait indefinitely after its run host has disappeared. Host death SHALL preserve the existing recovery guarantees of each supported provider. Cleanup SHALL respect actual ownership, process identity and the independent lifetime of other runs.

#### Scenario: Host disappears during acquisition

- **WHEN** the host dies abruptly while a worker is awaiting a resource
- **THEN** the request fails within its bound with a host-loss diagnostic, remaining local scopes unwind where the worker survives, and no new host implicitly replays the operation

#### Scenario: Host disappears after readiness

- **WHEN** a managed run with Docker and a POSIX service loses its host after an incremental acquisition
- **THEN** the enabled reaper and process-group protections still cover the owned instances added after startup; a subsequent sweep uses the existing owner checks and leaves borrowed, foreign, live and ambiguously owned resources alone

#### Scenario: Recovery cannot be confirmed

- **WHEN** a provider cannot confirm removal or ownership after a crash
- **THEN** recovery does not report successful release without evidence or attempt destructive cleanup by name alone
