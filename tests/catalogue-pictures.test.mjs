import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { testDb, addVenue } from "./helpers.mjs";
import { readNdjsonGz, seedCatalogue, seedVenues } from "../scripts/lib/catalogue.mjs";
import { metImage } from "../scripts/ingest/met-images.mjs";
import { cityName, commonsImage, commonsPictures, outOfCopyright, toWorldRecords } from "../scripts/ingest/world.mjs";

const met = (extra = {}) => ({
  source: "met", sourceId: "436535", accession: "93.1", title: "Wheat Field with Cypresses",
  artistDisplay: "Vincent van Gogh", artistSort: "Gogh, Vincent van", wikidataQid: "Q1",
  artistQid: "Q5582", dateDisplay: "1889", dateBegin: 1889, dateEnd: 1889, gallery: "825",
  isPublicDomain: true, venueSlug: "met", ...extra,
});
const image = {
  imageUrl: "https://images.metmuseum.org/CRDImages/ep/web-large/DT1567.jpg",
  imageCredit: "The Metropolitan Museum of Art", imageLicence: "CC0",
};
const workRow = (db, qid = "Q1") => db.prepare("SELECT * FROM works WHERE wikidata_qid = ?").all(qid);

// --- the Met

test("a Met picture is taken only for a public-domain object that has one", () => {
  const url = "https://images.metmuseum.org/CRDImages/ep/web-large/a.jpg";
  assert.equal(metImage({ isPublicDomain: true, primaryImageSmall: url }).imageUrl, url);
  assert.equal(metImage({ isPublicDomain: true, primaryImageSmall: url }).imageLicence, "CC0");
  assert.equal(metImage({ isPublicDomain: false, primaryImageSmall: url }), null);
  assert.equal(metImage({ isPublicDomain: true, primaryImageSmall: "" }), null);
  assert.equal(metImage({ isPublicDomain: true, primaryImageSmall: "http://elsewhere.example/a.jpg" }), null);
});

test("pictures reach works that were seeded before there were any", async () => {
  const db = await testDb();
  await addVenue(db, "met");
  await seedCatalogue(db, [met()]);
  assert.equal((await workRow(db))[0].image_url, null);

  const again = await seedCatalogue(db, [met()], new Map([["met:436535", image]]));
  assert.equal(again.inserted, 0);
  assert.equal(again.pictured, 1);
  const [work] = await workRow(db);
  assert.equal(work.image_url, image.imageUrl);
  assert.equal(work.image_licence, "CC0");
  assert.equal(work.image_credit, "The Metropolitan Museum of Art");

  // A seed without pictures does not take them away again.
  await seedCatalogue(db, [met()]);
  assert.equal((await workRow(db))[0].image_url, image.imageUrl);
});

test("a new work arrives with its picture", async () => {
  const db = await testDb();
  await addVenue(db, "met");
  await seedCatalogue(db, [met()], new Map([["met:436535", image]]));
  assert.equal((await workRow(db))[0].image_url, image.imageUrl);
});

// --- the world's best-known works

const world = (extra = {}) => ({ ...met(), source: "wikidata", sourceId: "Q1", accession: "", gallery: "", ...extra });

test("a work two sources know is one work, and lends its picture", async () => {
  const db = await testDb();
  await addVenue(db, "met");
  await seedCatalogue(db, [met(), world({ title: "Wheatfield", imageUrl: "https://upload.wikimedia.org/x.jpg", imageLicence: "Public domain", imageCredit: "Wikimedia Commons" })]);
  const rows = await workRow(db);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "Wheat Field with Cypresses");
  assert.equal(rows[0].image_url, "https://upload.wikimedia.org/x.jpg");
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM work_identifiers WHERE scheme = 'wikidata_object_id'").get()).n, 1);
});

test("the museum's own picture wins over one from Commons", async () => {
  const db = await testDb();
  await addVenue(db, "met");
  await seedCatalogue(db, [met(), world({ imageUrl: "https://upload.wikimedia.org/x.jpg" })], new Map([["met:436535", image]]));
  assert.equal((await workRow(db))[0].image_url, image.imageUrl);
});

test("a work with no known gallery is not claimed to be on the wall", async () => {
  const db = await testDb();
  await addVenue(db, "louvre");
  await seedCatalogue(db, [world({ venueSlug: "louvre" })]);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM displays").get()).n, 0);
  assert.ok((await workRow(db))[0].home_venue_id);
});

test("a second venue file does not rename the venues the first one named", async () => {
  const db = await testDb();
  await seedVenues(db, [{ slug: "met-fifth-avenue", name: "The Met Fifth Avenue", kind: "museum", city: "New York", country: "United States", wikidata_qid: "Q160236" }]);
  await seedVenues(db, [{ slug: "metropolitan-museum-of-art", name: "Metropolitan Museum of Art", kind: "museum", city: "New York City", country: "United States", wikidata_qid: "Q160236" }]);
  const venues = await db.prepare("SELECT slug FROM venues").all();
  assert.deepEqual(venues.map((v) => v.slug), ["met-fifth-avenue"]);
  await seedCatalogue(db, [world({ venueSlug: "metropolitan-museum-of-art", venueQid: "Q160236" })]);
  assert.ok((await workRow(db))[0].home_venue_id);
});

