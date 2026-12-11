import { describe, it, expect } from 'vitest';
import { renderIncompleteDataNoticeHtml } from '../useExportReport';
import type { FetchIssue, TopologyData } from '../../types/topology';

/**
 * The on-screen banner says "exported reports may be inaccurate". That sentence
 * was a promise the exporter did not keep — the HTML report left the app with no
 * trace of the warning, and the report is the artifact that actually reaches a
 * customer, since most readers never open the app.
 */
function topologyWith(fetchIssues?: FetchIssue[]): TopologyData {
  return { fetchIssues } as unknown as TopologyData;
}

describe('exported report carries the incomplete-data warning', () => {
  it('emits nothing for a clean topology', () => {
    expect(renderIncompleteDataNoticeHtml(topologyWith())).toBe('');
    expect(renderIncompleteDataNoticeHtml(topologyWith([]))).toBe('');
  });

  it('names the resource and says the scores may be optimistic', () => {
    const html = renderIncompleteDataNoticeHtml(
      topologyWith([
        {
          label: 'ap-southeast-1/VpcRouteTables',
          kind: 'failed',
          message:
            'User: arn:aws:iam::111122223333:user/auditor is not authorized to perform: ec2:DescribeRouteTables',
        },
      ]),
    );

    expect(html).toContain('incomplete data');
    expect(html).toContain('ap-southeast-1/VpcRouteTables');
    expect(html).toContain('ec2:DescribeRouteTables');
    // The consequence, not just the fact. A reader who is not told the score may
    // be wrong will treat it as authoritative.
    expect(html).toContain('optimistic');
    expect(html).toContain('1 resource failed to load');
    // Names the action to grant, and points at the reference policy in-repo.
    expect(html).toContain('Check your IAM policy grants ec2:DescribeRouteTables');
    expect(html).toContain('docs/iam-policy.json');
  });

  it('never tells the reader to retry, refresh, or re-run', () => {
    // Same rule as the on-screen banner: re-running does not fix a missing
    // permission, and the report's readers often cannot run it at all.
    const html = renderIncompleteDataNoticeHtml(
      topologyWith([
        { label: 'a/VPCs', kind: 'failed', message: 'not authorized to perform: ec2:DescribeVpcs' },
        { label: 'Health: issues', kind: 'truncated', message: 'stopped after 25 pages' },
      ]),
    );
    expect(html).not.toMatch(/retry|refresh|re-run/i);
  });

  it('says what truncation means rather than implying data is wrong', () => {
    const html = renderIncompleteDataNoticeHtml(
      topologyWith([{ label: 'Health: issues', kind: 'truncated', message: 'stopped after 25 pages' }]),
    );
    expect(html).toContain('what is shown is accurate');
  });

  it('counts failed and truncated separately', () => {
    const html = renderIncompleteDataNoticeHtml(
      topologyWith([
        { label: 'a/VPCs', kind: 'failed', message: 'boom' },
        { label: 'b/TGWs', kind: 'failed', message: 'boom' },
        { label: 'Health: issues', kind: 'truncated', message: 'stopped after 25 pages' },
      ]),
    );
    expect(html).toContain('2 resources failed to load, 1 loaded incompletely');
    expect(html).toContain('incomplete');
  });

  it('escapes the label and message, which are attacker-influenced', () => {
    // `label` embeds a region and account id, and `message` is raw AWS text —
    // neither is trusted input for an HTML document the user opens locally.
    const html = renderIncompleteDataNoticeHtml(
      topologyWith([
        {
          label: '<img src=x onerror=alert(1)>',
          kind: 'failed',
          message: '"><script>alert(2)</script>',
        },
      ]),
    );
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;img src=x');
  });

  it('renders before the first report section, not as a footnote', () => {
    // Placement is the point: a caveat printed after the scores has already been
    // read past.
    const html = renderIncompleteDataNoticeHtml(
      topologyWith([{ label: 'a/VPCs', kind: 'failed', message: 'boom' }]),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('class="incomplete-data"');
  });
});

describe('exported report for regions skipped by an organization policy', () => {
  const scp = (action: string) =>
    `User: arn:aws:sts::111122223333:assumed-role/Demo/jane.doe@example.com is not authorized to perform: ${action} with an explicit deny in a service control policy: arn:aws:organizations::999988887777:policy/o-demo123456/service_control_policy/p-demo1234`;
  const region = (r: string): FetchIssue[] =>
    ['VPCs', 'VpcRouteTables', 'TransitGateways'].map((c) => ({ label: `${r}/${c}`, kind: 'failed', message: scp(`ec2:Describe${c}`) }));

  it('says the region was skipped, without the incomplete-data warning', () => {
    const html = renderIncompleteDataNoticeHtml(topologyWith(region('ap-southeast-1')));
    expect(html).toContain('Skipped: some regions are blocked by your organization policy.');
    // The report has no Details button, so it names the regions itself.
    expect(html).toContain('Not scanned: ap-southeast-1.');
    expect(html).toContain('class="regions-skipped"');
    expect(html).not.toContain('incomplete data');
    expect(html).not.toContain('optimistic');
    expect(html).not.toContain('role="alert"');
    // Nothing identifying leaves in the report.
    for (const secret of ['111122223333', '999988887777', 'jane.doe@example.com', 'o-demo123456']) {
      expect(html).not.toContain(secret);
    }
  });

  it('keeps the warning when an SCP block is mixed with another failure', () => {
    const html = renderIncompleteDataNoticeHtml(
      topologyWith([
        ...region('ap-southeast-1'),
        { label: 'us-east-1/VpcRouteTables', kind: 'failed', message: 'not authorized to perform: ec2:DescribeRouteTables' },
      ]),
    );
    expect(html).toContain('incomplete data');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('regions-skipped');
  });
});
