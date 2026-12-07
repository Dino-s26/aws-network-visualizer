import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import pkg from './package.json' with { type: 'json' }
import type { Connect } from 'vite'

// Dev-server copy of the image's nginx /aws-sso/ pass-through (docker/nginx.conf):
// AWS's Identity Center sign-in endpoints do not answer browser CORS checks.
const SSO_ROUTE =
  /^\/aws-sso\/(oidc|portal)\/([a-z][a-z](?:-[a-z]+)+-[0-9][0-9]?)\/(client\/register|device_authorization|token|assignment\/accounts|assignment\/roles|federation\/credentials)(\?.*)?$/
const ssoDevProxy: Connect.NextHandleFunction = async (req, res, next) => {
  const m = SSO_ROUTE.exec(req.url ?? '')
  if (!m) return next()
  const [, kind, region, op, query = ''] = m
  const isOidc = kind === 'oidc'
  if (isOidc !== ['client/register', 'device_authorization', 'token'].includes(op) || req.method !== (isOidc ? 'POST' : 'GET')) {
    res.statusCode = 404
    return res.end()
  }
  const host = isOidc ? `oidc.${region}.amazonaws.com` : `portal.sso.${region}.amazonaws.com`
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const bearer = req.headers['x-amz-sso_bearer_token']
  try {
    const upstream = await fetch(`https://${host}/${op}${isOidc ? '' : query}`, {
      method: req.method,
      headers: {
        ...(isOidc ? { 'content-type': 'application/json' } : {}),
        ...(typeof bearer === 'string' ? { 'x-amz-sso_bearer_token': bearer } : {}),
      },
      body: isOidc ? Buffer.concat(chunks) : undefined,
    })
    res.statusCode = upstream.status
    res.setHeader('content-type', upstream.headers.get('content-type') ?? 'application/json')
    res.setHeader('cache-control', 'no-store')
    res.end(Buffer.from(await upstream.arrayBuffer()))
  } catch {
    res.statusCode = 502
    res.end()
  }
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    react(),
    tailwindcss(),
    // The CSP lives in a static <meta> tag, so it applies in dev too. A local
    // SSO backend on http://localhost:3001 is not covered by the production
    // connect-src allowlist, so fetches to it are blocked before they leave
    // the page. Widen connect-src for dev only; the placeholder is stripped
    // in production builds, leaving the CSP unchanged.
    {
      name: 'dev-sso-proxy',
      configureServer: (server) => {
        server.middlewares.use(ssoDevProxy)
      },
      configurePreviewServer: (server) => {
        server.middlewares.use(ssoDevProxy)
      },
    },
    {
      name: 'dev-csp-connect-src',
      transformIndexHtml: {
        order: 'pre',
        handler: (html, ctx) =>
          html.replace(
            '%VITE_DEV_CSP_CONNECT%',
            ctx.server ? 'http://localhost:* http://127.0.0.1:*' : ''
          ),
      },
    },
  ],
  test: {
    environment: 'node',
  },
  server: {
    proxy: {
      '/auth': 'http://localhost:3001',
    },
  },
  optimizeDeps: {
    exclude: ['lightningcss', 'caniuse-lite'],
  },
  build: {
    rollupOptions: {
      external: ['lightningcss', 'caniuse-lite'],
    },
  },
})
