# Specification Delta

## ADDED Requirements

### Requirement: Keep the reaper registered after startup

This proposed change SHALL limit the reaper startup deadline to registration. Once acknowledged, the registration connection SHALL remain open for the owning process lifetime unless the connection itself fails. Losing that connection SHALL NOT cause an unhandled socket exception in Tinfra.

#### Scenario: An active session outlasts startup

- **WHEN** the reaper acknowledges registration and the startup deadline then expires while the owner is alive
- **THEN** the registration remains open and the startup deadline does not remove the owner's containers

#### Scenario: The owner terminates

- **WHEN** the owner terminates after successful registration
- **THEN** the connection closes and the existing crash cleanup guarantee remains in force
