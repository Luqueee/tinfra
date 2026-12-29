# Proposed 1.0 delta: key-value binding ([D02, pending P03](../../plan.md), ADR 0013)

## ADDED Requirements

### Requirement: Obtain the key-value client from the resource capability

An owned key-value declaration in the proposed API SHALL make its typed client available without `bind(..., { store: true })`. The client SHALL open its data connection on demand, separate from infrastructure readiness. Server choice SHALL NOT change the generic binding signature or imply a capability the driver does not implement.

#### Scenario: Use only an endpoint

- **WHEN** a service uses the URL of a Redis, Valkey or Dragonfly binding without a test invoking the store client
- **THEN** the reference resolves and no unused client connection is opened for the test

#### Scenario: Use the store in a private scope

- **WHEN** a test invokes a supported operation on its fresh store
- **THEN** the client uses that instance, closes its connection before the instance and is not inherited by a borrowed replacement
