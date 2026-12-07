import { describe, it, expect } from 'vitest';
import { routerLines } from '../customer-router';
import { redact } from '../redact';

const show = (v: string) => redact(v, false);
const hide = (v: string) => redact(v, true);

// Documentation ranges and private ASNs only.
describe('routerLines', () => {
  it('shows ASN, peer address and connection count for a DX router', () => {
    const d = { connections: '2', customerAsn: '65010', ip: '198.51.100.1' };
    expect(routerLines(d, undefined, show)).toEqual(['ASN: 65010 · 198.51.100.1', '2 DX connections']);
  });

  it('counts extra ASNs instead of listing them', () => {
    const d = { connections: '1', customerAsn: '65010, 65020', ip: '198.51.100.1' };
    expect(routerLines(d, undefined, show)).toEqual(['ASN: 65010 +1 · 198.51.100.1', '1 DX connection']);
  });

  it('shows gateway id, state, ASN and IP for a VPN router', () => {
    const d = { ip: '203.0.113.5', bgpAsn: '65000', type: 'ipsec.1', state: 'available' };
    expect(routerLines(d, 'cgw-0abc1234', show)).toEqual(['cgw-0abc1234 · available', 'ASN: 65000 · 203.0.113.5']);
  });

  it('masks every value in hide mode', () => {
    const vpn = routerLines({ ip: '203.0.113.5', bgpAsn: '65000', state: 'available' }, 'cgw-0abc1234', hide).join(' ');
    const dx = routerLines({ connections: '2', customerAsn: '65010, 65020', ip: '198.51.100.1' }, undefined, hide).join(' ');
    for (const secret of ['203.0.113.5', '65000', 'cgw-0abc1234', '198.51.100.1', '65010', '65020']) {
      expect(vpn + dx, secret).not.toContain(secret);
    }
    expect(vpn).toContain('available');
    expect(dx).toContain('2 DX connections');
  });

  it('shows nothing for a router the user drew', () => {
    expect(routerLines({ userCreated: 'true' }, undefined, show)).toEqual([]);
    expect(routerLines({ connections: '0' }, undefined, show)).toEqual([]);
  });
});
