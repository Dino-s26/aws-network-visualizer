import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// nginx quirk: add_header inside a location REPLACES the headers inherited from the
// server block. So every location that sets its own add_header must re-include the
// shared security headers and the generated CSP, or those responses ship unprotected.
const here = fileURLToPath(new URL('.', import.meta.url));
const conf = readFileSync(resolve(here, '../../../docker/nginx.conf'), 'utf8');

const locations = [...conf.matchAll(/location\s+([^{]+)\{([\s\S]*?)\n    \}/g)].map((m) => ({
  path: m[1].trim(),
  body: m[2],
}));

describe('docker/nginx.conf', () => {
  it('parses at least the config, assets and root locations', () => {
    const paths = locations.map((l) => l.path);
    expect(paths).toEqual(expect.arrayContaining(['= /config.js', '/assets/', '/']));
  });

  it('includes the shared headers and the CSP at server level', () => {
    const serverLevel = conf.split(/location\s/)[0];
    expect(serverLevel).toContain('include /etc/nginx/nwv/headers.conf;');
    expect(serverLevel).toContain('include /tmp/nwv/csp.conf;');
  });

  it('re-includes headers.conf and csp.conf in every location that calls add_header', () => {
    for (const loc of locations.filter((l) => l.body.includes('add_header'))) {
      expect(loc.body, `location ${loc.path}`).toContain('include /etc/nginx/nwv/headers.conf;');
      expect(loc.body, `location ${loc.path}`).toContain('include /tmp/nwv/csp.conf;');
    }
  });

  it('never caches the runtime config and serves hashed assets as immutable', () => {
    const cfg = locations.find((l) => l.path === '= /config.js');
    const assets = locations.find((l) => l.path === '/assets/');
    expect(cfg.body).toContain('no-store');
    expect(assets.body).toContain('immutable');
  });
});

describe('docker/nginx.conf /aws-sso/ pass-through', () => {
  const sso = readFileSync(resolve(here, '../../../docker/sso-proxy.conf'), 'utf8');
  const routes = locations.filter((l) => l.path.startsWith('~ ^/aws-sso/'));
  const oidc = routes.find((l) => l.path.includes('/oidc/'));
  const portal = routes.find((l) => l.path.includes('/portal/'));
  const pathRe = (loc) => new RegExp(loc.path.replace(/^~\s+/, '').replace(/\(\?<\w+>/g, '('));

  it('has exactly the two routes, each locked to one method and the shared settings', () => {
    expect(routes).toHaveLength(2);
    expect(oidc.body).toContain('limit_except POST { deny all; }');
    expect(portal.body).toContain('limit_except GET { deny all; }');
    for (const loc of routes) {
      expect(loc.body).toContain('include /tmp/nwv/resolver.conf;');
      expect(loc.body).toContain('include /etc/nginx/nwv/sso-proxy.conf;');
    }
  });

  it("only proxies to AWS's own sign-in hosts", () => {
    expect(oidc.body).toContain('proxy_pass https://oidc.$sso_region.amazonaws.com/$sso_op;');
    expect(portal.body).toContain('proxy_pass https://portal.sso.$sso_region.amazonaws.com/$sso_op$is_args$args;');
  });

  it('accepts real regions and operations and rejects anything else', () => {
    const o = pathRe(oidc);
    const p = pathRe(portal);
    expect(o.test('/aws-sso/oidc/ap-southeast-3/device_authorization')).toBe(true);
    expect(o.test('/aws-sso/oidc/us-gov-west-1/token')).toBe(true);
    expect(p.test('/aws-sso/portal/eu-central-1/federation/credentials')).toBe(true);
    for (const bad of [
      '/aws-sso/oidc/evil.com/token',
      '/aws-sso/oidc/us-east-1.evil.com/token',
      '/aws-sso/oidc/us-east-1/token/../x',
      '/aws-sso/oidc/us-east-1/assignment/accounts',
      '/aws-sso/oidc/US-EAST-1/token',
    ]) expect(o.test(bad), bad).toBe(false);
    expect(p.test('/aws-sso/portal/us-east-1/token')).toBe(false);
  });

  it('verifies TLS, strips browser headers, logs nothing and keeps the security headers', () => {
    expect(sso).toContain('proxy_ssl_verify on;');
    expect(sso).toContain('proxy_ssl_server_name on;');
    expect(sso).toContain('access_log off;');
    for (const h of ['Cookie', 'Authorization', 'Origin', 'Referer']) expect(sso).toContain(`proxy_set_header ${h} "";`);
    expect(sso).toContain('proxy_hide_header Set-Cookie;');
    expect(sso).toContain('include /etc/nginx/nwv/headers.conf;');
    expect(sso).toContain('include /tmp/nwv/csp.conf;');
    expect(sso).toContain('no-store');
  });

  it('accepts the portal bearer header, whose name has underscores', () => {
    expect(conf.split(/location\s/)[0]).toContain('underscores_in_headers on;');
  });
});
