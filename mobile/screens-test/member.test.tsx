import { answers, count, findSignal, goes, isAt, loseSignal, offers, openTheApp, sees, seesNo, signsIn, tap, types } from "./phone";

/** Someone with a diary already, on every other screen, and then underground. */
test("a member finds their way through Verso, with signal and without", async () => {
  const asked = answers({ "Delete ": "Delete" });
  await openTheApp();
  await signsIn("priya");
  await sees(/Marcus|Elena|Jo Vance|Tom/);
  await tap("Reviews only");

  // A work, its artist, a tag, and back to where the tour began.
  await tap("Search");
  await types("Search works, artists, people and lists", "monet");
  await tap(/^Claude Monet/, "first");
  await isAt("/artist/claude-monet");
  await tap(/^Follow /);
  await tap(/^Stop following /);
  await offers(/^Follow /);
  await goes("/works-that-are-not-here");
  await sees("There is no such page in the app.");
  await tap("Go to the feed");

  await tap(/^Alerts/);
  await isAt("/notifications");
  await sees(/like|repl|follow|Nothing yet/i);

  await tap(/^You/);
  await offers(/^Diary, \d+ sightings/);
  await tap(/^To rate/);
  await sees("To rate");
  await goes("/me/watchlist");
  await sees("Want to see");
  await goes("/u/priya/stats");
  await sees("Most seen artists");

  // A list of their own: made, ordered, thinned out, deleted. Named afresh, as a run that failed leaves its own behind.
  const list = `Wet Sunday ${Date.now().toString(36)}`;
  await goes("/lists");
  await tap("Start a list");
  await types("Name", list);
  await tap("Anyone can see it");
  await tap("In order");
  await tap("Start it");
  await isAt(/^\/u\/priya\/list\//);
  for (const work of ["panther-and-cubs-kemeys", "staircase-in-the-park-of-villa-chigi-di-ariccia-calame"]) {
    await goes(`/work/${work}`);
    await tap("Add to a list");
    await tap(`Add to ${list}`);
    // The sheet closes once it is in.
    await seesNo("Or start a new list");
  }
  // Private, so no work's page names it.
  await seesNo(list);
  await goes("/lists");
  await tap(new RegExp(`^${list}`));
  await sees("2 works · in order · private");
  await offers(/^1\. Panther and Cubs, /);
  await tap("Change the list");
  await tap("Move Panther and Cubs down");
  await offers(/^2\. Panther and Cubs, /);
  await tap("Take Panther and Cubs out of the list");
  await seesNo("Panther and Cubs");
  await sees(/Staircase/);
  await tap("Delete this list");
  await seesNo(list);

  // Underground: what was seen is still there, and logging still works.
  await goes("/u/marcus");
  const followers = await count(/ followers$/);
  await goes("/me");
  loseSignal();
  await goes("/u/marcus");
  await offers(`${followers} followers`);
  await sees(/signal|reached/);
  await goes("/u/elena");
  await sees(/signal|reached/);
  await offers("Try again");
  findSignal();
  await tap("Try again");
  await sees("Elena Marchetti");
  expect(asked).toEqual([`Delete ${list}?`]);
});
