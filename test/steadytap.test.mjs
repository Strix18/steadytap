import assert from "node:assert/strict";
import { test } from "node:test";
import { quote } from "../dist/adb.js";
import { PhoneAgent } from "../dist/agent.js";
import { parseBounds, parseScreen } from "../dist/screen.js";
import { isRisky, resolve } from "../dist/resolve.js";

const row = (name, top, { sub = "", id = "app:id/row", cls = "android.widget.LinearLayout", extra = "" } = {}) =>
  `<node class="${cls}" package="app" resource-id="${id}" clickable="true" enabled="true" bounds="[0,${top}][1000,${top + 100}]" text="" ${extra}>` +
  `<node class="android.widget.TextView" package="app" clickable="false" text="${name}" bounds="[10,${top}][500,${top + 50}]"/>` +
  (sub ? `<node class="android.widget.TextView" package="app" clickable="false" text="${sub}" bounds="[10,${top + 50}][500,${top + 100}]"/>` : "") + `</node>`;
const xml = (...rows) => `<?xml version='1.0'?><hierarchy rotation="0">${rows.join("")}</hierarchy>`;
const pick = (s, name) => s.elements.find((e) => e.name === name);

/** A pretend phone. Each tap is recorded and can change the screen. */
function fakePhone(first, onTap = () => {}) {
  const phone = { screen: first, taps: [], typed: [], dump: async () => phone.screen,
    tap: async (x, y) => { phone.taps.push([x, y]); onTap(phone); },
    swipe: async () => {}, type: async (t) => { phone.typed.push(t); }, key: async () => {}, open: async () => {} };
  return phone;
}
const yes = async () => true;
const no = async () => false;

test("a row is one element with its subtitle in the label", () => {
  const s = parseScreen(xml(row("Battery", 0, { sub: "56%" })));
  assert.equal(s.elements.length, 1);
  assert.equal(s.elements[0].name, "Battery");
  assert.equal(s.elements[0].label, "Battery / 56%");
});

test("empty and malformed bounds are ignored", () => {
  assert.equal(parseBounds("[0,0][0,0]"), null);
  assert.equal(parseBounds("nonsense"), null);
});

test("an element that moved is tapped at its new position", async () => {
  const phone = fakePhone(xml(row("Wi-Fi", 0), row("Battery", 100)), (p) => { p.screen = xml(row("Battery page", 0)); });
  const agent = new PhoneAgent(phone, yes, 500);
  const { id, screen } = await agent.read();
  phone.screen = xml(row("New banner", 0), row("Wi-Fi", 100), row("Battery", 200));
  const out = await agent.tap(id, pick(screen, "Battery").ref);
  assert.deepEqual(phone.taps, [[500, 250]]);
  assert.equal(out.result, "tapped at its new position, screen changed");
});

test("a changed subtitle still matches", () => {
  const a = parseScreen(xml(row("Battery", 0, { sub: "56%" })));
  const b = parseScreen(xml(row("Battery", 0, { sub: "55%" })));
  assert.equal(resolve(a.elements[0], a, b).status, "found");
});

test("nothing is tapped when the element is gone", async () => {
  const phone = fakePhone(xml(row("Wi-Fi", 0), row("Battery", 100)));
  const agent = new PhoneAgent(phone, yes, 500);
  const { id, screen } = await agent.read();
  phone.screen = xml(row("Wi-Fi", 0), row("Sound", 100));
  const out = await agent.tap(id, pick(screen, "Battery").ref);
  assert.match(out.result, /^not tapped, gone/);
  assert.equal(phone.taps.length, 0);
});

test("two equal matches are refused after the screen changes", () => {
  const a = parseScreen(xml(row("Add", 0), row("Add", 100)));
  const b = parseScreen(xml(row("Add", 50), row("Add", 150)));
  assert.equal(resolve(a.elements[1], a, b).status, "ambiguous");
  assert.equal(resolve(a.elements[1], a, a).status, "found");
});

test("a tap that does nothing is reported", async () => {
  const phone = fakePhone(xml(row("Wi-Fi", 0)));
  const agent = new PhoneAgent(phone, yes, 500);
  const { id } = await agent.read();
  assert.equal((await agent.tap(id, "e1")).result, "tapped, no visible change");
});

test("risky taps need a person", async () => {
  const phone = fakePhone(xml(row("Pay now", 0)));
  const agent = new PhoneAgent(phone, no, 500);
  const { id } = await agent.read();
  assert.match((await agent.tap(id, "e1")).result, /^blocked/);
  assert.equal(phone.taps.length, 0);
  assert.equal(isRisky(pick(parseScreen(xml(row("Display", 0))), "Display")), false);
});

test("a risky element that moves during approval is tapped where it is now", async () => {
  const phone = fakePhone(xml(row("Delete", 0)));
  const agent = new PhoneAgent(phone, async () => { phone.screen = xml(row("Banner", 0), row("Delete", 100)); return true; }, 500);
  const { id } = await agent.read();
  await agent.tap(id, "e1");
  assert.deepEqual(phone.taps, [[500, 150]]);
});

test("password fields are hidden and refused", async () => {
  const field = `<node class="android.widget.EditText" package="app" clickable="true" password="true" text="hunter2" bounds="[0,0][100,100]"/>`;
  const phone = fakePhone(xml(field));
  const agent = new PhoneAgent(phone, yes, 500);
  const { id, screen } = await agent.read();
  assert.ok(!JSON.stringify(screen).includes("hunter2"));
  await assert.rejects(agent.type(id, "e1", "x"), /off limits/);
  assert.equal(phone.taps.length, 0);
});

test("text is quoted for the phone's shell", () => {
  assert.equal(quote("a'; reboot; '"), `'a'\\''; reboot; '\\'''`);
});
