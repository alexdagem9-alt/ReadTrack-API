import dns from 'node:dns/promises';
import https from 'node:https';
import net from 'node:net';

export const USER_AGENT = 'ReadTrack/2.0 (https://github.com/alexdagem9-alt/ReadTrack-API)';

export const ALLOWED_PROVIDER_API_HOSTS = new Set([
  'www.gutenberg.org',
  'gutenberg.org',
  'gutendex.com',
  'openlibrary.org',
]);

export const ALLOWED_MEDIA_HOSTS = new Set([
  'www.gutenberg.org',
  'gutenberg.org',
  'openlibrary.org',
  'covers.openlibrary.org',
]);

const UPGRADEABLE_HTTP_HOSTS = new Set([
  'www.gutenberg.org',
  'gutenberg.org',
  'gutendex.com',
  'openlibrary.org',
  'covers.openlibrary.org',
]);

export function isPrivateOrReservedIp(ip) {
  if (!ip || typeof ip !== 'string') return true;
  const cleaned = ip.trim().toLowerCase();

  if (cleaned.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(cleaned.slice(7));
  }

  const version = net.isIP(cleaned);
  if (version === 4) {
    const parts = cleaned.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (version === 6) {
    if (cleaned === '::' || cleaned === '::1') return true;
    if (cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true; // ULA fc00::/7
    if (cleaned.startsWith('fe80') || cleaned.startsWith('fe9') || cleaned.startsWith('fea') || cleaned.startsWith('feb')) {
      return true; // link-local fe80::/10
    }
    if (cleaned.startsWith('ff')) return true; // multicast
    return false;
  }

  return true;
}

/**
 * Validates and normalizes an external URL against an explicit allowlist of HTTPS hosts.
 * Returns normalized URL string or null if invalid/unsafe.
 */
export function sanitizeExternalUrl(rawUrl, allowedHosts = ALLOWED_MEDIA_HOSTS) {
  if (typeof rawUrl !== 'string') return null;
  let candidate = rawUrl.trim();
  if (!candidate || candidate.length > 2048) return null;

  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return null;
  }

  if (net.isIP(host)) {
    return null;
  }

  if (parsed.protocol === 'http:') {
    if (!UPGRADEABLE_HTTP_HOSTS.has(host)) {
      return null;
    }
    parsed.protocol = 'https:';
  } else if (parsed.protocol !== 'https:') {
    return null;
  }

  if (allowedHosts && !allowedHosts.has(host)) {
    return null;
  }

  return parsed.toString();
}

export function sanitizePlainText(value, maxLength = 2000) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

async function assertPublicHostResolution(hostname) {
  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Blocked private IP address');
    }
    return;
  }

  const addresses = await dns.lookup(hostname, { all: true });
  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new Error('Host resolution failed');
  }
  for (const entry of addresses) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new Error('Blocked private or reserved destination IP');
    }
  }
}

const TRANSIENT_CODES = new Set(['ECONNRESET', 'EPIPE', 'ETIMEDOUT']);

async function singleHttpsRequest(parsed, { timeoutMs, maxBytes, headers }) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      parsed,
      {
        method: 'GET',
        family: 4,
        agent: false,
        timeout: timeoutMs,
        headers: {
          'User-Agent': USER_AGENT,
          Connection: 'close',
          ...headers,
        },
      },
      (res) => {
        const statusCode = res.statusCode || 0;
        if (statusCode >= 300 && statusCode < 400 && res.headers.location) {
          res.resume();
          let resolvedNext;
          try {
            resolvedNext = new URL(res.headers.location, parsed).toString();
          } catch {
            reject(new Error('Invalid redirect location'));
            return;
          }
          resolve({ redirectTo: resolvedNext });
          return;
        }

        const chunks = [];
        let totalBytes = 0;

        res.on('data', (chunk) => {
          totalBytes += chunk.length;
          if (totalBytes > maxBytes) {
            req.destroy(new Error(`Response exceeded maxBytes limit (${maxBytes})`));
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          resolve({
            statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });

        res.on('error', reject);
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`External request timed out after ${timeoutMs}ms`));
    });
    req.on('error', reject);
    req.end();
  });
}

/**
 * Performs an SSRF-safe HTTPS GET request with IPv4 preference (avoiding Windows/Node undici
 * IPv6 Happy-Eyeballs timeouts against dual-stack/IPv4-only APIs like Open Library),
 * strict redirect validation, timeout, and size limits.
 */
export async function safeHttpsGet(rawUrl, options = {}) {
  const {
    allowedHosts = ALLOWED_PROVIDER_API_HOSTS,
    timeoutMs = 10000,
    maxBytes = 2 * 1024 * 1024,
    maxRedirects = 4,
    headers = {},
  } = options;

  let currentUrl = sanitizeExternalUrl(rawUrl, allowedHosts);
  if (!currentUrl) {
    throw new Error('Disallowed or invalid external URL');
  }

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const parsed = new URL(currentUrl);
    await assertPublicHostResolution(parsed.hostname);

    let response;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        response = await singleHttpsRequest(parsed, { timeoutMs, maxBytes, headers });
        break;
      } catch (err) {
        if (attempt === 0 && TRANSIENT_CODES.has(err?.code)) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        throw err;
      }
    }

    if (response.redirectTo) {
      const nextSafe = sanitizeExternalUrl(response.redirectTo, allowedHosts);
      if (!nextSafe) {
        throw new Error('Blocked redirect to disallowed host');
      }
      currentUrl = nextSafe;
      continue;
    }

    return { ...response, finalUrl: currentUrl };
  }

  throw new Error('Too many redirects from external provider');
}
