import { XMLParser } from "fast-xml-parser";

export interface Bounds { left: number; top: number; right: number; bottom: number }

export interface Element {
  ref: string;
  /** First visible text. Stays the same when a subtitle such as "56%" changes. */
  name: string;
  /** Every visible text inside the element. */
  label: string;
  id: string;
  type: string;
  bounds: Bounds;
  clickable: boolean;
  editable: boolean;
  password: boolean;
  enabled: boolean;
}

export interface Screen { app: string; elements: Element[] }

interface Node { node?: Node[]; [attribute: `@_${string}`]: string | undefined }

const parser = new XMLParser({
  ignoreAttributes: false,
  parseAttributeValue: false,
  isArray: (tag) => tag === "node",
});

export function parseBounds(value: string): Bounds | null {
  const m = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(value);
  if (!m) return null;
  const [left, top, right, bottom] = m.slice(1).map(Number) as [number, number, number, number];
  return right > left && bottom > top ? { left, top, right, bottom } : null;
}

export function centre(b: Bounds) {
  return { x: Math.round((b.left + b.right) / 2), y: Math.round((b.top + b.bottom) / 2) };
}

function ownText(n: Node): string {
  if (n["@_password"] === "true") return "[hidden password]";
  return (n["@_text"] || n["@_content-desc"] || "").replace(/\s+/g, " ").trim();
}

/** Text of a node and its children, without going into children that can be tapped themselves. */
function texts(n: Node, isRoot = true): string[] {
  if (!isRoot && n["@_clickable"] === "true") return [];
  const own = ownText(n);
  return [...(own ? [own] : []), ...(n.node ?? []).flatMap((c) => texts(c, false))];
}

/** Turns a uiautomator dump into the short list of things an agent can read or tap. */
export function parseScreen(xml: string): Screen {
  const root = parser.parse(xml)?.hierarchy as Node | undefined;
  if (!root) throw new Error("The phone did not return a readable screen.");
  const elements: Element[] = [];
  let app = "";

  const visit = (n: Node, insideClickable: boolean) => {
    const pkg = n["@_package"] ?? "";
    if (!app && pkg && pkg !== "com.android.systemui") app = pkg;
    const clickable = n["@_clickable"] === "true";
    const type = (n["@_class"] ?? "").split(".").pop() ?? "";
    const editable = type === "EditText";
    const parts = clickable ? texts(n) : ownText(n) ? [ownText(n)] : [];
    const bounds = parseBounds(n["@_bounds"] ?? "");
    const wanted = clickable || editable || (parts.length > 0 && !insideClickable);
    if (bounds && wanted && pkg !== "com.android.systemui") {
      elements.push({
        ref: `e${elements.length + 1}`,
        name: parts[0] ?? "",
        label: parts.join(" / "),
        id: n["@_resource-id"] ?? "",
        type, bounds, clickable, editable,
        password: n["@_password"] === "true",
        enabled: n["@_enabled"] !== "false",
      });
    }
    for (const child of n.node ?? []) visit(child, insideClickable || clickable);
  };
  for (const n of root.node ?? []) visit(n, false);
  return { app, elements };
}

/** Same string means nothing visible changed. */
export function fingerprint(s: Screen): string {
  return JSON.stringify([s.app, s.elements.map((e) => [e.label, e.id, e.type, Object.values(e.bounds)])]);
}
