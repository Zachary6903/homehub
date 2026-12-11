/**
 * Recognises "there is no internet right now" failures (DNS lookup failed, network unreachable, connection timed out),
 * as opposed to a provider rejecting the request. HomeHub keeps working offline; these just mean "try again soon".
 */
const CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENETUNREACH', 'EHOSTUNREACH',
  'ENETDOWN', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET']);

export function isNoInternet(e: unknown): boolean {
  for (let cur = e as { code?: string; name?: string; message?: string; cause?: unknown } | undefined, i = 0; cur && i < 5; cur = cur.cause as typeof cur, i++) {
    if (cur.code && CODES.has(cur.code)) return true;
    if (cur.name === 'TimeoutError' || cur.name === 'ConnectTimeoutError') return true;
    if (/getaddrinfo|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|network is unreachable/i.test(cur.message ?? '')) return true;
  }
  return false;
}
