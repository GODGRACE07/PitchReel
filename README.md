# PitchReel

PitchReel turns a public GitHub project and its live website into an evidence-led, narrated product demonstration. The application keeps the existing React/Vite experience, local Playwright capture and FFmpeg export, and a Cloudflare Worker backend for hosted use.

## Provider architecture

- **Project understanding and script writing:** Cloudflare Workers AI using `@cf/zai-org/glm-4.7-flash` through the native `AI` Worker binding. No separate Workers AI API key is required. Local `wrangler dev` uses a remote AI binding, so text inference still calls Cloudflare and uses the account's Workers AI allowance.
- **Narration:** Speechify API, Simba 3.5, with an English shared voice selected from Speechify's live voice catalogue. PitchReel passes the selected voice's English locale to synthesis. The API returns MP3 audio, actual billable character count and speech marks used for caption timing.
- **Website capture:** local Playwright/Chromium in the Windows development workflow; Cloudflare Browser Run in the deployed Worker workflow.
- **Video composition:** canvas-based 16:9 two-minute composition in the browser. The local Node API can convert WebM to MP4 with the bundled `ffmpeg-static` binary. A Cloudflare Worker deployment does not include FFmpeg; when a browser cannot record MP4 natively, the hosted-only export may remain WebM.

## Narration and usage policy

The script generator targets **1,300–1,700 characters (normally around 190–220 spoken words)** and the Worker rejects narration longer than 1,700 Unicode code points. This is a planning range, not a promise of exactly two minutes of spoken audio: voice pace and punctuation affect duration. PitchReel measures the returned Speechify duration, uses Speechify's speech marks for word-synchronized captions, and renders a 120-second video timeline. A short narration is followed by a closing visual rather than speeding up the voice.

Speechify's current developer pricing page lists 500,000 free characters in total, with **333,000 characters specifically for Simba 3.5**. PitchReel therefore enforces a lower internal ceiling of **300,000 billable characters per UTC month**. At five videos per day and 1,700 billable characters each, a 31-day month would use at most 263,500 characters, leaving 36,500 characters for tests and retries. The Worker also enforces a shared maximum of **five narration generations per UTC day** across the deployment. These are application guardrails, not a guarantee of Speechify or Cloudflare availability. Speechify's own workspace allowance and Cloudflare Workers AI/Browser Run plan limits still apply. A failed TTS request releases its reserved slot; a successful request is counted using the provider's returned billable character count.

The five-video limit is shared by all users of the same deployment, not five videos per user. Protect the deployment if it is shared publicly: a visitor can use one of the shared generation slots.

## Requirements

- Windows 10/11 and **Node.js 22.12 or newer** (npm is included with Node.js).
- A Cloudflare account that can use Workers AI, Workers, Durable Objects and Browser Run for the hosted edition.
- A Speechify API account and API key for Simba 3.5.
- Internet access for npm packages, Playwright Chromium, Cloudflare and Speechify.

No local AI model is downloaded. The user's computer is used for browser capture, video composition, and local FFmpeg conversion only.

## One-time setup on Windows

1. Extract this ZIP into a folder such as `C:\Users\<you>\Downloads\PitchReel_Production`.
2. Open the extracted project folder in File Explorer.
3. Double-click **`SETUP_PITCHREEL.cmd`**. It launches the PowerShell setup with a process-scoped execution-policy bypass, so you do not need to type setup commands. You can also run `SETUP_PITCHREEL.ps1` directly from PowerShell.
4. The setup script checks Node, installs packages and Chromium, signs Wrangler into Cloudflare if needed, then asks for your Speechify key in a hidden secure prompt.
5. It stores the key in the ignored local `.dev.vars` file. The file is necessary for local Wrangler development and is not included in the ZIP or frontend bundle. On deployment, Wrangler uploads it as an encrypted Worker secret when you approve deployment.
6. The script runs type checks, production build, Worker runtime tests, mocked API/regression tests, local FFmpeg conversion and browser checks. It then offers a live Cloudflare AI/Speechify check. Deployment is only offered after a live AI script call and a real Speechify MP3 sample both pass.

Do not paste the Speechify key into chat, a source file, a terminal command, or a screenshot. The setup script never prints it.

## Start PitchReel

After setup, double-click **`START_PITCHREEL.cmd`** (or run `START_PITCHREEL.ps1` from PowerShell). It starts:

- Local Wrangler Worker at `http://127.0.0.1:8787` for Cloudflare Workers AI and Speechify.
- Local Node API at `http://127.0.0.1:4174` for Playwright website capture and FFmpeg conversion.
- Vite app at `http://localhost:5173`.

Open `http://localhost:5173` in Chrome or Edge. Keep the PowerShell window open while using PitchReel. Press Ctrl+C in that window to stop the services.

