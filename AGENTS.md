# Repository instructions

Toolbox is a privacy-first collection of personal and developer utilities that may process confidential personal and corporate customer data. Privacy, correctness, reliability, and maintainability take precedence over minimizing the number of dependencies.

- Read this file before editing. Check the relevant requirements in [Architecture](ARCHITECTURE.md), [Design](DESIGN.md), and [Security](SECURITY.md). Confirm the current milestone in the [README](README.md).
- Keep changes focused on the request. Reuse existing utilities, shared components, and browser APIs. For a new utility, add its catalog entry through the utility registry described in [Architecture](ARCHITECTURE.md).
- Get explicit owner approval before introducing or upgrading any runtime or development dependency. Follow the [dependency policy](ARCHITECTURE.md#dependency-policy). Get explicit owner approval for changes to fundamental architecture, security policies, shared component contracts, or deployment infrastructure. Record significant architecture decisions and their rationale in [Architecture](ARCHITECTURE.md).
- Treat all user inputs as potentially confidential customer data. Follow the [data-handling and development requirements](SECURITY.md) and apply the [privacy verification requirements](SECURITY.md#verification) to new utilities and relevant changes.
- Include new utilities and their required local resources in the offline inventory. Keep the release version and generated worker consistent when production files change. Follow the [offline release instructions](ARCHITECTURE.md#maintain-an-offline-release).
- Add or update relevant regression tests when implementing functionality. Run `node --test` from the repository root and perform relevant offline, update, and other browser regression checks with the tools available in the environment. Use the [testing guide](tests/README.md) to check affected behavior, mobile layouts, accessibility, and privacy.
- Report actual test results, failures, and coverage limitations. Claim physical-device compatibility only after verifying it on the device.
- Merge or deploy automatically only through an established, owner-approved workflow.
