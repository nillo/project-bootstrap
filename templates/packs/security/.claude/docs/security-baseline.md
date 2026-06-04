# Security Baseline

Use this baseline for security-sensitive changes:

- Treat authentication, authorization, secrets, payment, dependency, deployment, and data-retention changes as security-sensitive.
- Prefer framework and platform security primitives over custom checks.
- Keep credentials out of committed files, generated docs, test snapshots, and logs.
- Run the project's dependency audit command when dependency changes affect production code.
