# Security and privacy

## On-device processing

Process user files and personal data entirely in the browser on the device. Never transmit them, including through URLs, network requests, or error reports. The app may request its own static assets. Prohibit analytics, tracking, telemetry, external CDNs, external fonts, and external runtime services. Utilities must work without authentication.

Treat selected files, imported data, and filenames as untrusted input. Validate inputs for the utility's supported formats, handle malformed input safely, and render user-provided strings as text. Keep temporary content in memory where practical, release temporary resources such as object URLs when finished, and keep user files and generated results out of the service worker asset cache.

## Local storage and backups

Persist data only when the utility needs it. Use browser-native storage such as local storage for small preferences or IndexedDB for structured records and blobs. Scope stored data to the owning utility so its operations cannot accidentally overwrite another utility's records.

Utilities that store important user data must provide export, import, and deletion. Validate imports before applying them and make their effect on existing records clear. Deletion must remove the utility's persisted copies within the app. Explain that browser storage can be cleared or evicted and that recovery depends on a backup the user has exported.

## Deployment safeguards

Apply a restrictive Content Security Policy on hosts that support it. Use same-origin sources for application resources, disallow inline scripts and dynamic code evaluation, block object embeds, and restrict framing where response headers are available. Allow specific local URL schemes only for features that need them, such as blob URLs for an image preview. Keep any application network access limited to static assets even when the policy permits same-origin connections.

GitHub Pages does not offer general-purpose custom response headers. Personal Toolbox uses an HTML meta CSP. Response-header policies such as CSP `frame-ancestors` have no equivalent enforcement through this meta tag. The Pages deployment has no framing restriction supplied by the app.

`/personal-toolbox/` shares the `https://maxim-rp.github.io` origin with other projects hosted there. Project paths, cache prefixes, local storage keys, and database names prevent accidental collisions. Origin-level browser storage can be accessed by other scripts on that origin. Consider a separate origin before adding a utility that persists sensitive data.

Treat the repository, development history, and published files as public, including HTML, CSS, JavaScript, and development fixtures. Never commit credentials or personal files. Revoke or rotate any credential discovered in public history.

The service worker handles GET requests for expected same-origin app assets. It verifies release responses before caching and does not store user files, user-generated content, Blob URLs, or generated downloads. Utility-owned storage remains separate from the application's asset cache.

## Verification

Use synthetic files and records for development and testing. Never commit personal data, credentials, or secrets. When a change affects data handling, inspect browser requests during representative workflows and confirm that no user content leaves the device. Check relevant storage, import, export, deletion, and offline behavior with synthetic data.
