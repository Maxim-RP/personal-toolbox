# Repository instructions

- Read this file before editing. Check the relevant requirements in [Architecture](ARCHITECTURE.md), [Design](DESIGN.md), and [Security](SECURITY.md). Confirm the current milestone in the [README](README.md).
- Keep changes focused on the request. Reuse existing utilities, shared components, and browser APIs. For a new utility, add its catalog entry through the utility registry described in [Architecture](ARCHITECTURE.md).
- Maintain zero runtime and development dependencies unless the owner explicitly approves an exception. Get explicit owner approval for changes to fundamental architecture, security policies, shared component contracts, or deployment infrastructure. Record significant architecture decisions and their rationale in [Architecture](ARCHITECTURE.md).
- Use synthetic development and test data. Keep personal data, credentials, and secrets out of the repository. Follow the data-handling rules in [Security](SECURITY.md).
- Add or update relevant regression tests when implementing functionality. Run `node --test` from the repository root and perform relevant browser regression checks with the tools available in the environment. Use the [testing guide](tests/README.md) to check affected behavior, mobile layouts, accessibility, offline use, and privacy.
- Report actual test results, failures, and coverage limitations. Claim physical-device compatibility only after verifying it on the device.
- Merge or deploy automatically only through an established, owner-approved workflow.
