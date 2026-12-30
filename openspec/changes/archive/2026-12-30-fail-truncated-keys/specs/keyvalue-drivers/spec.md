## ADDED Requirements

### Requirement: List keys without silently cutting the result

The client's `keys(pattern?, { limit?, partial? })` SHALL return every key that matches when there are at most `limit` of them (1000 by default). When more match, it SHALL fail with an error coded `keys_truncated` unless `partial` is `true`, in which case it SHALL return the first `limit` keys. It SHALL reject a `limit` that is not a whole number of at least 1 and a `partial` that is not a boolean before the driver is called.

#### Scenario: More keys match than the limit

- **WHEN** a caller lists a pattern with three matches and `limit: 2`
- **THEN** the call fails with code `keys_truncated`

#### Scenario: The caller accepts a partial result

- **WHEN** the same call passes `partial: true`
- **THEN** it returns two keys

#### Scenario: Exactly the limit

- **WHEN** the pattern has exactly `limit` matches
- **THEN** all of them are returned and nothing fails
