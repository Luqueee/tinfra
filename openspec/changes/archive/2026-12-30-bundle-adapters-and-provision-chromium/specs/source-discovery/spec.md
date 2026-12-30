# Specification Delta

## ADDED Requirements

### Requirement: Provision browsers only after observation consent

The proposed live observation flow SHALL disclose when it may download the selected Chromium revision on first use and SHALL NOT begin provisioning until the existing live observation consent is granted. Static discovery and offline drift checks SHALL NOT provision a browser. If provisioning fails or is cancelled after starting a service, the existing service and browser teardown guarantees SHALL still apply.

#### Scenario: Consent is declined or unavailable

- **WHEN** a CLI live observation would need to provision Chromium and the user declines or cannot grant the existing required consent
- **THEN** Tinfra starts no application or browser and downloads no browser binary

#### Scenario: Provisioning fails after consent

- **WHEN** an authorized first-use browser download fails or is cancelled
- **THEN** Tinfra reports the failure and releases the resources it already acquired
