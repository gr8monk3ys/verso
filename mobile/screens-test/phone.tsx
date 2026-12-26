import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { router } from "expo-router";
import { Alert } from "react-native";

/** What a person does with the phone, in words close to theirs. */

type Node = ReturnType<typeof screen.toJSON> | string;

let signal = true;
export const loseSignal = () => void (signal = false);
export const findSignal = () => void (signal = true);

// React Native's fetch needs a phone behind it.
const http = jest.requireActual<typeof import("node:http")>("node:http");
type Asked = { method?: string; headers?: Record<string, string>; body?: string };
global.fetch = ((url: string, { method, headers, body }: Asked = {}) =>
  new Promise((answer, fail) => {
    if (!signal) return fail(new TypeError("Network request failed"));
    // Node leaves the length off a DELETE.
    const length = body != null && { "content-length": String(Buffer.byteLength(body)) };
    const request = http.request(url, { method, headers: { ...headers, ...length } }, (response) => {
      let text = "";
      response.on("data", (part) => (text += part));
      response.on("end", () =>
        answer({ status: response.statusCode, ok: (response.statusCode ?? 500) < 400, json: async () => JSON.parse(text) as unknown, text: async () => text }),
      );
    });
    request.on("error", fail);
    request.end(body);
  })) as unknown as typeof fetch;

export async function openTheApp() {
  await renderRouter("./src/app");
  // renderRouter stops the clock; the server's answers take real time.
  jest.useRealTimers();
}

/** Under another screen or on another tab, so nobody sees it. */
const covered = (props: Record<string, unknown> = {}) => {
  const styles = [props.style].flat(9) as ({ display?: string } | null | undefined)[];
  return props["aria-hidden"] === true || props.activityState === 0 || styles.some((style) => style?.display === "none");
};

export function reads(node: Node | Node[] = screen.toJSON()): string[] {
  if (node == null) return [];
  if (typeof node === "string") return [node];
  if (Array.isArray(node)) return node.flatMap((child) => reads(child));
  return covered(node.props) ? [] : reads((node.children ?? []) as Node[]);
}

const matches = (words: string | RegExp, text: string) => (typeof words === "string" ? words === text : words.test(text));
const wait = (check: () => void) => waitFor(check, { timeout: 5_000, interval: 25 });
const lost = (what: string) => new Error(`${what} at ${screen.getPathname()}, which reads: ${reads().join(" | ").slice(0, 1500)}`);

/** Whole lines, as they read: a sentence made of several pieces is one line on the phone. */
export const sees = (words: string | RegExp) =>
  wait(() => {
    const said = reads();
    if (!said.some((text) => matches(words, text)) && !(words instanceof RegExp && words.test(said.join("")))) throw lost(`Nothing says ${words}`);
  });

export const seesNo = (words: string | RegExp) =>
  wait(() => {
    if (reads().some((text) => matches(words, text))) throw lost(`Something still says ${words}`);
  });

export const isAt = (path: string | RegExp) =>
  wait(() => {
    if (!matches(path, screen.getPathname())) throw lost(`Not at ${path} but`);
  });

/** Of several with one name. What is drawn last is on top. */
type Which = "first" | "last";
const ROLES = ["button", "link", "tab", "radio", "checkbox", "switch"] as const;
const controls = (name: string | RegExp) => ROLES.flatMap((role) => screen.queryAllByRole(role, { name }));

export const offers = (name: string | RegExp) =>
  wait(() => {
    if (!controls(name).length) throw lost(`Nothing to tap called ${name}`);
  });

/** Whether a control that can be on, like a like, says that it is. */
export const isOn = (name: string | RegExp, on = true, which: Which = "last") =>
  wait(() => {
    const state = controls(name).at(which === "first" ? 0 : -1)?.props.accessibilityState as { selected?: boolean; checked?: boolean } | undefined;
    if (Boolean(state?.selected ?? state?.checked) !== on) throw lost(`${name} is not ${on ? "on" : "off"}`);
  });

/** The number a control is named by, like the 28 of "28 followers". */
export async function count(name: RegExp) {
  await offers(name);
  return Number.parseInt(String(controls(name).at(-1)!.props.accessibilityLabel), 10);
}

export async function tap(name: string | RegExp, which: Which = "last") {
  await offers(name);
  const control = controls(name).at(which === "first" ? 0 : -1)!;
  // A switch hears of its new value, and nothing of a press.
  if (control.props.accessibilityRole === "switch") await fireEvent(control, "change", { nativeEvent: { value: !control.props.value } });
  else await fireEvent.press(control);
}

export async function types(label: string | RegExp, text: string) {
  await wait(() => {
    if (!screen.queryAllByLabelText(label).length) throw lost(`Nowhere to type ${label}`);
  });
  await fireEvent.changeText(screen.getAllByLabelText(label).at(-1)!, text);
}

export const goes = (path: string) => act(async () => router.push(path as never));

/** Every question the phone asks, answered by the words on one of its buttons. */
export function answers(replies: Record<string, string>) {
  const asked: string[] = [];
  jest.spyOn(Alert, "alert").mockImplementation((title, _message, buttons = []) => {
    asked.push(title);
    const reply = Object.entries(replies).find(([words]) => title.startsWith(words))?.[1];
    const button = buttons.find(({ text }) => text === reply);
    if (buttons.length && !button) throw new Error(`Nobody answers "${title}": ${buttons.map(({ text }) => text).join(", ")}`);
    button?.onPress?.();
  });
  return asked;
}

export async function signsIn(handle: string, password = "verso-demo") {
  await types("Handle or email", handle);
  await types("Password", password);
  await tap("Sign in");
  await sees("Recent");
}
