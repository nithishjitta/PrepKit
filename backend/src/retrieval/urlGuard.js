import net from 'node:net';
import dns from 'node:dns';
import { config } from '../config.js';
import { AppError } from '../errors.js';

/** True for loopback, private, link-local, CGNAT, multicast and other non-public addresses. */
export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 192 && b === 0)
    );
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l === '::' || l === '::1') return true;
    const mapped = l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe8') || l.startsWith('fe9') || l.startsWith('fea') || l.startsWith('feb') || l.startsWith('ff');
  }
  return true; // unknown format: refuse
}

/** Parse user input into an http(s) URL, adding https:// when the scheme is missing. */
export function parseCompanyUrl(raw) {
  let s = String(raw ?? '').trim();
  if (!s) throw new AppError('INVALID_URL', 'Company URL is empty.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  let url;
  try { url = new URL(s); } catch { throw new AppError('INVALID_URL', `"${raw}" is not a valid URL.`); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new AppError('INVALID_URL', 'Only http(s) URLs are supported.');
  if (url.username || url.password) throw new AppError('INVALID_URL', 'URLs with embedded credentials are rejected.');
  if (!url.hostname) throw new AppError('INVALID_URL', 'URL has no host.');
  url.hash = '';
  return url;
}

/** Synchronous pre-flight: rejects obvious private literals and odd ports in production. */
export function assertAllowedUrl(url) {
  if (config.allowPrivateHosts) return;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new AppError('BLOCKED_URL', 'Private or loopback hosts are not allowed.');
  }
  if (net.isIP(host) && isPrivateIp(host)) throw new AppError('BLOCKED_URL', 'Private or loopback addresses are not allowed.');
  if (url.port && !['80', '443'].includes(url.port)) throw new AppError('BLOCKED_URL', 'Only ports 80 and 443 are allowed.');
}

/**
 * DNS lookup used at *connect time* by the HTTP agent. Checking here (rather than before the request)
 * closes the DNS-rebinding window: the IP we validate is the IP we connect to.
 */
export function guardedLookup(hostname, options, callback) {
  const opts = typeof options === 'function' ? {} : options || {};
  const cb = typeof options === 'function' ? options : callback;
  dns.lookup(hostname, { ...opts, all: true }, (err, addresses) => {
    if (err) return cb(err);
    const list = addresses.filter((a) => config.allowPrivateHosts || !isPrivateIp(a.address));
    if (!list.length) return cb(new AppError('BLOCKED_URL', `Host ${hostname} resolves only to non-public addresses.`));
    if (opts.all) return cb(null, list);
    return cb(null, list[0].address, list[0].family);
  });
}
