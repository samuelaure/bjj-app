import { BlockList, isIP } from 'node:net';
import type { NextFunction, Request, Response } from 'express';

// https://www.cloudflare.com/ips-v4 and /ips-v6, fetched 2026-11-27. Cloudflare changes these
// rarely and announces it; a stale list fails safe (see below), it never trusts a forged header.
const CLOUDFLARE_V4 = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
];
const CLOUDFLARE_V6 = [
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
];

const cloudflare = new BlockList();
for (const cidr of CLOUDFLARE_V4) {
  const [net, bits] = cidr.split('/') as [string, string];
  cloudflare.addSubnet(net, Number(bits), 'ipv4');
}
for (const cidr of CLOUDFLARE_V6) {
  const [net, bits] = cidr.split('/') as [string, string];
  cloudflare.addSubnet(net, Number(bits), 'ipv6');
}

export function isCloudflareIp(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return cloudflare.check(ip, 'ipv4');
  if (family === 6) return cloudflare.check(ip, 'ipv6');
  return false;
}

/**
 * Rewrites `req.ip` to the real client when the request came through Cloudflare's proxy.
 *
 * Measured on the naŭ gateway (2026-11-27, traefik/whoami behind bjj-staging.9nau.com): Traefik
 * discards any incoming X-Forwarded-For and sets it to the address it saw, which behind the proxy
 * is a Cloudflare edge (104.22.139.21); the client is only in CF-Connecting-IP. With plain
 * `trust proxy = 1` every login would count against Cloudflare's address, so the login throttle
 * would block unrelated users together.
 *
 * CF-Connecting-IP is honoured only when the hop Traefik saw is a Cloudflare address. The server's
 * IP is public (other records point at it unproxied), so a request sent straight to it can carry
 * any header; in that case `req.ip` stays the sender's real address. Clients cannot forge the
 * header through Cloudflare either: Cloudflare rejects requests that send it (error 1000, seen in
 * the same test).
 *
 * Everything downstream — the throttler's tracker, login_attempt.ip — reads `req.ip`, so this is
 * the one place the client address is decided.
 */
export function cloudflareClientIp(req: Request, _res: Response, next: NextFunction) {
  const hop = req.ip;
  const header = req.get('cf-connecting-ip')?.trim();
  if (hop && header && isIP(header) && isCloudflareIp(hop)) {
    Object.defineProperty(req, 'ip', { value: header, configurable: true });
  }
  next();
}
