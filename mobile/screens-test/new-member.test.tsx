import { screen, waitFor } from "expo-router/testing-library";
import { answers, count, goes, isAt, isOn, offers, openTheApp, sees, seesNo, tap, types } from "./phone";

/** Everything a store asks of an app where people talk to each other, on the phone alone: join, report, block, delete. */
test("someone new joins, looks around, takes part, and leaves", async () => {
  const handle = `phone${Date.now().toString(36)}`;
  const asked = answers({ "Block @": "Block", "Where did you see it?": "Somewhere else", "Delete @": "Delete everything" });
  await openTheApp();

  await tap(/No account/);
  await types("Handle", handle);
  await types("Name (optional)", "Wanda Walk");
  await types(/^Password/, "short");
  await tap("Start my diary");
  await sees(/at least 8 characters/);
  await types(/^Password/, "correct horse");
  await tap("Start my diary");
  await sees(/Follow people and artists/);

  // Finds someone and follows them, and their sightings reach the feed.
  await tap("Find someone to follow");
  await sees(/^Popular/);
  await types("Search works, artists, people and lists", "priya");
  await tap(/@priya/);
  const followers = await count(/ followers$/);
  await tap(/^Follow /);
  await offers(`${followers + 1} followers`);
  await tap(/ followers$/);
  await tap(/^Followers/);
  await sees("Alex Fournier");
  await sees("Wanda Walk");
  await goes("/");
  await sees("Priya Raghunathan");

  // Likes a sighting, replies, thinks again about the like.
  await goes("/u/priya/diary");
  await tap(/^Like /, "first");
  await isOn(/^Like /, true, "first");
  await tap(/repl(y|ies) to/, "first");
  // Straight to writing it.
  await waitFor(() => expect(screen.getByLabelText("Your reply").props.autoFocus).toBe(true), { timeout: 5_000 });
  await types("Your reply", "Went back for this one.");
  await tap("Reply");
  await sees("Went back for this one.");
  await tap(/^Like /);
  await isOn(/^Like /, false);

  await tap(/^Report this/);
  await isAt("/report");
  await tap("Spam or advertising");
  await tap("Send the report");
  await isAt(/^\/sighting\//);
  expect(asked).toEqual(["Thank you"]);

  // Logs a work from its own page and starts a list with it.
  await goes("/search");
  await types("Search works, artists, people and lists", "panther and cubs");
  await tap(/Panther and Cubs/);
  await tap("Log this work");
  await isAt(/^\/entry\//);
  await tap("Done");
  await sees("You saw it");
  await tap("Want to see");
  await tap("Take off your list to see");
  await tap("Add to a list");
  await types("Or start a new list", `Bronzes of ${handle}`);
  await tap("Start it with this work");
  await sees("In lists");
  await tap(new RegExp(`Bronzes of ${handle}`));
  await sees("Change the list");

  await goes("/me/settings");
  await types("City", "Leiden");
  await tap("Save");
  await sees("Saved.");

  // Blocks someone: they are gone from each other's Verso, until unblocked.
  await goes("/u/priya");
  await tap("Block @priya");
  await sees(/blocked/);
  await seesNo("Diary");
  await goes("/me/settings");
  await tap("Unblock @priya");
  await seesNo("@priya");

  await tap("Delete my account");
  await types("Your password", "wrong horse");
  await tap("Delete my account");
  await waitFor(() => expect(asked).toContain("That did not work"));
  await types("Your password", "correct horse");
  await tap("Delete my account");
  await sees("Sign in");
  await types("Handle or email", handle);
  await types("Password", "correct horse");
  await tap("Sign in");
  await sees(/do not match|not right|no account|wrong/i);
});