## Deploy the hosted version

The setup script offers deployment after the build and checks. If you skipped it, open PowerShell in the project folder and run:

```powershell
npx wrangler deploy --secrets-file .dev.vars
```

This publishes the built static assets and Worker, applies the configured Durable Object migration, and uploads `SPEECHIFY_API_KEY` as an encrypted Worker secret. Do not commit `.dev.vars`. Verify the deployed Worker URL and its health endpoint before sharing the site. Cloudflare Browser Run must be available to the account for hosted capture.

## Configuration

| File / setting | Purpose |
|---|---|
| `wrangler.toml` `[ai]` | Native Cloudflare Workers AI binding (`AI`) with remote inference during local Wrangler development. |
| `wrangler.toml` `[secrets]` | Requires `SPEECHIFY_API_KEY` for local Worker startup and Cloudflare deployment; the value itself is stored only in `.dev.vars` or a Cloudflare Worker secret. |
| `wrangler.toml` Durable Object binding | Shared daily/monthly narration quota (`UsageQuota`). |
| `.dev.vars` | Local Speechify API secret; ignored by Git and excluded from this source package. |
| `SPEECHIFY_API_KEY` | Encrypted Worker secret in the deployed Cloudflare environment. |
| `FFMPEG_PATH` | Optional path to a system FFmpeg binary if the bundled `ffmpeg-static` binary is unavailable. |
| `API_HOST`, `API_PORT` | Local Node API bind host/port; the supplied developer launcher uses loopback. |

`GROQ_API_KEY` and Gemini values are not required for the new primary flow. Older Groq helper modules and regression tests remain in the source for reference but are not the configured narration provider.

## Automated checks

- `npm run typecheck` checks the React/Vite TypeScript projects and Cloudflare Worker source.
- `npm run build` runs type checks and builds the Vite production assets.
- `npm run test:smoke` covers local API health, GitHub URL validation, narration bounds, private-network capture blocking, video payload validation and local rate limiting.
- `npm run test:groq` retains mocked tests for the legacy Groq/Orpheus helpers.
- `npm run test:worker` runs the Cloudflare Worker handler against mocked Workers AI and Speechify services, including MP3 metadata and five-per-day quota enforcement. It does not make real provider requests.
- `npm run test:integrations` verifies Node-to-Worker API proxy contracts with a mock Worker. It does not make a real provider request.
- `npm run test:media` generates a short test WebM and verifies the real FFmpeg WebM-to-MP4 conversion path.
- `npm run test:browser` checks desktop route rendering and mobile navigation/overflow in headless Chromium.

The setup script can additionally make a real Workers AI script-generation call, query the Speechify voice catalogue, and (only after a separate confirmation) generate a short Speechify MP3 sample. Live requests consume the respective provider allowance.

## Known limitations and honest acceptance criteria

- The setup and mocked tests cannot prove access to your specific Cloudflare or Speechify account. The live checks run only after you sign in and enter the key on your computer.
- Workers AI's `AI` binding is remote-only during local development and uses Cloudflare account quota even though the app runs on your computer. Cloudflare's published Free allocation is 10,000 Neurons per day; repository-analysis and script-writing calls both consume this separate account-level allowance. Exceeding the daily Free allocation causes further inference requests to fail until the daily reset.
- The two-minute target is the rendered video duration; narration duration varies. PitchReel measures the real TTS audio and does not artificially speed it up.
- The capture workflow takes genuine screenshots of live pages. The current video composer animates these captures; it is not a full interactive screen-recording of every website click or user session.
- **Cloudflare Workers Free Browser Run is limited to 10 browser minutes per day across the account**, with a 60-second browser timeout. Hosted website capture shares that account limit, so five hosted captures per day are a target, not a guarantee; slow or bot-protected websites may use the allowance quickly. The local Windows workflow uses Playwright/Chromium on the user's own computer and does not consume Cloudflare Browser Run minutes.
- On the hosted Worker, FFmpeg is not available. The local setup is the reliable path for MP4 conversion on a Windows builder machine; a hosted browser may download WebM if MP4 recording is not supported by that browser.
- Current published limits checked on 15 December 2026: Speechify Free gives Simba 3.5 up to 333,000 characters/month; Workers AI Free provides 10,000 Neurons/day; Browser Run Free provides 10 browser minutes/day. These limits are account-wide and may change. Confirm the dashboards before a public event launch.
- The global five-narration limit is shared across everyone using the deployment. It is a basic demo quota, not per-user authentication or abuse-proof billing isolation.

For a hackathon acceptance run, generate one real project analysis, review the script for factual accuracy, inspect the captured pages, generate a short voice sample, then generate one complete two-minute video and check the exported file in a desktop and phone video player.
