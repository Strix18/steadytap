import type { Phone } from "./adb.js";
import { isRisky, resolve } from "./resolve.js";
import { centre, fingerprint, parseScreen, type Element, type Screen } from "./screen.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface TraceEntry { step: number; action: string; result: string; ms: number }
export type Approve = (question: string) => Promise<boolean>;

/** Holds the screens an agent has seen, so each later tap can be checked against what it saw. */
export class PhoneAgent {
  private screens = new Map<string, Screen>();
  private count = 0;
  readonly trace: TraceEntry[] = [];

  constructor(private phone: Phone, private approve: Approve, private settleMs = 6000) {}

  private remember(screen: Screen) {
    const id = `s${++this.count}`;
    this.screens.set(id, screen);
    if (this.screens.size > 20) this.screens.delete(this.screens.keys().next().value!);
    return { id, screen };
  }

  private async look() { return parseScreen(await this.phone.dump()); }

  /** Reads until two reads in a row match, so an agent never plans from a half-finished animation. */
  private async settled(): Promise<{ screen: Screen; stable: boolean }> {
    const deadline = Date.now() + this.settleMs;
    let screen = await this.look();
    while (Date.now() < deadline) {
      await sleep(120);
      const next = await this.look();
      if (fingerprint(next) === fingerprint(screen)) return { screen: next, stable: true };
      screen = next;
    }
    return { screen, stable: false };
  }

  private async log<T extends { result: string }>(action: string, work: () => Promise<T>): Promise<T> {
    const start = Date.now();
    const add = (result: string) => this.trace.push({ step: this.trace.length + 1, action, result, ms: Date.now() - start });
    try {
      const out = await work();
      add(out.result);
      return out;
    } catch (error) {
      add(`error: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  read() {
    return this.log("read_screen", async () => {
      const { screen, stable } = await this.settled();
      return { ...this.remember(screen), result: stable ? "ok" : "still moving" };
    });
  }

  private lookUp(screenId: string, ref: string): { before: Screen; target: Element } {
    const before = this.screens.get(screenId);
    if (!before) throw new Error(`Screen ${screenId} is unknown or too old. Read the screen again.`);
    const target = before.elements.find((e) => e.ref === ref);
    if (!target) throw new Error(`${ref} is not on screen ${screenId}.`);
    return { before, target };
  }

  /** Re-finds the element right before touching it, then checks that the tap did something. */
  private async tapElement(screenId: string, ref: string) {
    const { before, target } = this.lookUp(screenId, ref);
    let now = await this.look();
    let found = resolve(target, before, now);
    if (found.status === "found" && isRisky(found.element)) {
      if (!(await this.approve(`Allow the agent to tap "${found.element.label || found.element.id}" in ${now.app}?`))) {
        return { result: "blocked: needs a person's approval", ...this.remember(now) };
      }
      // Approval can take a while, so check again before tapping.
      now = await this.look();
      found = resolve(target, before, now);
    }
    if (found.status !== "found") return { result: `not tapped, ${found.status}: ${found.reason}`, ...this.remember(now) };
    if (!found.element.enabled) return { result: "not tapped: it is disabled", ...this.remember(now) };

    const point = centre(found.element.bounds);
    await this.phone.tap(point.x, point.y);
    const after = await this.settled();
    const changed = fingerprint(after.screen) !== fingerprint(now);
    const where = found.moved ? "tapped at its new position" : "tapped";
    return { result: `${where}, ${changed ? "screen changed" : "no visible change"}`, ...this.remember(after.screen) };
  }

  tap(screenId: string, ref: string) {
    return this.log(`tap ${screenId}/${ref}`, () => this.tapElement(screenId, ref));
  }

  type(screenId: string, ref: string, text: string) {
    return this.log(`type_text ${screenId}/${ref}`, async () => {
      const { target } = this.lookUp(screenId, ref);
      if (!target.editable) throw new Error(`${ref} is not a text field.`);
      if (target.password) throw new Error("Password fields are off limits. Ask the person to type it.");
      const tapped = await this.tapElement(screenId, ref);
      if (!tapped.result.startsWith("tapped")) return tapped;
      await this.phone.type(text);
      const { screen } = await this.settled();
      return { result: "typed", ...this.remember(screen) };
    });
  }

  scroll(direction: "up" | "down") {
    return this.log(`scroll ${direction}`, async () => {
      const before = await this.look();
      const right = Math.max(...before.elements.map((e) => e.bounds.right), 1);
      const bottom = Math.max(...before.elements.map((e) => e.bounds.bottom), 1);
      const [from, to] = direction === "down" ? [0.7, 0.35] : [0.35, 0.7];
      await this.phone.swipe(right / 2, bottom * from, right / 2, bottom * to, 350);
      const { screen } = await this.settled();
      const moved = fingerprint(screen) !== fingerprint(before);
      return { result: moved ? "scrolled" : "no visible change", ...this.remember(screen) };
    });
  }

  press(key: "back" | "home" | "enter") {
    return this.log(`press ${key}`, async () => {
      await this.phone.key(`KEYCODE_${key.toUpperCase()}`);
      const { screen } = await this.settled();
      return { result: "pressed", ...this.remember(screen) };
    });
  }

  open(app: string) {
    return this.log(`open_app ${app}`, async () => {
      await this.phone.open(app);
      const { screen } = await this.settled();
      return { result: screen.app === app ? "opened" : `not opened, showing ${screen.app}`, ...this.remember(screen) };
    });
  }
}

export function describe(out: { result: string; id: string; screen: Screen }): string {
  const lines = out.screen.elements.map((e) => {
    const kind = e.editable ? "field" : e.clickable ? "button" : "text";
    return `${e.ref} ${kind} "${e.label || e.id.split("/").pop() || "no label"}"${e.enabled ? "" : " (disabled)"}`;
  });
  return `Result: ${out.result}\nScreen ${out.id} in ${out.screen.app}\n${lines.join("\n")}`;
}
