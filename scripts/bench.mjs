// Compares tapping old coordinates with tapping through SteadyTap after the list has moved.
// Uses ordinary Settings pages on a connected phone. It only opens pages and goes back.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { AdbPhone } from "../dist/adb.js";
import { centre, parseScreen } from "../dist/screen.js";

const ROWS = ["Network & internet", "Connected devices", "Apps", "Notifications", "Sound & vibration", "Display", "Display & touch", "Storage", "Battery", "Accessibility", "System", "Location"];
const ROUNDS = Number(process.argv[2] ?? 2);
const phone = new AdbPhone();
const client = new Client({ name: "steadytap-bench", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ["dist/server.js"], env: process.env }));

const call = async (name, args = {}) => {
  const out = await client.callTool({ name, arguments: args });
  const text = out.content[0].text;
  if (out.isError) throw new Error(text);
  return { text, result: /^Result: (.*)$/m.exec(text)?.[1] ?? "", screen: /^Screen (s\d+)/m.exec(text)?.[1] ?? "" };
};
const look = async () => parseScreen(await phone.dump());
const rowsOn = (s) => s.elements.filter((e) => e.clickable && ROWS.includes(e.name));

async function settingsHome() {
  await call("open_app", { app: "com.android.settings" });
  for (let i = 0; i < 5; i++) {
    if (rowsOn(await look()).length >= 3) break;
    await call("press", { key: "back" });
    await call("open_app", { app: "com.android.settings" });
  }
  for (let i = 0; i < 4; i++) if ((await call("scroll", { direction: "up" })).result === "no visible change") break;
}

const totals = { trials: 0, oldCoordinates: 0, steadytap: 0, refused: 0, wrongPage: 0 };
const times = [];
for (let round = 0; round < ROUNDS; round++) {
  await settingsHome();
  const names = rowsOn(await look()).map((e) => e.name);
  for (const name of names) {
    await settingsHome();
    const before = await call("read_screen");
    const seen = await look();
    const old = rowsOn(seen).find((e) => e.name === name);
    const ref = before.text.split("\n").find((l) => l.includes(`button "${name}`))?.split(" ")[0];
    if (!old || !ref) continue;
    await phone.swipe(500, 1500, 500, 1250, 500); // the list moves after the agent has read it
    await new Promise((r) => setTimeout(r, 800));
    const now = await look();
    const p = centre(old.bounds);
    const under = now.elements.find((e) => e.clickable && p.x >= e.bounds.left && p.x < e.bounds.right && p.y >= e.bounds.top && p.y < e.bounds.bottom);
    const start = Date.now();
    const out = await call("tap", { screen: before.screen, ref });
    times.push(Date.now() - start);
    const opened = out.result.includes("screen changed") && out.text.split("\n").slice(2).some((l) => l.includes(`"${name}`)) && rowsOn(await look()).length < 3;
    totals.trials++;
    if (under?.name === name) totals.oldCoordinates++;
    if (opened) totals.steadytap++;
    else if (out.result.startsWith("not tapped")) totals.refused++;
    else totals.wrongPage++;
    console.log(`${name}: old coordinates ${under?.name === name ? "hit" : "miss"}, SteadyTap ${opened ? "hit" : out.result}`);
  }
}
await settingsHome();
times.sort((a, b) => a - b);
console.log(JSON.stringify({ ...totals, medianTapMs: times[Math.floor(times.length / 2)] }));
await client.close();
