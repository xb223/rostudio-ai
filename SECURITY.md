# Security Policy

## Supported versions

| Version | Supported |
|---------|-----------|
| 0.1.x   | :white_check_mark: |

## Reporting a vulnerability

Please disclose security vulnerabilities responsibly. Do not open a public
issue for security concerns. Instead, contact the maintainers directly.

## Key storage and handling

- API keys entered in the UI are stored in the OS keychain (keytar) or an
  AES-256-GCM encrypted local file — never in plaintext.
- Keys are never logged and are never sent anywhere except the chosen LLM
  provider.
- Use the "Test key" button to validate a key; it calls the provider's
  `listModels` endpoint.
- Multiple labeled keys per provider are supported; one may be marked default.

## Bridge network security

- The bridge binds to `127.0.0.1` only — never `0.0.0.0`.
- CORS is restricted to `http://localhost:*`.
- A random per-session token is generated at startup and must be presented by
  the plugin and UI via `Authorization: Bearer <token>`.
- Rate limiting (60 requests/minute) protects against brute-force key testing.

## Disclosure policy

We will acknowledge receipt of your report within 5 business days and provide
a remediation timeline. Public disclosure will be coordinated with the
reporter.
