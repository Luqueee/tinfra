## MODIFIED Requirements

### Requirement: Provide a Nestlet runtime

`@tinfra/workspaces` SHALL export `nestlet(source)`, a runtime that delegates host ownership, protocol and machine lifecycle to `nestlet`, one machine with NAT and a forwarded port per workspace. The `nestlet` package SHALL be an optional peer loaded only when a workspace starts; a missing package SHALL fail with an actionable message. The runtime SHALL NOT fall back to Docker or a local process.

#### Scenario: Client is not installed

- **WHEN** a Nestlet workspace is acquired without `nestlet`
- **THEN** acquisition fails naming the missing optional dependency

#### Scenario: Describe the host with a JSON file

- **WHEN** `nestlet` receives the path of a JSON file with the host's `executable`, `assets`, `backend`, `images` and `system`
- **THEN** the file is read when the first workspace starts, not when the project loads, and a file that is not a host description fails with its path

#### Scenario: Host lacks a capability

- **WHEN** a workspace is acquired on a host that does not offer `nat` or `tcp_forward`
- **THEN** acquisition fails with a `NestletCapabilityError` naming the missing capability, and no machine is started
