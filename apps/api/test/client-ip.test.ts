import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { cloudflareClientIp, isCloudflareIp } from '../src/common/client-ip.js';

// The production shape: Traefik puts the hop it saw in X-Forwarded-For (overwriting whatever the
// client sent), the app trusts exactly that one hop, and the middleware decides from there.
function app() {
  const a = express();
  a.set('trust proxy', 1);
  a.use(cloudflareClientIp);
  a.get('/', (req, res) => {
    res.json({ ip: req.ip });
  });
  return a;
}

const CF_EDGE = '104.22.139.21'; // the edge address measured on the gateway
const CLIENT = '31.44.159.72';

describe('cloudflareClientIp', () => {
  it('uses CF-Connecting-IP when the hop is a Cloudflare edge', async () => {
    const res = await request(app())
      .get('/')
      .set('X-Forwarded-For', CF_EDGE)
      .set('CF-Connecting-IP', CLIENT);
    expect(res.body.ip).toBe(CLIENT);
  });

  it('ignores CF-Connecting-IP sent straight to the server, bypassing Cloudflare', async () => {
    const res = await request(app())
      .get('/')
      .set('X-Forwarded-For', '203.0.113.9')
      .set('CF-Connecting-IP', CLIENT);
    expect(res.body.ip).toBe('203.0.113.9');
  });

  it('keeps the hop when the header is missing or not an IP', async () => {
    const missing = await request(app()).get('/').set('X-Forwarded-For', CF_EDGE);
    expect(missing.body.ip).toBe(CF_EDGE);
    const garbage = await request(app())
      .get('/')
      .set('X-Forwarded-For', CF_EDGE)
      .set('CF-Connecting-IP', 'not-an-ip');
    expect(garbage.body.ip).toBe(CF_EDGE);
  });

  it('matches both address families and rejects neighbours', () => {
    expect(isCloudflareIp(CF_EDGE)).toBe(true);
    expect(isCloudflareIp('2606:4700:10::6816:1')).toBe(true);
    expect(isCloudflareIp('104.15.255.255')).toBe(false); // just below 104.16.0.0/13
    expect(isCloudflareIp('46.62.252.13')).toBe(false); // the server itself
    expect(isCloudflareIp('')).toBe(false);
  });
});
