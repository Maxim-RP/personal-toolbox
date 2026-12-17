# Security and privacy

## On-device processing

Treat all user inputs as potentially confidential customer data. Process them entirely in the browser on the device. Keep user content, including generated results, out of network requests, URLs, error reports, telemetry, and application caches. The app may request its own static assets. Prohibit analytics, advertising, tracking, telemetry, external CDNs, external fonts, and external runtime services. Utilities must work without authentication.

Treat selected files, imported data, and filenames as untrusted input. Validate inputs for the utility's supported formats, handle malformed input safely, and render user-provided strings as text. Keep temporary content in memory where practical and release temporary resources such as object URLs when finished.

## Local storage and backups

Keep user content out of persistent storage unless persistence is explicitly required and approved by the owner. Persist data only when the utility needs it. Use browser-native storage such as local storage for small preferences or IndexedDB for structured records and blobs. Scope stored data to the owning utility so its operations cannot accidentally overwrite another utility's records.

Utilities that store important user data must provide export, import, and deletion. Validate imports before applying them and make their effect on existing records clear. Deletion must remove the utility's persisted copies within the app. Explain that browser storage can be cleared or evicted and that recovery depends on a backup the user has exported.

## Deployment safeguards

Preserve the restrictive Content Security Policy on hosts that support it. Use same-origin sources for application resources, disallow inline scripts and dynamic code evaluation, block object embeds, and restrict framing where response headers are available. Allow specific local URL schemes only for features that need them, such as blob URLs for an image preview. Keep any application network access limited to static assets even when the policy permits same-origin connections. Preserve complete offline functionality after initial setup.

GitHub Pages does not offer general-purpose custom response headers. Personal Toolbox uses an HTML meta CSP. Response-header policies such as CSP `frame-ancestors` have no equivalent enforcement through this meta tag. The Pages deployment has no framing restriction supplied by the app.

`/personal-toolbox/` shares the `https://maxim-rp.github.io` origin with other projects hosted there. Project paths, cache prefixes, local storage keys, and database names prevent accidental collisions. Origin-level browser storage can be accessed by other scripts on that origin. Consider a separate origin before adding a utility that persists sensitive data.

The service worker handles GET requests for expected same-origin app assets. It verifies release responses before caching and does not store user files, user-generated content, Blob URLs, or generated downloads. Utility-owned storage remains separate from the application's asset cache.

## Development data

Treat the repository, development history, and published files as public. Use fictional data for development and testing. Never include real customer data in development prompts, fixtures, logs, screenshots, or repository history. Never commit secrets, private credentials, personal data, or real user files. Revoke or rotate any credential discovered in public history.

## Verification

For new utilities and changes that can affect privacy, verify the network and storage boundaries with fictional test data. Inspect browser requests, URLs, application caches, and persistent storage during representative workflows. Check relevant import, export, deletion, and offline behavior. Report what was verified and any limitations. Avoid claims of absolute confidentiality or security guarantees.
