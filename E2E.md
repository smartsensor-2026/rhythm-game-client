# Local full-match E2E test

The E2E test runs the browser client against a local in-memory signaling server
and a host-built copy of the real `rtc-bridge-go` binary. The Python mock
Arduino replays a complete P1-win match through the bridge's JSON Lines input.
No Arduino hardware, Vercel deployment, or Turso credentials are required.

Requirements:

- Node.js and npm
- Go
- Python 3
- Chromium installed for Playwright

From this directory, install dependencies and the browser once:

```powershell
npm install
npx playwright install chromium
```

Run the end-to-end match:

```powershell
npm run test:e2e
```

The runner builds `rtc-bridge-go` into a temporary directory, starts local
signaling and Vite servers, connects Chromium using the generated two-character
room code, and checks that P1 wins with P2 at 0 HP. Temporary binaries and
local servers are cleaned up when the test exits.

The mock scenario can also be inspected without WebRTC:

```powershell
python ..\rhythm-game\python\mock_device.py --scenario p1-wins --jsonl
```
