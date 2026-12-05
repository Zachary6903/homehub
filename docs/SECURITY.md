# Security

HomeHub is designed to live on a home network, never directly on the internet.

## Network exposure

- It listens on one port (8088 on TrueNAS). **Don't forward this port on your router.** For access away from home, use a private VPN such as Tailscale or WireGuard.
- The TrueNAS admin interface is unaffected. HomeHub has no access to it, the Docker socket, or other datasets.
- Outbound connections only go to the services listed in [ARCHITECTURE.md](ARCHITECTURE.md).

## Accounts, sessions and PINs

- First-run setup requires a one-time 8-digit code printed in the server log, so a stranger on the network can't claim the install first.
- Passwords (8+ characters) and PINs (4–8 digits) are hashed with scrypt. Sign-in, pairing and PIN attempts are rate-limited to 10 a minute per client.
- Sessions use random 256-bit tokens in `HttpOnly`, `SameSite=Lax` cookies (add `Secure` with `HOMEHUB_SECURE_COOKIES=true` when using HTTPS). Only a hash of the token is stored.
- Wall displays are paired with single-use codes that expire in 15 minutes. They get their own session (no one's password), can be made view-only, and can be revoked instantly. Admin pages and APIs are never available to a display, even when unlocked.
- Changing a password signs that person out everywhere else. Admins can end any session.

## Request protection

- **CSRF**: every state-changing request must carry an `x-homehub` header, and any `Origin` header the browser sends must match HomeHub's own address. Browsers won't send that header cross-site without CORS, which HomeHub doesn't enable.
- **Security headers**: a strict Content-Security-Policy (`default-src 'self'`; `connect-src 'self'`), `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors 'none'` and a restrictive `Permissions-Policy`.
- All input is validated with zod schemas; SQL uses prepared statements only.
- **SSRF**: recipe import fetches only public addresses (private, loopback and link-local ranges are refused, also after redirects), with size and time limits.
- Uploaded images are re-encoded by sharp (metadata stripped, pixel limit enforced). Originals are never stored or served.

## Secrets

- Calendar credentials, OAuth refresh tokens, ICS links and the Home Assistant token are encrypted with AES-256-GCM. The key is in `config/secret.key` (file mode 600), kept apart from the database, and can be supplied with `HOMEHUB_SECRET_KEY` instead.
- No API ever returns a stored secret. Logs never include them, and the JSON export leaves out password and PIN hashes, tokens and encrypted fields.
- No credentials are hard-coded or committed to source control. Enter credentials in HomeHub's own forms, not in chat or email.

## Container hardening

Non-root user (568), read-only root filesystem, all capabilities dropped, `no-new-privileges`, no Docker socket, no host network, memory and CPU limits, health check, log rotation. An optional photo library is mounted read-only.

## Smart home safety

Only entities an admin adds can be controlled, and only through a fixed allow-list of services per device type. Unlocking, opening covers and disarming alarms ask for confirmation and need an adult (or an adult PIN on a child or display session). The Home Assistant token never leaves the server; camera snapshots are proxied.

## Reporting problems

Open an issue in your private repository, or check **Admin → System → Logs** for warnings.
