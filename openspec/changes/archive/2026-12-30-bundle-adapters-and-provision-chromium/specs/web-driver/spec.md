# Specification Delta

## MODIFIED Requirements

### Requirement: Keep browsers out of the minimal path

The proposed library SHALL ship the JavaScript browser SDKs as dependencies but load only the SDK for the selected driver at launch. Installing or importing Tinfra, importing `tinfra/web`, creating a driver value or running an unrelated capability SHALL NOT download a browser or start a process.

#### Scenario: Cold import

- **WHEN** a consumer imports `tinfra` or `tinfra/web` and defines a browser driver without launching it
- **THEN** no browser SDK is executed, no browser files are downloaded and no browser process is started

### Requirement: Provide a Playwright driver value

The proposed library SHALL provide a Playwright driver implementing the existing `WebDriver` port with native pages exposed as `unknown`. It SHALL resolve its packaged SDK without a separate user install. The default Chromium launch SHALL follow the browser provisioning requirement. Explicit non-Chromium selections supported by Playwright retain their existing installed-browser behavior and SHALL NOT silently fall back to Chromium.

#### Scenario: Drive an installed browser

- **WHEN** a caller launches the Playwright driver and a compatible browser is already installed
- **THEN** it receives a browser whose contexts and pages implement the existing port

#### Scenario: Browser is absent

- **WHEN** the default Chromium browser is absent
- **THEN** the driver provisions a compatible revision under the launch contract

#### Scenario: Peer is absent

- **WHEN** the packaged Playwright SDK cannot be loaded despite being an installed dependency
- **THEN** launch reports the broken Tinfra installation rather than asking the caller to manage a separate peer

#### Scenario: A requested non-Chromium browser is absent

- **WHEN** a caller explicitly requests Firefox or WebKit and the selected browser is not available
- **THEN** launch reports that prerequisite without downloading Chromium or switching browser types

### Requirement: Provide a second engine for the shared browser port

The proposed library SHALL provide a Puppeteer driver implementing the same `WebDriver` contract as the Playwright driver. Native pages SHALL remain `unknown`. Puppeteer SHALL resolve its packaged SDK only on launch. A default Chromium launch SHALL follow the browser provisioning requirement.

#### Scenario: Both engines serve the same consumer

- **WHEN** a caller supplies either driver to the same portable browser workflow
- **THEN** the workflow uses the same port for navigation, locators, observations and disposal without engine-specific code

#### Scenario: An unsupported browser is requested

- **WHEN** a caller requests Firefox, WebKit or another browser family the selected Puppeteer driver does not support
- **THEN** the driver rejects the request explicitly rather than selecting Chromium

#### Scenario: Puppeteer is asked for an unsupported browser

- **WHEN** a caller requests Firefox or WebKit from the Puppeteer driver
- **THEN** the driver rejects the request without fetching a browser

#### Scenario: Puppeteer prerequisites are absent

- **WHEN** the default Chromium browser is absent or the packaged Puppeteer SDK cannot be resolved
- **THEN** it provisions Chromium if the installation is intact, or reports an actionable Tinfra installation error if the SDK is missing

## ADDED Requirements

### Requirement: Provision a compatible Chromium at launch

The proposed Chromium drivers SHALL prefer an explicit executable, then a compatible local or cached browser, then fetch the vendor revision pinned for the selected SDK and platform. Provisioning SHALL occur only at launch, obey cancellation and the launch deadline, run without elevated privileges, and exclude incomplete downloads from the cache.

#### Scenario: First launch on a clean supported machine

- **WHEN** a caller launches default Chromium and no compatible executable or cached revision exists
- **THEN** Tinfra obtains the pinned revision without an extra install command and launches it

#### Scenario: Warm launch or explicit executable without network

- **WHEN** a compatible explicit executable or a complete compatible cached revision is present
- **THEN** launch uses it without contacting the download source

#### Scenario: Invalid explicit executable

- **WHEN** a configured executable cannot be used
- **THEN** launch reports the bad path without downloading a replacement

#### Scenario: Unavailable browser or platform

- **WHEN** a pinned revision cannot be installed because the network is unavailable, the platform is unsupported or required OS libraries are missing
- **THEN** launch reports the affected browser, prerequisite and recovery path without modifying the operating system

#### Scenario: Interrupted or concurrent provisioning

- **WHEN** a download is cancelled, fails, or several sessions ask for the same revision simultaneously
- **THEN** no session executes a partial download, and a later launch can use a complete compatible revision or provision it again