const cell = (value) => ({ value: String(value) });
const row = (extra = {}) => ({
  item: cell("http://www.wikidata.org/entity/Q12418"), itemLabel: cell("Mona Lisa"), sitelinks: cell(150),
  creator: cell("http://www.wikidata.org/entity/Q762"), creatorLabel: cell("Leonardo da Vinci"),
  died: cell("1519-05-02T00:00:00Z"), inception: cell("1503-01-01T00:00:00Z"), precision: cell(9),
  image: cell("http://commons.wikimedia.org/wiki/Special:FilePath/Mona%20Lisa.jpg"),
  place: cell("http://www.wikidata.org/entity/Q19675"), placeLabel: cell("Louvre Museum"), museum: cell("true"),
  coord: cell("Point(2.33 48.86)"), cityLabel: cell("1st arrondissement of Paris"), countryLabel: cell("France"),
  ...extra,
});

test("a Wikidata answer becomes one record, at the museum rather than its department", () => {
  const { works, venues } = toWorldRecords([
    row({ place: cell("http://www.wikidata.org/entity/Q9"), placeLabel: cell("Department of Paintings of the Louvre"), museum: undefined, coord: undefined }),
    row({ materialLabel: cell("oil paint") }),
    row({ materialLabel: cell("poplar panel") }),
  ]);
  assert.equal(works.length, 1);
  assert.equal(works[0].title, "Mona Lisa");
  assert.equal(works[0].venueSlug, "louvre-museum");
  assert.equal(works[0].medium, "Oil paint, poplar panel");
  assert.equal(works[0].dateDisplay, "1503");
  assert.equal(works[0].commonsFile, "Mona Lisa.jpg");
  assert.deepEqual(
    { slug: venues[0].slug, city: venues[0].city, lat: venues[0].lat, lon: venues[0].lon, n: venues.length },
    { slug: "louvre-museum", city: "Paris", lat: 48.86, lon: 2.33, n: 1 },
  );
});

test("a decade or a century is said as one, not as a single year", () => {
  const one = (inception, precision) => toWorldRecords([row({ inception: cell(inception), precision: cell(precision) })]).works[0];
  assert.deepEqual([one("1660-01-01T00:00:00Z", 8).dateDisplay, one("1660-01-01T00:00:00Z", 8).dateEnd], ["1660s", 1669]);
  assert.deepEqual([one("1501-01-01T00:00:00Z", 7).dateDisplay, one("1501-01-01T00:00:00Z", 7).dateBegin], ["16th century", 1501]);
  assert.deepEqual([one("-0190-01-01T00:00:00Z", 9).dateDisplay, one("-0190-01-01T00:00:00Z", 9).dateBegin], ["190 BC", -190]);
});

test("an item nobody has named in English is left out", () => {
  assert.equal(toWorldRecords([row({ itemLabel: cell("Q12418") })]).works.length, 0);
});

test("a title somebody vandalised on Wikidata, or one that is no title, is put right", () => {
  const titled = (item, label) =>
    toWorldRecords([row({ item: cell(`http://www.wikidata.org/entity/${item}`), itemLabel: cell(label) })]).works[0]?.title;
  assert.equal(titled("Q311243", "Wanderer above the Sea younes non non non"), "Wanderer above the Sea of Fog");
  assert.equal(titled("Q2392901", "Portrait of a Man (Self      Portrait?)"), "Portrait of a Man (Self Portrait?)");
  assert.equal(titled("Q8376422", "Category:Cities in Madera County, California"), undefined);
});

test("the catalogue Verso ships has none of those titles", async () => {
  for await (const { title } of readNdjsonGz("data/seed/world-catalogue.ndjson.gz")) {
    assert.doesNotMatch(title, /younes|Hardo Menia|^Category:|\s\s/);
  }
});

test("a work already here takes a corrected title and address, and a museum's own title stays", async () => {
  const db = await testDb();
  await addVenue(db, "met");
  await seedCatalogue(db, [met(), world({ sourceId: "Q2", wikidataQid: "Q2", title: "Fog younes non non", venueSlug: "met" })]);
  await seedCatalogue(db, [met(), world(), world({ sourceId: "Q2", wikidataQid: "Q2", title: "Fog", venueSlug: "met" })]);
  const [work] = await workRow(db, "Q2");
  assert.deepEqual([work.title, work.slug], ["Fog", "fog-gogh"]);
  assert.equal((await workRow(db))[0].title, "Wheat Field with Cypresses");

  await seedCatalogue(db, [met(), world({ sourceId: "Q2", wikidataQid: "Q2", title: "Fog.", venueSlug: "met" })]);
  assert.equal((await workRow(db, "Q2"))[0].slug, "fog-gogh", "the address only changes when its words do");
});

test("unknown makers stay unnamed instead of showing a Q-number", () => {
  const blank = toWorldRecords([row({ creator: cell("http://www.wikidata.org/.well-known/genid/abc"), creatorLabel: cell("t123") })]).works[0];
  assert.equal(blank.artistDisplay, "");
  assert.equal(blank.artistQid, null);
});

