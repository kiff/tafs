# What's New, per App Store version

One folder per App Store version (`1.1/`), one plain-text file per App Store Connect locale code (`en-US.txt`, `de-DE.txt`…),
each the version's "What's New" exactly as it is entered for that locale, under App Store Connect's 4,000-character limit.
Screen names are the app's own words in that language, and no line gives a price.

**One folder serves every device.** `store-release.yml`'s `prepare` reads the same `<version>/` folder for iPhone and iPad
(`IOS`) and for the Mac (`MAC_OS`), so no line names a single device: "your device", never a phone, an iPhone, an iPad or a
Mac. `scripts/test_store_listing.py` checks it in every locale. `1.3/` says "your phone's time zone" and stays as it was
submitted; `1.3.1/` is the same text with "your device's time zone". `1.3.2/` adds its own items on top, under "NEW IN 1.3.2": Talk, the call made small, and Download my data saying why a download didn't finish. `1.3.3/` puts its own items above those, under "NEW IN 1.3.3": Talk's cues, a tool KIFF doesn't know, CarPlay starting a call, and Download my data when a session ends; 1.3.2's stay below. `1.3.4/` puts its own items above 1.3.3's, under "NEW IN 1.3.4": what a taf is handling (worded as shown once tafs cloud turns it on for the account), a computer added from this device asking it to approve, and Download my data's Ready with no size; 1.3.2's items leave, to stay well under the limit. Then, before its build went out, three more items went on top of 1.3.4's (held replies in Needs you and setting one aside, an email door's two answer settings, and a card Coach sends again), and 1.3.3's items left for the same reason. Then the parity set went on top of those, for the build iPhone, iPad and the Mac App Store ship together: what a taf may do in KIFF's four groups (worded as shown once tafs cloud turns it on for the account), a money approval's amount as KIFF read it, the brief's sign-in landing in Connect apps, Activity as the taf's record, Working only during a run, and installing a version Coach drafted answering its request. To make room, two of 1.3.4's smaller items left (a card Coach sends again, and Download my data's Ready with no size); Pair someone's and Halt all's ⓘ, with Resume's line on what runs first, joined them once its code was in. For room, id's lines were made shorter, and the longest locale, id, is at 3,983. `1.3.5/` is 1.3.4's text unchanged, in every locale: no new text goes on the listing for it.

**Until launch, What's New is the feature list.** Each version is a first version for anyone installing it, so its What's New
starts with what tafs does, then what the version adds. From 1.2: the listing description's own paragraphs on the jobs, Coach,
the Card, the jobs list and what you see, in that locale's words, then the previous version's items under a heading
("NEW IN 1.1"). A version's own items go on top, under their own heading, once its build is known.
