/**
 * Sets the scene for the store's pictures, through the API the phone uses: the demo members log famous
 * paintings, all from the Met, whose pictures load anywhere. Chicago's site turns GitHub's machines away.
 *
 *     node mobile/store/stage.mjs http://localhost:3187
 *
 * Running it twice changes nothing: each sighting has an id of its own.
 */
const [base] = process.argv.slice(2);
const HERO = "wheat-field-with-cypresses-gogh";
const today = new Date().toISOString().slice(0, 10);

/** Who logged what, oldest first. The last one tops the feed. */
const LOGGED = [
  ["tom", "the-horse-fair-bonheur", 9],
  ["tom", "the-gulf-stream-homer", 10],
  ["tom", "young-woman-with-a-water-pitcher-vermeer", 10],
  ["elena", HERO, 8, "Better in winter light."],
  ["ines", HERO, 9, "Up close the paint stands off the canvas. Look at it from the side."],
  ["marcus", HERO, 7],
  ["jo", HERO, 10],
  ["tom", HERO, 10, "The sky does as much work as the trees. Went back twice in one visit."],
];
const FAVOURITES = [HERO, "the-gulf-stream-homer", "young-woman-with-a-water-pitcher-vermeer", "the-horse-fair-bonheur"];

async function call(path, { token, method = "GET", body } = {}) {
  const response = await fetch(`${base}/api/v1/${path}`, {
    method,
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { "content-type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

const tokens = {};
for (const handle of new Set(LOGGED.map(([member]) => member))) {
  tokens[handle] = (await call("session", { method: "POST", body: { identifier: handle, password: "verso-demo" } })).token;
}

for (const [handle, slug, rating, review] of LOGGED) {
  const { work, venue } = await call(`works/${slug}`, { token: tokens[handle] });
  await call("sightings", {
    token: tokens[handle],
    method: "POST",
    body: { clientUuid: `store-${handle}-${slug}`, workId: work.id, venueId: venue.id, seenOn: today, source: "capture", rating, review },
  });
}

const { profile } = await call("members/tom", { token: tokens.tom });
for (const { slug } of profile.favourites) await call(`works/${slug}/favourite`, { token: tokens.tom, method: "DELETE" });
for (const slug of FAVOURITES) await call(`works/${slug}/favourite`, { token: tokens.tom, method: "PUT" });