const now = 2026;
test("out of copyright means every maker died more than 70 years ago, or it is plainly old", () => {
  assert.equal(outOfCopyright({ makers: [{ died: 1519 }], dateEnd: 1506 }, now), true);
  assert.equal(outOfCopyright({ makers: [{ died: 1973 }], dateEnd: 1907 }, now), false); // Picasso
  assert.equal(outOfCopyright({ makers: [{ died: 1890 }, { died: 1980 }], dateEnd: 1885 }, now), false);
  assert.equal(outOfCopyright({ makers: [{ died: null }], dateEnd: 1910 }, now), false);
  assert.equal(outOfCopyright({ makers: [], dateEnd: 1650 }, now), true);
  assert.equal(outOfCopyright({ makers: [], dateEnd: null }, now), false);
  // Finished after the maker's death is a data error, not a licence.
  assert.equal(outOfCopyright({ makers: [{ died: 1519 }], dateEnd: 1990 }, now), false);
});

test("a Commons picture is used only when the file itself is free of rights", () => {
  const info = (licence, extra = {}) => ({
    thumburl: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/M.jpg/960px-M.jpg",
    extmetadata: { LicenseShortName: { value: licence }, ...extra },
  });
  assert.equal(commonsImage(info("Public domain")).imageLicence, "Public domain");
  assert.equal(commonsImage(info("CC0")).imageLicence, "CC0");
  assert.equal(commonsImage(info("CC BY-SA 4.0")), null);
  assert.equal(commonsImage(info("Public domain", { Restrictions: { value: "copyrighted" } })), null);
  assert.equal(commonsImage({ ...info("CC0"), thumburl: "https://example.org/x.jpg" }), null);
  assert.equal(commonsImage(undefined), null);
});

test("a resized Commons picture is taken from its own address, and the site may show it", () => {
  // As the API answered on 2026-12-23.
  const { imageUrl } = commonsImage({
    thumburl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/5/5a/The_Night_Watch_-_HD.jpg/1280px-The_Night_Watch_-_HD.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail",
    extmetadata: { LicenseShortName: { value: "Public domain" } },
  });
  assert.equal(imageUrl, "https://thumb.wikimedia.org/wikipedia/commons/thumb/5/5a/The_Night_Watch_-_HD.jpg/1280px-The_Night_Watch_-_HD.jpg");
  const allowed = readFileSync("src/proxy.ts", "utf8").match(/"img-src [^"]+"/)[0];
  for (const host of ["https://thumb.wikimedia.org", "https://upload.wikimedia.org", "https://images.metmuseum.org", "https://images2.metmuseum.org", "https://www.artic.edu"]) {
    assert.ok(allowed.includes(host), `add ${host} to img-src in src/proxy.ts, or its pictures stay blank`);
  }
});

test("a work Wikidata places only in a department is at the museum itself", () => {
  const { works, venues } = toWorldRecords([
    row({}),
    row({
      item: cell("http://www.wikidata.org/entity/Q29530"), itemLabel: cell("Liberty Leading the People"), museum: undefined,
      place: cell("http://www.wikidata.org/entity/Q9"), placeLabel: cell("Department of Paintings of the Louvre Museum"),
    }),
  ]);
  assert.deepEqual(works.map((work) => work.venueSlug), ["louvre-museum", "louvre-museum"]);
  assert.equal(venues.length, 1);
});

test("a place is named by its city, not its borough", () => {
  assert.equal(cityName("City of Westminster", "United Kingdom"), "London");
  assert.equal(cityName("1st arrondissement of Paris", "France"), "Paris");
  assert.equal(cityName("Copenhagen Municipality", "Denmark"), "Copenhagen");
  assert.equal(cityName("Russia", "Russia"), "");
  assert.equal(cityName("Vatican City", "Vatican City"), "Vatican City");
  assert.equal(cityName("Madrid", "Spain"), "Madrid");
});

test("an answer Commons gives in parts is followed to its end", async () => {
  const free = { thumburl: "https://upload.wikimedia.org/a.jpg", extmetadata: { LicenseShortName: { value: "Public domain" } } };
  const parts = {
    first: { continue: { iistart: "x", continue: "||" }, query: { normalized: [{ from: "File:mona_Lisa.jpg", to: "File:Mona Lisa.jpg" }], pages: [{ title: "File:Mona Lisa.jpg", imageinfo: [free] }, { title: "File:Night Watch.jpg" }, { title: "File:Gone.jpg" }] } },
    second: { query: { pages: [{ title: "File:Mona Lisa.jpg" }, { title: "File:Night Watch.jpg", imageinfo: [free] }, { title: "File:Gone.jpg" }] } },
  };
  const { pictures, refused } = await commonsPictures(["mona_Lisa.jpg", "Night Watch.jpg", "Gone.jpg"], async (_url, { body }) =>
    new URLSearchParams(body).get("iistart") ? parts.second : parts.first,
  );
  assert.deepEqual([...pictures.keys()], ["mona_Lisa.jpg", "Night Watch.jpg"]);
  assert.deepEqual([...refused], [["no answer", 1]]);
});
