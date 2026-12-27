## ADDED Requirements

### Requirement: Compile TypeSpec documents of an OpenAPI source

The OpenAPI importer SHALL compile a `.tsp` file with the `@typespec/compiler` and `@typespec/openapi3` that the file resolves, without downloading them, and import the resulting OpenAPI 3.1 document without writing it. The file MUST describe one service without versions. A source with a `.tsp` file SHALL NOT use the discovery cache.

Compiling runs the libraries the project imports, which are trusted like its configuration.

#### Scenario: Generate from TypeSpec

- **WHEN** `source.files` names a `.tsp` file and the project has the compiler installed
- **THEN** `tinfra generate` writes the contract of the compiled document, resolving its relative `$ref` next to the `.tsp` file

#### Scenario: File that does not compile

- **WHEN** compiling reports an error
- **THEN** generation fails with the compiler diagnostics

#### Scenario: Compiler not installed

- **WHEN** the file cannot resolve `@typespec/compiler` or `@typespec/openapi3`
- **THEN** generation fails naming the missing package

#### Scenario: A compiled input changes

- **WHEN** an imported `.tsp` file or the installed compiler changes after generation
- **THEN** the next check compiles again and reports the stale contract

#### Scenario: Cancelled or endless compilation

- **WHEN** generation is aborted, or compiling takes more than 60 seconds
- **THEN** the compiler process is killed and generation fails with the abort reason or a time limit message
