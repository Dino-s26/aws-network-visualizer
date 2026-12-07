// Detail lines for the Customer Router card (components/nodes/OnPremiseNode.tsx).

/**
 * The facts the scan already holds for a customer router, as at most two short
 * lines so the card keeps its layout height. Every value goes through hide mode.
 * A DX router has its peers' ASN and address and the connection count; a VPN
 * router has its customer gateway id, state, ASN and public IP.
 */
export function routerLines(
  details: Record<string, string>,
  resourceId: string | undefined,
  r: (value: string) => string,
): string[] {
  const asns = (details.customerAsn ?? details.bgpAsn ?? '').split(',').map((a) => a.trim()).filter(Boolean);
  const asn = asns.length > 0
    ? r(`ASN: ${asns[0]}`) + (asns.length > 1 ? ` +${asns.length - 1}` : '')
    : '';
  const peer = [asn, details.ip ? r(details.ip) : ''].filter(Boolean).join(' · ');
  if (resourceId) {
    // VPN customer gateway.
    const gw = [r(resourceId), details.state].filter(Boolean).join(' · ');
    return [gw, peer].filter(Boolean);
  }
  const conns = Number(details.connections ?? 0);
  const connLine = conns > 0 ? `${conns} DX connection${conns === 1 ? '' : 's'}` : '';
  return [peer, connLine].filter(Boolean);
}
