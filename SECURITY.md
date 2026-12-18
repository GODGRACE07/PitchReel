# Security notes

## Safeguards included

- Speechify credentials are entered using a hidden PowerShell prompt and stored in a local `.dev.vars` file ignored by Git. The setup script does not print or transmit the key to ChatGPT.
- The deployed Worker receives `SPEECHIFY_API_KEY` as a Cloudflare encrypted secret using Wrangler's `--secrets-file` support. Wrangler's `secrets.required` configuration rejects deployments without this secret. The key is never sent to the React frontend.
- Cloudflare Workers AI is called through the native `AI` binding; no Cloudflare API token is embedded in application code.
- GitHub repository analysis accepts only HTTPS `github.com` repository URLs, avoids common secret file paths, redacts common credential patterns, and bounds the amount of source code sent to the text model.
- Website capture blocks loopback, private and reserved network addresses and validates resolved host addresses before navigation. This is defense in depth, not a guarantee against every possible DNS rebinding or browser exploit.
- Worker endpoints use per-IP Cloudflare rate limits; TTS also uses a single Durable Object to serialize a shared five-successful-narration-per-UTC-day quota and a 300,000-character monthly app budget, below the published Simba 3.5 free allocation.
- Request bodies and narration lengths are bounded. Provider errors are surfaced without returning API keys.
- Local API binds to `127.0.0.1` by default. Local development secrets are not exposed through Vite environment variables.
- Video conversion invokes FFmpeg with an argument array and `shell: false`, uses a temporary directory, bounds payload size and removes temporary files after conversion.

## Important residual risks

- The daily limit is global to the deployment. It is not per-user identity, authentication or billing-grade protection. A malicious visitor can consume shared slots before judges/users do.
- Per-IP limits are guardrails and may be bypassed by distributed traffic. Add Cloudflare Turnstile, authenticated access or a controlled invitation flow before opening a high-traffic public service.
- The app sends selected public repository text and site metadata to Cloudflare Workers AI. Do not use it with private repositories, secrets or code the user is not authorized to submit.
- Website screenshots can contain information visible on public pages. Users should review the screenshots and script before sharing an exported video.
- Cloudflare Browser Run, Workers AI and Speechify have provider-level quotas, terms and plan limits that are outside PitchReel's internal counters.
- The public Worker cannot run the local FFmpeg converter. Depending on browser support, hosted export may be WebM rather than MP4.
- No formal penetration test, abuse simulation, multi-user load test or full production acceptance test has been performed in this source package.

## Before a public launch

1. Keep Speechify keys exclusively in Worker secrets; rotate the key if it is ever exposed.
2. Configure a suitable Cloudflare rate-limiting / Turnstile / access policy, and decide how to protect the global demo allowance from slot exhaustion.
3. Check Cloudflare Workers AI and Browser Run limits and Speechify workspace limits, and configure usage alerts where available.
4. Test the deployed `/api/health`, project analysis, real screenshot capture and a single short Speechify generation. Check that no key is present in browser source maps, network responses or logs.
5. Test website capture against representative hosts (Vercel, Cloudflare Pages, Netlify and custom domains) and inspect whether strict network filtering blocks any required third-party assets.
6. Review every generated script and every capture before sharing. Treat repository files, README text and site content as untrusted input, not model instructions.
