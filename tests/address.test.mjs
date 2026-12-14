import test from "node:test";
import assert from "node:assert/strict";
import { plainAddress } from "../src/lib/address.mjs";
import { sendMail } from "../src/lib/mailer.mjs";

test("one plain address is accepted, trimmed and lower-cased", () => {
  assert.equal(plainAddress("ada@example.test"), "ada@example.test");
  assert.equal(plainAddress("  Ada.Lovelace+verso@Mail.Example.org \n"), "ada.lovelace+verso@mail.example.org");
  assert.equal(plainAddress("o'brien_1@a-b.co"), "o'brien_1@a-b.co");
});

test("anything a mail provider could read as more than one recipient, or as none, is refused", () => {
  const refused = [
    "",
    "ada",
    "ada@",
    "@example.test",
    "ada@localhost",
    "ada@example.test, eve@elsewhere.test",
    "ada@example.test,eve@elsewhere.test",
    "ada@example.test; eve@elsewhere.test",
    "ada@example.test eve@elsewhere.test",
    "Ada <ada@example.test>",
    "<ada@example.test>",
    '"ada, eve@elsewhere.test"@example.test',
    "ada@example.test\neve@elsewhere.test",
    "ada@example.test\r\nBcc: eve@elsewhere.test",
    "ada@exam ple.test",
    "ada@@example.test",
    "ada@example..test",
    "ada@-example.test",
    `${"a".repeat(250)}@example.test`,
    null,
    undefined,
  ];
  for (const value of refused) assert.equal(plainAddress(value), null, JSON.stringify(value));
});

test("whatever is typed, what comes back is null or one address with no separator in it", () => {
  let state = 7;
  const next = (n) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state % n;
  };
  const names = ["ada", "Eve.B", "o'brien", "x+tag"];
  const domains = ["example.test", "Mail.Example.org", "a-b.co"];
  const pieces = ["@", ".", ",", ";", " ", "<", ">", '"', "\n", "\t", "-", "a", "eve@elsewhere.test"];
  let accepted = 0;
  let refused = 0;
  for (let round = 0; round < 3000; round++) {
    // A real address with up to two stray pieces dropped into it.
    let typed = `${names[next(names.length)]}@${domains[next(domains.length)]}`;
    for (let strays = next(3); strays > 0; strays--) {
      const at = next(typed.length + 1);
      typed = typed.slice(0, at) + pieces[next(pieces.length)] + typed.slice(at);
    }
    const address = plainAddress(typed);
    if (address === null) {
      refused++;
      continue;
    }
    accepted++;
    assert.doesNotMatch(address, /[\s,;<>"]/, typed);
    assert.equal(address.split("@").length, 2, typed);
    assert.equal(address, typed.trim().toLowerCase());
  }
  assert.ok(refused > 500, `only ${refused} refused: the run proves little`);
  assert.ok(accepted > 500, `only ${accepted} accepted: the run proves little`);
});

test("the mailer hands nothing off for a recipient that is not one plain address", async () => {
  const before = process.env.VERSO_MAIL;
  process.env.VERSO_MAIL = "none";
  try {
    const mail = { subject: "s", text: "t" };
    assert.equal(await sendMail({ ...mail, to: "ada@example.test" }), true);
    assert.equal(await sendMail({ ...mail, to: "ada@example.test, eve@elsewhere.test" }), false);
    assert.equal(await sendMail({ ...mail, to: "Ada <ada@example.test>" }), false);
  } finally {
    if (before === undefined) delete process.env.VERSO_MAIL;
    else process.env.VERSO_MAIL = before;
  }
});
