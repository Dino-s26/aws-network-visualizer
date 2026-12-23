// Centralized app configuration.
// Precedence: runtime config (window.__CONFIG__, written to /config.js by the Docker
// entrypoint) > build-time VITE_* env vars > defaults.
// See .env.example (build time) and docker-compose.yml (runtime).

import type { MockScenario } from './shared';
import { parseRegionList } from './aws-regions';

// Empty in dev and in tests (no window / empty config.js).
const rt: RuntimeConfig = (typeof window !== 'undefined' && window.__CONFIG__) || {};
const env = import.meta.env;

export const config = {
  /** Amazon Bedrock chat. Off unless enabled at runtime or build time. */
  bedrockEnabled: rt.bedrockEnabled ?? env.VITE_BEDROCK_ENABLED === 'true',

  /** Direct Connect view. On by default; skipped automatically when unavailable. Only the exact value false turns it off. */
  dxEnabled: rt.dxEnabled ?? env.VITE_DX_ENABLED !== 'false',

  /**
   * Default scan scope. 'selected' (default) scans only the picked regions, which are
   * scanRegions, or the sign-in region when that is empty. 'all' scans every enabled
   * region (ec2:DescribeRegions). Users can change it in the top bar unless locked.
   */
  scanScope: ((rt.scanScope || env.VITE_SCAN_SCOPE) === 'all' ? 'all' : 'selected') as 'all' | 'selected',

  /** Default regions for a 'selected' scan (comma or space separated). Empty means the sign-in region. */
  scanRegions: parseRegionList(rt.scanRegions || env.VITE_SCAN_REGIONS),

  /** When true, the top-bar region control is read-only and the defaults above always apply. */
  scanScopeLocked: rt.scanScopeLocked ?? env.VITE_SCAN_SCOPE_LOCKED === 'true',

  /** Bedrock model ID (without cross-region prefix). */
  bedrockModelId: rt.bedrockModelId || env.VITE_BEDROCK_MODEL_ID || 'global.anthropic.claude-opus-5',

  /** Default AWS region used when no credentials are provided. */
  defaultRegion: rt.defaultRegion || env.VITE_DEFAULT_REGION || 'us-east-1',

  /** Max tool-use rounds per chat turn. */
  maxToolRounds: Number(rt.maxToolRounds) || Number(env.VITE_MAX_TOOL_ROUNDS) || 5,

  /** Default mock scenario shown on first load. */
  defaultScenario: (rt.defaultScenario || env.VITE_DEFAULT_SCENARIO || 'noResiliency') as MockScenario,

  /** App title shown in the top bar. */
  appTitle: rt.appTitle || env.VITE_APP_TITLE || 'Network Visualizer for AWS',

  /** Bedrock Guardrail identifier (created in the Bedrock console). */
  bedrockGuardrailId: rt.bedrockGuardrailId || env.VITE_BEDROCK_GUARDRAIL_ID || '',

  /** Bedrock Guardrail version (e.g. "1" or "DRAFT"). */
  bedrockGuardrailVersion: rt.bedrockGuardrailVersion || env.VITE_BEDROCK_GUARDRAIL_VERSION || 'DRAFT',

  /** Optional SSO backend URL (validated again in sso-api.ts). */
  ssoBackendUrl: rt.ssoBackendUrl || env.VITE_SSO_BACKEND_URL || '',

  /** App version from package.json, injected at build time. */
  appVersion: __APP_VERSION__,
} as const;
