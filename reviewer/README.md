# Latlas Play reviewer for Windows 11

This program runs on your gaming PC. It uses Chrome, Node.js 22+ and the OpenAI Responses API. You don't need a webcam, a controller driver, a local AI model or an always-on server. The website and other players never need an API key.

## First run

1. Install current Chrome and Node.js LTS from https://nodejs.org. Extract the ZIP to a permanent folder on a local drive outside OneDrive. Open Latlas.cmd. Leave the files together.
2. Option 2 is free and separate from automated reviews. Connect each 8BitDo Ultimate 2 in Windows XInput mode using its receiver or USB. In Chrome press A on each controller and check all four slots. Use F11 on the JMGO. Windows Settings → System → Display → Advanced display should show 60 Hz. Start at 3840 × 2160. Try 2560 × 1440 for demanding games. The page measures its own frame callbacks and CSS viewport, not game FPS or projector signal. Individual games determine player count and resolution.
3. For automated play, enable billing for a separate API project, set budget alerts and create a key at https://platform.openai.com/api-keys. API usage is billed separately from ChatGPT. Never send the key in chat. Option 1 installs the pinned packages, checks Chrome with an offline fixture and saves your key via Windows DPAPI under %LOCALAPPDATA%\LatlasReviewer\api.key for your Windows account. Delete that file and revoke the key to remove access.
4. Choose 3 to list game IDs. Choose 4 and type bash or lego-sky to try one session. A test can cost money even if no rating is produced. Keep the PC plugged in, unlocked and Chrome visible. Do not use the test tab yourself. Close the test window to skip a game. Ctrl+C stops the run. Inspect option 9 for events.jsonl, sample frames, assessment.json and review.json or failure.json. The one-game test never publishes by itself. Its successful review is included in later publishing.
5. Option 5 processes the next batch. Option 6 creates a Windows Task Scheduler job named Latlas Play Reviewer for 10 AM local time when signed in. Change its time in Task Scheduler if needed. Keep this folder in place. Use option 7 to remove the schedule. A sleeping or locked PC can miss a run. No background service runs between sessions.

## Limits and privacy

By default a batch attempts two games, up to 85 API requests each, including the final review. At two successful games per day the initial 51 titles take at least 26 days. Each run refreshes the gallery additions and removals, prioritizes unattempted controller games, skips completed reviews and retries failures after seven days. A manual batch has its own limit. Change dailyLimit, skip (an array of IDs), retryDays and minutes in settings.json. For ten minutes use callsPerGame 150. These are request limits, not dollar caps. See https://openai.com/api/pricing/ for gpt-4.1-mini pricing. Logs include token totals for successful decisions.

A temporary Chrome profile runs third-party games. Keep Chrome updated. The agent receives the game's 1152 × 648 viewport roughly every five seconds plus recent observations. It sends those frames to OpenAI with store disabled. Standard API data handling still applies. No microphone, desktop capture or Windows input automation is used. Avoid personal information, sign-ins and real accounts. The agent is instructed to stop at payments, account prompts and online competitive play. These instructions are fallible. Supervise initial tests and exclude unsuitable titles using skip. Do not schedule a game that prohibits automation. This is a slow visual agent and can struggle with reflex games, cross-origin redirects, pointer lock and complex menus. It does not measure performance at 4K. For 1440p/4K couch play use normal Chrome outside review sessions.

The minimum five minutes are an estimate based on intervals between changing play frames after inputs, capped at 10 seconds per interval. Six observed responses, sample frames and a confident verdict are required. Timings include model latency. A simulated standard browser pad is injected for controller-listed titles. The simulated pad label requires three apparent responses. It does not certify hardware support. Scores are subjective. Relative weights are fun 35, controls 20, replay 15, visuals 15 and stability 10, normalized over 95. Audio is not evaluated. The original gallery scores stay visible until replaced.

## Publishing

Local only by default. Review runs/state.json before publication. To exclude a previously saved result from your next upload remove its entry from this file while the program is stopped. Keep it valid JSON. To retest a title use option 4. Treat local logs as private and periodically delete old evidence directories if disk usage grows.

Install GitHub CLI from https://cli.github.com and run gh auth login in a terminal with an account that can write Ecolando09/Airplane-Game. Option 8 offers publish once or automatic publication after batches. This writes scores, notes, game URLs, IDs, dates, observed seconds and simulated input counts to the public latlas-reviews branch in reviews.json. Review notes may contain mistakes. The tool does not publish screenshots or change game files. Turn auto publishing off with option 8 then O. To withdraw published reviews also edit the public feed and remove the local entries. Git history can retain published data.

After installing the updated gallery files on the server once, the gallery automatically loads that feed. Allow a few minutes for caching. No server key belongs in this folder.

## Diagnostics

Run npm test for synthetic tests and node smoke.mjs for an offline browser test. Neither needs an API key. If a game fails check chrome://gpu in normal Chrome, enable graphics acceleration, update NVIDIA drivers and select High performance for Chrome in Windows graphics settings. API errors stop the batch. Daily logs are in runs/daily.log.
