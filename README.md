# Network Visualizer for AWS

[![Status](https://img.shields.io/badge/Status-Early_development-orange?style=for-the-badge)](#roadmap)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue?style=for-the-badge)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/Dino-s26/network-visualizer-for-aws/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/Dino-s26/network-visualizer-for-aws/actions/workflows/ci.yml)

Interactive AWS network topology viewer: discover your VPC, Transit Gateway, VPN and (optionally) Direct Connect layout, see resilience gaps, and (planned) trace whether traffic can flow from A to B.

This project is not affiliated with or endorsed by Amazon Web Services (AWS).

> **Status: early development, not for production use yet.**
> Features, interfaces and the Docker image may change without notice. Releases so far are early `v0.0.1-dev.N` pre-releases. Forked from [aws-samples/sample-network-resilience-agent](https://github.com/aws-samples/sample-network-resilience-agent).
>
> **Works today:**
>
> - Demo scenarios
> - A live read-only view of your account
> - Sign-in with temporary CLI credentials or IAM Identity Center
> - A region picker (scans only the regions you choose, the sign-in region by default)
> - The Direct Connect switch
> - An error banner that groups failures by cause
> - Resizable boxes and collapsible long labels
>
> **Planned, not built yet:** the VPC topology map, security-posture checks and reachability tracing (see the [roadmap](#roadmap)).
>
> **Before you try it on a real account:** use short-lived, read-only credentials and read the [Security model](#security-model).

![Animated demo: the sign-in screen, then the demo network map, a Transit Gateway route table, a simulated site failure and the recommendation view](docs/images/demo.gif)

## Quick start (Docker)
```
docker build -f docker/Dockerfile -t network-visualizer-for-aws .
docker run --rm -p 127.0.0.1:8080:8080 network-visualizer-for-aws
```
Open http://localhost:8080 and choose **Use demo data** or **Connect AWS**. The image is about 26 MB to download (about 93 MB unpacked), runs as a non-root user, and needs no configuration. Port 8080 is bound to localhost only.

With Compose (same hardened settings, also localhost only):
```
docker compose up --build
```
To change settings with Compose, copy `.env.example` to `.env` and uncomment what you need; Compose passes it to the container. The file is optional and ignored by git and the Docker build. This needs Docker Compose 2.24 or later.

> **About image tags:** no prebuilt image is published. `network-visualizer-for-aws` (or `:dev`) is simply what you built last, not a version. To reproduce a result, check out a [release](https://github.com/Dino-s26/network-visualizer-for-aws/releases) tag or a known commit before you build.

Hardened run (read-only filesystem, no extra privileges):
```
docker run --rm --read-only --tmpfs /tmp --cap-drop ALL \
  --security-opt no-new-privileges:true -p 127.0.0.1:8080:8080 network-visualizer-for-aws
```

## Screenshots
All screenshots use the built-in demo data (High Resiliency scenario), not a real account.

| Start screen | Connect to AWS |
|---|---|
| ![Start screen with Connect AWS, Import snapshot and Use demo data](docs/images/start.png) | ![Connect to AWS dialog with the AWS CLI and SSO tabs](docs/images/connect.png) |

Demo topology with the Resilience Status panel open:

![Demo topology with the Resilience Status panel open](docs/images/topology.png)

Transit Gateway route table opened on the canvas:

![Transit Gateway route table panel on the demo topology](docs/images/routes.png)

## Build script
`docker/build-image.sh` does the build for you: it runs lint and the unit tests in a container, builds the image, and with `--run` starts it hardened on `127.0.0.1:8080` and waits until `/healthz` answers. It works with Docker, Podman or nerdctl (for example Colima), picked with `--engine` or `$CONTAINER_ENGINE`, otherwise the first one found.
```
docker/build-image.sh                 # tests, then build
docker/build-image.sh --run           # ... then start it
docker/build-image.sh --skip-tests --run --name nwv --port 8080
docker/build-image.sh --dry-run       # print the commands, run nothing
```
Other options: `--tag NAME:TAG`, `--no-cache`, `--platform linux/amd64`. A second tag with the git commit is added automatically. `--run` replaces a container with the same `--name`.

## Configuration (all optional, set with `-e NAME=value` or in `.env` with Compose)
| Variable | Default | Purpose |
|---|---|---|
| `BEDROCK_ENABLED` | `false` | Show the Amazon Bedrock chat assistant (exact value `true`) |
| `DX_ENABLED` | `true` | Direct Connect view. Skipped automatically if DX is unavailable; set `false` to never call DX APIs |
| `SCAN_SCOPE` | `selected` | Which regions a scan covers: `selected` (only the picked regions) or `all` (every enabled region) |
| `SCAN_REGIONS` | empty | Default picked regions, comma or space separated, e.g. `ap-southeast-3,ap-southeast-1`. Empty means the sign-in region |
| `SCAN_SCOPE_LOCKED` | `false` | `true` makes the region chip read-only, so the two settings above always apply |
| `BEDROCK_MODEL_ID` | `global.anthropic.claude-opus-5` | Bedrock model for chat |
| `BEDROCK_GUARDRAIL_ID`, `BEDROCK_GUARDRAIL_VERSION` | empty, `DRAFT` | Bedrock Guardrail (recommended when chat is on) |
| `DEFAULT_REGION` | `us-east-1` | Region used for demo mode and as fallback |
| `DEFAULT_SCENARIO` | `noResiliency` | Demo scenario: `noResiliency`, `devTest`, `high`, `maximum`, `crossAccount` |
| `APP_TITLE` | `Network Visualizer for AWS` | Title in the top bar |
| `SSO_BACKEND_URL` | empty | Not needed: the SSO tab signs in through the container's own `/aws-sso/` pass-through. Set only to use upstream's external SSO helper instead (see `app/docs/SETUP.md`) |
| `MAX_TOOL_ROUNDS` | `5` | Max chat tool-use rounds per turn |
| `CSP_CONNECT_EXTRA` | empty | Extra allowed origins for browser requests, space separated |

Values are checked and restricted to safe characters when the container starts. The SSO backend origin is added to the Content-Security-Policy automatically.

**Direct Connect is best-effort.** It is on by default. If the account has no Direct Connect, or the credentials lack permission, it is skipped quietly and only VPC resources are shown. The DX switch in the top bar turns it off completely (no Direct Connect API calls, no DX permissions needed). `DX_ENABLED=false` disables it for the whole deployment, and users cannot turn it back on.

**Scans cover the sign-in region only by default.** Earlier versions swept every enabled region; set `SCAN_SCOPE=all` (or pick "All regions" once) to keep that. The region chip in the top bar shows what is scanned. The chip reads `Region: ap-southeast-3`, `Regions: 2` or `Regions: all`. Click it to open "Regions to scan": the "Selected regions" tab shows the picked regions as removable tags plus a search box to add more; the "All regions" tab calls `ec2:DescribeRegions` and sweeps every enabled region. "Apply and rescan" saves the choice and rescans. A region-scoped scan never calls `DescribeRegions` and never touches other regions, so an organization with region-deny SCPs gets no errors from them. If a Direct Connect gateway or Cloud WAN links to a region outside the list, the chip says how many were not scanned (for example `+1 not scanned`) and the panel offers to add them. The sign-in region is the Region box on the sign-in form (AWS CLI tab, or the Identity Center region on the SSO tab; default `DEFAULT_REGION`). The region list (34 commercial regions, checked against the AWS docs on 2026-12-05) is searchable by code or city.

**Bedrock chat is off by default.** Turning it on needs Bedrock model access in your AWS account. Use a Bedrock Guardrail for anything beyond local testing.

## AWS permissions
Everything is read-only. The ready-made policy is [`app/docs/iam-policy.json`](app/docs/iam-policy.json), explained in [`app/docs/SETUP.md`](app/docs/SETUP.md) section 4. Edit its `REPLACE_WITH_SPOKE_ACCOUNT_ID` placeholders, or delete that cross-account statement, before you use it.
- `ec2:DescribeRegions` is only needed for the "All regions" scope. The default region-scoped scan never calls it.
- The EC2 network reads (VPCs, Transit Gateway, VPN, peering, route tables) and `sts:GetCallerIdentity` are the core. The rest only feed one feature each: Direct Connect, the maintenance calendar (Health), cost (Cost Explorer, Pricing), chat (Bedrock), the account name and region names.

## Run from source
Requires Node.js 22 or newer. From `app/`:
```
npm ci
npm run dev       # dev server on :5173 with demo data
npm run build     # static bundle in dist/
npm test          # unit tests
```
To run lint and the full test suite inside a container instead (no local install):
```
docker build -f docker/Dockerfile --target test .
```

## CI
Every pull request and push to `main` runs [`.github/workflows/ci.yml`](.github/workflows/ci.yml): `docker/build-image.sh --run` (lint, unit tests, image build, start the container and check `/healthz`), then prints the image size. It uses a read-only token, no secrets and one pinned action. `main` is protected and merges need the `build` check to pass.

## Security model
- The app is a static page. AWS API calls are made from your browser using credentials you enter.
- Credentials are not stored. Use short-lived credentials (SSO or temporary keys) and a read-only IAM role.
- The published port is bound to `127.0.0.1` in both the run command and `docker-compose.yml`. Change it only if you put the app behind your own access control.
- The container serves strict security headers, including a Content-Security-Policy. Add HSTS at your TLS terminator.
- Do not share exported topology snapshots without using the sanitized export.

## Roadmap
Item 1 is done, item 2 is started, the rest is planned and may change.
1. **Done:** Docker image, runtime configuration, security headers, optional Bedrock chat, a Direct Connect switch that skips Direct Connect quietly when unavailable, clearer error reporting, resizable boxes, build script, 0 `npm audit` findings, CI, region scope picker
2. **VPC topology map (started):** the normalized VPC data model and demo data exist (`app/src/vpc/`); the AWS fetchers and the map itself (Region > VPC > AZ > subnet, with a detail panel for route tables, security groups and endpoints) are not built yet
3. **Security posture checks:** open security groups and NACLs, internet-reachable interfaces, blackhole routes, overlapping CIDRs, unused default VPCs, Flow Logs not enabled
4. **Static reachability trace (A to B):** route tables, security groups, NACLs, Transit Gateway, peering, VPN, Direct Connect, internet and NAT gateways, VPC endpoints and Network Firewall. Anything that cannot be evaluated statically is reported as inconclusive, not guessed
5. UI/UX settings, reduced motion, optional local cache and restore-last-view
6. Optional: scan history, VPC Flow Logs analysis

## Project layout
```
app/                web application (React, TypeScript, Vite)
app/docs/           setup, visual and rule guides, IAM and CloudFront policies
docker/             Dockerfile, nginx config, runtime config script, build-image.sh
docker-compose.yml  compose equivalent of the run command
docs/               checkpoint log, project notes (CLAUDE.md) and README screenshots (images/)
.github/workflows/  CI
references/         optional, git-ignored: clone upstream here to compare
```

## Credits
Based on the work of the authors of aws-samples/sample-network-resilience-agent (MIT-0). See `NOTICE`.

## License
Apache License 2.0. See `LICENSE`.

The Docker image carries `LICENSE`, `NOTICE` and the third-party license texts in `/usr/share/licenses/network-visualizer-for-aws/`.

## Contributing
Issues and pull requests are welcome. Keep changes small, tested and dependency-light. Commit messages and PR titles follow [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/), for example `fix(sso): use portal URL for sign-in` (see `docs/CLAUDE.md`).
