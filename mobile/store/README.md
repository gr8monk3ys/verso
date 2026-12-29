# Putting Verso in the app stores

Nothing here has been sent to a store. It is ready to paste, and it was checked
against each store's own pages on 26 December 2026.

## The short version

| | iPhone | Android |
|---|---|---|
| Cost | [99 USD a year](https://developer.apple.com/help/account/membership/program-enrollment/) | [25 USD, once](https://support.google.com/googleplay/android-developer/answer/6112435?hl=en) |
| Name shown | [your legal name, as the seller](https://developer.apple.com/help/account/membership/program-enrollment/) | [your legal name, country and a developer email](https://support.google.com/googleplay/android-developer/answer/13628312?hl=en); your full address too, but only if the app makes money |
| Before the public | Apple's review | [12 testers for 14 days in a row](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en), then Google's review |

Start with the iPhone. It has no testing period, so it can be out weeks earlier.

## What only the account's owner can do

1. Get the website live first. Both stores test against it, and the apps are built for its address.
2. **Apple:** join the Apple Developer Program under your legal name, with two-factor sign-in on, and pay the fee.
3. **Google:** open a personal Play Console account, prove who you are, pay the fee, and
   [confirm an Android phone with the Play Console app](https://support.google.com/googleplay/android-developer/answer/6112435?hl=en).
4. Accept each store's agreements.
5. Say whether you are a trader in the EU. [Apple asks everybody](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements/),
   and a trader's address, phone and email are shown in the EU. That is your call; the stores cannot make it.
6. Read the answers below and confirm them. They are given in your name.
7. Make an ordinary Verso account for the reviewers and type its sign-in into each store yourself.
8. For Google: name yourself as the child safety contact, and find 12 people with Android phones.
9. Press submit.

## What is done

- A word filter, reporting, blocking, terms accepted at sign-up and a way to be reached: everything
  [Apple's rule 1.2](https://developer.apple.com/app-store/review/guidelines/) and
  [Google's rule for members' posts](https://support.google.com/googleplay/android-developer/answer/9876937?hl=en) ask for.
- Deleting an account [in the app](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/) and
  [without it](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en), at `/support#delete-account`.
- [Child safety standards](https://support.google.com/googleplay/android-developer/answer/14747720?hl=en), at `/support#child-safety`.
- No other company's sign-in, so [Sign in with Apple is not required](https://developer.apple.com/app-store/review/guidelines/).
- Android is built for [API level 36](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en), which Google requires.
- Pictures: `iphone/` is [1320 x 2868](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/);
  `google-play/` holds [the phone pictures, the icon and the feature graphic](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en).
  `npm run store:images` makes them again from `docs/screenshots/app`.

## Still to do before a build goes in

- **iPhone build:** Xcode 26 or later is enough today. [From April 2027 it has to be Xcode 27](https://developer.apple.com/app-store/submitting/).
- **A smaller iPhone picture:** Apple also lists one [1206 x 2622 or 1179 x 2556](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)
  picture. Take it on the Mac when the final build runs.
- **Sharper pictures:** these were enlarged from 780 pixel screenshots. Good enough to read, better retaken from the final build.
- **Check the final build on a real phone** against the live site.

## The listing

| Field | Text |
|---|---|
| Name (30) | `Verso: Art Diary` |
| Apple subtitle (30) | `Log the art you see` |
| Google short description (80) | `A diary for the art you see: log it, rate it, and follow people who look too.` |
| Apple keywords (100) | `museum,gallery,painting,exhibition,sculpture,log,rate,review,artist,met,collection,journal,list` |
| Apple category | Lifestyle, then Entertainment |
| Google category | Lifestyle |
| Price | Free |
| Support address | `https://verso-diary.vercel.app/support` |
| Privacy policy | `https://verso-diary.vercel.app/privacy` |
| Delete account address (Google) | `https://verso-diary.vercel.app/support#delete-account` |
| Child safety address (Google) | `https://verso-diary.vercel.app/support#child-safety` |
| Copyright | `2026 Lorenzo Scaturchio` |

Other apps are already called Verso, one of them [a book tracker](https://apps.apple.com/us/app/verso-book-reading-tracker/id6749010873),
and Apple wants a name nobody else has. The name under the icon stays Verso.

Description, for both:

```
Verso is a diary for the art you see.

You stop in front of a painting, a bronze, an altarpiece. Log it. Give it a rating, write what you thought, and it is yours to find again years later.

LOG WHAT YOU SAW
Pick the museum and see what is on its walls, or search more than 20,000 works, most of them at the Metropolitan Museum of Art and the Art Institute of Chicago. Not in there? Type it off the label. Add a photo if you took one.

WORKS WITH NO SIGNAL
Museum basements are no problem. What you log is kept on your phone and sent when you are back online.

SEE THROUGH OTHER EYES
Follow people whose eye you trust. Read what they wrote, reply, and keep lists of your own: the ten-minute Met, or everything to go back for.

LOOK BACK
See the artists you return to, the months you got out, and how generous you are with your stars.

YOURS
Keep your diary private if you like. Export all of it whenever you want. No ads and no tracking. Delete your account in the app and everything goes with it.

Verso is not affiliated with any museum.
```

## Privacy answers

Written from what the server stores. If that changes, change these and `/privacy` together.

**Apple** ([what counts](https://developer.apple.com/app-store/app-privacy-details/)). Tracking: **no**. All of these are linked to the member and used for app functionality:

| Type | What it is |
|---|---|
| Name | the display name, if given |
| Email address | if given, to reset a password and for mail they turn on |
| User ID | the handle |
| Photos or videos | a photo they attach to a sighting |
| Other user content | ratings, reviews, notes, replies, lists, profile, reports |
| Coarse location | the city they type and the museums they log; never the phone's location |
| Product interaction | that the feed was opened, at most once in 30 minutes; also used for analytics |

**Google** ([what counts](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en)). Shared with others: **nothing** (hosting, database and mail work for Verso, and a public review is the member's own choice). Encrypted on the way: **yes**. People can ask for deletion: **yes**.

| Type | Required? | Purpose |
|---|---|---|
| Name, Email address, Other info (bio, city) | optional | app functionality, account management |
| User IDs | required | app functionality, account management |
| Photos | optional | app functionality |
| Other user-generated content | optional | app functionality |
| App interactions | required | app functionality, analytics |

## Age rating answers

Apple's [definitions](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/). Expected result: **13+**, the same age as Verso's terms.

| Question | Answer |
|---|---|
| User-generated content | Yes |
| [Social media](https://developer.apple.com/news/?id=tlur8uvi) (a feed with likes and replies) | Yes |
| Social media off for under 13s | No. Nobody under 13 may join |
| Messaging and chat | Yes: public replies, no private messages |
| Sexual content or nudity | Infrequent |
| Graphic sexual content and nudity | None. See below |
| Unrestricted web access, shared location, advertising, gambling, contests, loot boxes, dating | No |
| Everything else | None |

**The one answer that is a judgement.** The museums' own pictures include nudes. Apple's wording for
"graphic" mentions full-frontal nudity, and an app that answers yes to it cannot be on the App Store.
These are historical works in public collections, so "infrequent nudity" with an open note to the reviewer looks like the
honest answer, but Apple could disagree. Google is clearer: [nudity is allowed where the purpose is artistic](https://support.google.com/googleplay/android-developer/answer/9878810?hl=en).

Google's own questionnaire asks much the same: members interact and post content, nudity in an artistic setting, no ads, no purchases. Target age: 13 and over.

## Note for the reviewers

```
Verso is a diary for artworks seen in museums. Sign in with the account above.

To see the main path: Log, pick The Met Fifth Avenue, press Log beside any work, then open You and Diary.

Members' posts (guideline 1.2): slurs are starred out as they are posted (server side). Report is on every review, reply and profile. Block is on every profile. Terms with no tolerance for abuse are accepted at sign-up. Contact: https://verso-diary.vercel.app/support

Deleting an account (5.1.1(v)): You, Settings, Delete your account. It is immediate.

Nudity: the catalogue is the Metropolitan Museum of Art's and the Art Institute of Chicago's own public collections, with famous works from others, so it includes nudes in painting and sculpture. There is no pornography, and members may not post any.

Pictures and data: pictures are of public domain works only, from the two museums' own open collections (CC0) and Wikimedia Commons. Each work says where its picture comes from.

There are no purchases in the app.
```

## Building it

**iPhone**, on a Mac with Xcode 26 or later, Node 24 and CocoaPods, once the app is registered with Apple (below):

```sh
bash mobile/testflight.sh TEAM_ID ISSUER_ID ~/Downloads/AuthKey_KEYID.p8   # builds it, signs it, sends it to TestFlight
bash mobile/testflight.sh --check                                         # builds it and stops: no account, nothing sent
```

The key comes from App Store Connect, **Users and Access**, **Integrations**, **App Store Connect API**, with Admin access.
One key does for all of an account's apps. It can do anything in the account, so it stays in a password manager and never in a repo.

The build says it uses no encryption beyond what iOS itself does (`usesNonExemptEncryption` in `app.config.ts`): it talks to
Verso over https and asks iOS for random numbers. That is a statement to the US government's rules, in the owner's name.

**Android**, on a Mac or Linux machine, after `npm ci` in the root and in `mobile/`. From `mobile/`:

```sh
export EXPO_PUBLIC_API_URL=https://verso-diary.vercel.app   # built into the app; it cannot be changed later without an update
npx expo prebuild --clean --platform android

# Make the upload key once and keep it and its password somewhere safe, outside this repo.
keytool -genkeypair -v -keystore ~/verso-upload.jks -alias verso -keyalg RSA -keysize 2048 -validity 10000
cd android && ./gradlew bundleRelease
cd app/build/outputs/bundle/release
zip -d app-release.aab 'META-INF/*'                          # takes off the test signature Expo puts on
jarsigner -keystore ~/verso-upload.jks app-release.aab verso
```

The Android commands have not been run to the end, because that takes the store account.

## Registering the iPhone app, once

1. At [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources): **Identifiers**, **+**, **App IDs**, **App**.
   Description `Verso`, bundle ID **Explicit** `io.github.gr8monk3ys.verso`, no capabilities.
2. In [App Store Connect](https://appstoreconnect.apple.com/): **Apps**, **+**, **New App**. iOS, `Verso: Art Diary`, English (U.S.),
   the bundle ID from step 1, SKU `verso`, Full Access.

The bundle ID is for good once a build has been uploaded.
