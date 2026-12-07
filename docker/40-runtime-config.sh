#!/bin/sh
# Runs before nginx starts. Writes:
#   /tmp/nwv/config.js  runtime settings read by the browser (window.__CONFIG__)
#   /tmp/nwv/csp.conf   Content-Security-Policy header for nginx
#   /tmp/nwv/resolver.conf  DNS resolver for the /aws-sso/ pass-through (from /etc/resolv.conf)
# Every value is whitelisted to safe characters so env input cannot inject script or headers.
set -eu
set -f

OUT="${NWV_OUT:-/tmp/nwv}"
mkdir -p "$OUT"

clean()  { printf '%s' "$1" | tr -cd 'A-Za-z0-9 ._:/@+=-'; }
cleanw() { printf '%s' "$1" | tr -cd 'A-Za-z0-9 ._:/*-'; }
str()    { printf '"%s"' "$(clean "$1")"; }

enabled=false
[ "$(clean "${BEDROCK_ENABLED:-false}")" = "true" ] && enabled=true

# Direct Connect stays on unless DX_ENABLED is exactly "false"
dx=true
[ "$(clean "${DX_ENABLED:-true}")" = "false" ] && dx=false

# Region scan scope: "selected" (default) or "all"; SCAN_REGIONS may use commas or spaces
scan_scope=selected
[ "$(clean "${SCAN_SCOPE:-selected}")" = "all" ] && scan_scope=all
scan_regions="$(printf '%s' "${SCAN_REGIONS:-}" | tr ',A-Z' ' a-z' | tr -cd 'a-z0-9 -')"
scan_locked=false
[ "$(clean "${SCAN_SCOPE_LOCKED:-false}")" = "true" ] && scan_locked=true

max_rounds="$(printf '%s' "${MAX_TOOL_ROUNDS:-}" | tr -cd '0-9')"
: "${max_rounds:=0}"

cat > "$OUT/config.js" <<EOF
window.__CONFIG__ = {
  bedrockEnabled: $enabled,
  dxEnabled: $dx,
  scanScope: "$scan_scope",
  scanRegions: "$scan_regions",
  scanScopeLocked: $scan_locked,
  bedrockModelId: $(str "${BEDROCK_MODEL_ID:-}"),
  bedrockGuardrailId: $(str "${BEDROCK_GUARDRAIL_ID:-}"),
  bedrockGuardrailVersion: $(str "${BEDROCK_GUARDRAIL_VERSION:-}"),
  defaultRegion: $(str "${DEFAULT_REGION:-}"),
  defaultScenario: $(str "${DEFAULT_SCENARIO:-}"),
  appTitle: $(str "${APP_TITLE:-}"),
  ssoBackendUrl: $(str "${SSO_BACKEND_URL:-}"),
  maxToolRounds: $max_rounds
};
EOF

# CSP connect-src: AWS APIs, plus the SSO backend origin and any CSP_CONNECT_EXTRA origins
origin_re='^https?://(\*\.)?[A-Za-z0-9.-]+(:[0-9]+)?$'
extra=""
add() { if printf '%s' "$1" | grep -Eq "$origin_re"; then extra="$extra $1"; fi; }

sso="$(clean "${SSO_BACKEND_URL:-}")"
if [ -n "$sso" ]; then add "$(printf '%s' "$sso" | sed -E 's#^(https?://[^/]+).*#\1#')"; fi
for o in $(cleanw "${CSP_CONNECT_EXTRA:-}"); do add "$o"; done

csp="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' https://*.amazonaws.com$extra; img-src 'self' data: blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
printf 'add_header Content-Security-Policy "%s" always;\n' "$csp" > "$OUT/csp.conf"

# nginx needs an explicit resolver for proxy_pass hosts built from variables.
# Use the container's own DNS server (Docker's 127.0.0.11 on user-defined networks).
ns="$(awk '/^nameserver/ { print $2; exit }' "${RESOLV_CONF:-/etc/resolv.conf}" 2>/dev/null || true)"
# Accept only a plain IPv4 or IPv6 address; anything else falls back to Docker's DNS.
printf '%s' "$ns" | grep -Eq '^([0-9]{1,3}\.){3}[0-9]{1,3}$|^[0-9A-Fa-f:]*:[0-9A-Fa-f:]*$' || ns=127.0.0.11
case "$ns" in *:*) ns="[$ns]" ;; esac
printf 'resolver %s valid=300s ipv6=off;\nresolver_timeout 5s;\n' "$ns" > "$OUT/resolver.conf"

echo "40-runtime-config: wrote $OUT/config.js, $OUT/csp.conf and $OUT/resolver.conf (bedrock=$enabled)"
