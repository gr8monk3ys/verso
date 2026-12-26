# The phone app, second half: everything else a member does

Continues `2026-12-25-phone-app.md`, which built the offline diary. The plan of
2026-12-22 promised the phone "everything a member does on the web, including
report, block and account deletion". This is that part.

## What the member gets

| Screen | Does |
|---|---|
| Feed (new first tab) | What the people, artists and museums they follow have logged; reviews only; who to follow |
| Search (new tab) | Works, artists, members, lists; what is popular while the box is empty |
| Log | As it is, offline. To rate and Diary move under You |
| Alerts (new tab) | Likes, replies, a wanted work going on view. Opening it marks them read |
| You | Diary, to rate, profile, want to see, lists, settings, sync |
| A work | Picture, ratings, where it hangs, reviews; log it, want to see, favourite, add to a list |
| An artist, a member, a list, a sighting | As their web pages; follow, like, reply, report, block |
| Settings | Name, bio, city, private diary, blocked members, delete the account |
| Start a diary | Signing up, in the app |

Left to the web on purpose: import and export, mail preferences, staff pages,
the year page, and Patron. Apple and Google take payment for digital things in
an app only through their own checkout, so the app neither sells nor mentions it.

## Rules

- **Nothing new is decided on the phone.** Every route calls the function the
  web page calls, so blocks, private diaries, unchecked works and removed
  comments hold in one place. A private diary answers 403, so the app can say so.
- **Same limits.** Likes, comments, follows and lists count against the same
  hourly keys as the web.
- **Set, not toggle.** `PUT` turns a like, follow, block, watch or favourite on
  and `DELETE` turns it off, so a request sent twice over bad signal lands once.
- **Offline stays honest.** The diary never needs signal. The social screens do:
  with none they say so and offer to try again, and keep what they last showed.
- **The store rules.** Apple's 1.2 and Google's equivalent want report, block and
  terms where members write; Apple's 5.1.1(v) wants account deletion in the app
  if sign-up is. Deleting asks for the password, as on the web, and removes the
  diary from the phone too.

## Moving around

`expo-router`, as ADR 0004 said, with the web's own paths (`/work/[slug]`,
`/u/[handle]`, `/sighting/[id]`). An alert's link then opens the same place on
both, and links to the site can open the app once it has a domain.
