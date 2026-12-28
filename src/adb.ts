import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

/** `adb shell` joins its arguments into one command, so anything variable must be quoted for the phone's shell. */
export const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

export interface Phone {
  dump(): Promise<string>;
  tap(x: number, y: number): Promise<void>;
  swipe(x1: number, y1: number, x2: number, y2: number, ms: number): Promise<void>;
  type(text: string): Promise<void>;
  key(code: string): Promise<void>;
  open(app: string): Promise<void>;
}

export class AdbPhone implements Phone {
  constructor(private serial = process.env.ANDROID_SERIAL, private adb = process.env.ADB_PATH ?? "adb") {}

  private async exec(args: string[]): Promise<string> {
    const target = this.serial ? ["-s", this.serial] : [];
    const { stdout } = await run(this.adb, [...target, ...args], { timeout: 20_000, maxBuffer: 20_000_000, windowsHide: true });
    return stdout;
  }

  private shell(command: string) { return this.exec(["shell", command]); }

  async dump(): Promise<string> {
    let last = "";
    for (let attempt = 0; attempt < 3; attempt++) {
      last = await this.exec(["exec-out", "uiautomator", "dump", "/dev/tty"]);
      const end = last.lastIndexOf("</hierarchy>");
      const start = last.indexOf("<?xml");
      if (start >= 0 && end > start) return last.slice(start, end + "</hierarchy>".length);
    }
    throw new Error(`Could not read the screen. It may be animating or protected. adb said: ${last.slice(0, 160)}`);
  }

  async tap(x: number, y: number) { await this.shell(`input tap ${Math.round(x)} ${Math.round(y)}`); }

  async swipe(x1: number, y1: number, x2: number, y2: number, ms: number) {
    await this.shell(`input swipe ${[x1, y1, x2, y2, ms].map(Math.round).join(" ")}`);
  }

  async type(text: string) {
    if (!/^[\x20-\x7e]+$/.test(text)) throw new Error("Android's input command only types plain English characters.");
    if (text.includes("%s")) throw new Error('Text containing "%s" is not supported: Android turns it into a space.');
    await this.shell(`input text ${quote(text.replaceAll(" ", "%s"))}`);
  }

  async key(code: string) { await this.shell(`input keyevent ${quote(code)}`); }

  async open(app: string) {
    if (!/^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/.test(app)) throw new Error(`"${app}" is not an app package name.`);
    await this.shell(`monkey -p ${app} -c android.intent.category.LAUNCHER 1`);
  }
}
