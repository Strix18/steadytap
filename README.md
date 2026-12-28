# SteadyTap

An MCP server that lets an AI agent use an Android phone, and catches the taps that would land in the wrong place.

Agents read a screen, think for a few seconds, then tap. If the list scrolled or a banner appeared in between, the old coordinates now point at something else. SteadyTap reads the screen again before every tap and finds the same element by its name, id and type.

## What it does

- **Finds the element again before tapping.** If it is gone, or two elements match equally well, it does not tap and says why.
- **Waits for the screen to settle**, until two reads in a row match.
- **Reports taps that did nothing** instead of assuming success.
- **Asks a person before risky taps** such as pay, delete or send. The agent cannot approve these itself. If the MCP client cannot ask a person, the tap is blocked.
- **Hides password fields** and refuses to type into them.
- **Keeps a trace** of every step, result and time.

Tools: `read_screen`, `tap`, `type_text`, `scroll`, `press`, `open_app`, `get_trace`.

## Result on a real phone

Tested on a Pixel 10a with Android 17, through a real MCP client, on 28 December 2026. For each of four rows in the Settings app, the test read the screen, scrolled the list a little, then tapped.

| | Opened the right page |
|---|---|
| Tapping the old coordinates | 0 of 4 |
| SteadyTap | 4 of 4 |

This is a small test, and it moves the list on purpose, so old coordinates are expected to fail. It shows the recovery works, not how often lists move in normal use. SteadyTap is also slow: a typical tap took 7.5 seconds, most likely because of the repeated screen reads. Making that faster is the next job.

## Run it

You need Node 22 or newer, `adb`, and a phone with USB debugging on.

```
npm install
npm test
```

Then add it to your MCP client:

```json
{ "mcpServers": { "steadytap": { "command": "node", "args": ["/path/to/steadytap/dist/server.js"] } } }
```

Set `ADB_PATH` if `adb` is not on your PATH, and `ANDROID_SERIAL` if more than one device is connected. `npm run bench` repeats the test above. It only opens Settings pages and goes back.

## Limits

- Android only. It reads the accessibility tree, so games and some custom-drawn or protected screens show little or nothing.
- The risky-tap check looks at words, so it can miss one. Do not leave an agent alone with a phone that matters.
- Typing supports plain English characters only.

## How it was built

I set the goal and the safety rules and tested it on my own phone. Built with the help of Claude Code.
