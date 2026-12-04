# Store listing

The App Store and Play Store listings, in English (the source) and the seven other languages tafs
speaks ([languages.md](languages.md)). Wave 1's two App Store localizations for Latin America and Brazil, es-MX
and pt-BR, are below Portuguese: new in App Store Connect, those storefronts read the primary English listing until they're added. Australia and
Canada read the primary English (US) listing as it is. Each language has its App Store fields and its Play fields,
ready to paste: the store's default listing comes from English, and each language's listing from its
section. The number beside each field is its length and the store's limit.

**The listing leads with what a taf takes off the person's hands,** then how they stay in control:
the jobs, the Card, approvals, Did this happen? and the Record.

**Each language is reviewed against the glossary before it's added in a store,** as
[languages.md](languages.md) says. No language waits for a native speaker: fixes go forward after
release.

## Rules for every language

- **The same claims and limits as English.** Nothing added, nothing stronger, nothing left out.
  Claims about what can happen stay soft: a refund left overnight *can turn into* a chargeback, with a
  fee you *may* pay even if you win.
- **The glossary's words.** taf, Coach and Card stay as names. Needs you, Record, door, credits,
  credit pack, Approve once, Refuse and held use the glossary's term in each language. Where a sentence sends someone to a screen, it names the screen as the app titles it in that language (deleting an account is under Account: `settings.title`).
- **Revoke is not Halt.** "Revoke the Card" ends the Card itself, so no new action goes through
  under it. It isn't the glossary's Halt, which blocks a taf in every system it works through, so
  each language uses its own word for revoke (widerrufen, révoquer, revocar, revocare, revogar,
  intrekken, odwołać) and never Halt's word.
- **Amounts in euros,** written the language's way.
- **Approving on the device, per store.** The App Store listing says Face ID or Touch ID; the Play
  listing says fingerprint or face.
- **The store's name, per store.** Where a sentence names the store (the Plans paragraph), the App
  Store listing says App Store and the Play listing says Google Play.
- **No price page on the App Store.** The Play description ends its Plans paragraph with the link to
  kiff.dev's plans and prices; the App Store description doesn't, since App Review flags a link to
  web prices from an app that sells in the app.
- **Each field is exactly what's in the store,** figures included, so it pastes as it is.
- **The legal lines close each description.** The App Store description ends with three lines:
  Apple's standard EULA (its URL exactly, `apple.com/legal/internet-services/itunes/dev/stdeula/`),
  the terms (`kiff.dev/terms`) and the privacy policy (`kiff.dev/privacy`), as the owner approved the
  App Store English on 18 Nov. The Play description ends with the two tafs lines, without Apple's. The labels are the app's own words for
  terms of use and privacy. Each language links its own translated pages, which kiff.dev serves in German, French,
  Spanish, Italian, Portuguese, Dutch and Polish (`kiff.dev/es/terms`, `kiff.dev/es/tafs/privacy`; es-MX and es-419 read
  the Spanish pages, pt-BR the Portuguese ones), with no "in English" mark. Korean, which has no translated pages yet,
  keeps the English pages marked as in English. Deleting an account points to the language's
  `kiff.dev/xx/privacy#delete-account` on the App Store and `kiff.dev/xx/tafs/privacy#rights` on Play (English:
  `kiff.dev/privacy#delete-account` and `kiff.dev/tafs/privacy#rights`). Every one of these pages and anchors answered on
  21 Nov.
- **Passwords: what a taf never sees.** Until the Chrome extension's fix for a password shown as text is published, the App Store description says "The taf never sees the passwords or tokens of the apps you connect.", in every locale under `ios/store/listing/`. The wider "The taf never sees your passwords or tokens." comes back in the first version after that fix is live, in the Chrome extension and the cloud browser, as the screenshots' `--after-chrome` sticker does. The Play description below still carries the wider sentence: it changes in Play Console to the same words, in every language, until then.
- **App Store lengths:** name up to 30 characters, subtitle up to 30, promotional text up to 170,
  keywords up to 100, description up to 4,000.
- **Play lengths:** title up to 30 characters, short description up to 80, full description up to
  4,000.
- **App Store keywords** are separated by commas with no spaces, and fit 100 bytes, which Apple counts in UTF-8: 100 characters in the Latin languages, but a Hangul, kana or kanji character is 3 bytes, so Korean and Japanese write their count in bytes. Each
  language picks the terms people search for in that language, not a word-for-word translation of the
  English list, and doesn't repeat words already in the name or subtitle.
- **Search.** Play ranks on the title, the short description and the full description. The short
  description names AI agents in the language's usual form (AI agents, KI-Agenten, agents IA, agentes
  de IA, agenti IA, AI-agents, agenci AI). The descriptions name them, automation and the jobs where
  the sentence needs them, never as a repeated keyword. "AI teammate" and "AI assistant" appear once
  each in each description, beside AI agents, never in the name, the subtitle, the title, the short
  description or a heading: the Card leads. "Autonomous" only with its limit (a taf never acts past
  its Card).

## Age ratings, as answered

Read back from the consoles on 25 Nov 2026. These are answers, not listing text: change them only in the console, then here.

- **App Store** (one questionnaire for the iPhone, iPad and Mac app): every content descriptor is None or No, including unrestricted web access, user-generated content, messaging and chat, social media, shared location, and dating and relationships. tafs's chats are a person with Coach or their own tafs, never person to person, and the AI's answers stay inside the account, so "No" is right for user-generated content, messaging and social media. **Override: 16+** (`ageRatingOverride` and `ageRatingOverrideV2` SIXTEEN_PLUS), which matches the Terms' minimum age of 16 (kiff.dev/terms). The API's legacy field `appStoreAgeRating` shows SEVENTEEN_PLUS for that override.
- **Google Play** (IARC, completed 31 Oct 2026, certificate `28371930-c800-8cac-8170-3fbd4c5dde50`): ESRB Everyone, PEGI 3, USK 0, IARC 3+, ClassInd 14 (Brazil). These rate content, not audience. Play's target audience is **18 and over** only, with the optional restriction for users Google determines to be minors left unticked.
- **The story:** nothing in either store reaches anyone under 16, the Terms' minimum. The figures differ only in strictness: Terms 16, App Store 16+ (17+ in the legacy field), Play's audience 18+. Brazil's ClassInd 14 is IARC's content rating, not an audience.

## English

### App Store

**Name** (28/30): tafs: AI Agents for Business

**Subtitle** (22/30): Get your mornings back

**Promotional text** (166/170):

```
Support tickets, new leads, late parcels: hand them to a taf and get your mornings back. It works within limits you set, and anything that matters waits for your yes.
```

**Keywords** (96/100):

```
automation,assistant,support,tickets,leads,parcels,customers,approvals,workflow,routine,teammate
```

**Description** (2742/4000):

```
They taf. You kiff.
Automate your business without giving up control.

Every day the same jobs pile up. A ticket left overnight becomes an angry customer. A lead that waits a day buys elsewhere. A late parcel nobody mentions turns into a refund request.

With tafs, you hand those jobs off. Tell Coach the job in your own words, or pick a ready-made one. Coach, the AI assistant in tafs, connects your apps and builds a taf: an AI agent, or AI teammate, that does that job every day, so you spend your time on the work you actually enjoy.

WHY YOU CAN LET IT
Every taf works within a Card you sign: what it does on its own, what it asks you first, and what it never does. Every action is checked against its Card by KIFF, outside the AI, before it reaches your apps. No email trick or clever prompt can push it past your limits. Anything big waits for your yes on your phone, with Face ID or Touch ID. No answer means no.

JOBS YOU CAN HAND OFF TODAY
• No ticket waits: acknowledges every support ticket the same day, and passes anything that promises money to you.
• Never lose a lead to a slow reply: turns each new form entry into a deal and sends a first reply within the hour.
• Tell customers before they ask: warns them when a parcel runs late. Reships wait for your yes.
• Keep customers who cancel: offers what your Card allows, and anything more waits for you.
More are coming: answering order questions from your shop, giving new joiners their apps and removing leavers, bookings and receipts. Every limit is yours to change.

WHAT YOU SEE
• Needs you: what's waiting for your yes.
• Record: everything your tafs did, newest first, with a receipt for each action that went through.
• Chat: ask a taf what it did, or tell it what to do differently, and watch its work as it goes.
• You decide what really happened: when an app can't confirm an action went through, tafs asks you "Did this happen?" Nothing is counted as done on a guess.

YOUR DATA
The taf never sees your passwords or tokens. Approvals are signed with a key kept in your phone's secure hardware. Halt stops one taf, or all of them, with one tap. No ads, no trackers. Delete your account in the app, under Account, or see kiff.dev/privacy#delete-account.

PLANS
Solo, with 500 credits a month, and packs of credits that never expire, both bought in the app through the App Store. Each run of a taf uses credits for the AI it used. A quiet check, when nothing is new, costs nothing. Coach is included: enough to set up about 4 new jobs a month. Past that, Coach's help uses your credits. There's no free trial.

Terms of Use (EULA): https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
tafs terms: https://kiff.dev/terms
Privacy: https://kiff.dev/privacy
```

### Google Play

**Title** (28/30): tafs: AI Agents for Business

**Short description** (68/80): Hand off refunds, invoices and leads to AI agents. You keep control.

**Full description** (2811/4000):

```
They taf. You kiff.
Automate your business without giving up control.

Every day the same jobs pile up. A refund left overnight can turn into a chargeback, with a fee you may pay even if you win. Late payers stay late. A lead that waits a day buys elsewhere.

With tafs, you hand those jobs off. Tell Coach the job in your own words, or pick a ready-made one. Coach, the AI assistant in tafs, connects your apps and builds a taf: an AI agent, or AI teammate, that does that job every day, so you spend your time on the work you actually enjoy.

WHY YOU CAN LET IT
Every taf works within a Card you sign: what it does on its own, what it asks you first, and what it never does. Every action is checked against its Card by KIFF, outside the AI, before it reaches your apps. No email trick or clever prompt can push it past your limits. Anything big waits for your yes on your phone, with your fingerprint or face. No answer means no.

JOBS YOU CAN HAND OFF TODAY
• No refund waits overnight: answers refund requests from the support queue and refunds within the Card, for example up to €150 each and €2,000 a day.
• Get paid without chasing: reminds customers of overdue invoices on a schedule and moves no money.
• Never lose a lead to a slow reply: turns each new form entry into a deal and sends a first reply within the hour.
• Tell customers before they ask: warns them when a parcel runs late. Reships wait for your yes.
More come ready: bookings, receipts and keeping customers who cancel. Every limit is yours to change.

WHAT YOU SEE
• Needs you: what's waiting for your yes.
• Record: everything your tafs did, newest first, with a receipt for each action that went through.
• Chat: ask a taf what it did, or tell it what to do differently, and watch its work as it goes.
• You decide what really happened: when an app can't confirm a payment went through, tafs asks you "Did this happen?" Nothing is counted as done on a guess.
• On a Wear OS watch, the tafs tile shows how many held calls need you while the watch is unlocked, and opens tafs on the watch.

YOUR DATA
The taf never sees your passwords or tokens. Approvals are signed with a key kept in your phone's secure hardware. Halt stops one taf, or all of them, with one tap. No ads, no trackers. Delete your account in the app, under Account, or see kiff.dev/tafs/privacy#rights.

PLANS
Solo, with 500 credits a month, and packs of credits that never expire, both bought in the app through Google Play. Each run of a taf uses credits for the AI it used. A quiet check, when nothing is new, costs nothing. Coach is included: enough to set up about 4 new jobs a month. Past that, Coach's help uses your credits. There's no free trial. Plans and prices: kiff.dev/tafs

tafs terms: https://kiff.dev/tafs/terms
Privacy: https://kiff.dev/tafs/privacy
```

## German (de)

### App Store

**Name** (27/30): tafs: KI-Agenten für Firmen

**Subtitle** (23/30): Deine Vormittage zurück

**Promotional text** (164/170):

```
Support-Tickets, neue Leads, verspätete Pakete: Gib sie an einen taf ab und hol dir deine Vormittage zurück. Er hält deine Limits ein, Wichtiges wartet auf dein Ja.
```

**Keywords** (87/100):

```
Automatisierung,Assistent,Support,Tickets,Leads,Pakete,Kunden,Freigabe,Workflow,Routine
```

**Description** (3200/4000):

```
They taf. You kiff.
Automatisiere dein Unternehmen, ohne die Kontrolle abzugeben.

Jeden Tag stapeln sich dieselben Aufgaben. Ein Ticket, das über Nacht liegen bleibt, wird zum verärgerten Kunden. Ein Lead, der einen Tag wartet, kauft woanders. Ein verspätetes Paket, das niemand erwähnt, wird zur Erstattungsanfrage.

Mit tafs gibst du diese Aufgaben ab. Sag Coach die Aufgabe in deinen eigenen Worten oder wähle eine fertige. Coach, der KI-Assistent in tafs, verbindet deine Apps und baut einen taf: einen KI-Agenten oder KI-Kollegen, der diese Aufgabe jeden Tag erledigt. So bleibt dir Zeit für die Arbeit, die dir wirklich Freude macht.

WARUM DU IHN MACHEN LASSEN KANNST
Jeder taf arbeitet mit einer Card, die du unterschreibst: was er selbst macht, was er dich zuerst fragt und was er nie macht. KIFF prüft jede Aktion gegen seine Card, außerhalb der KI, bevor sie deine Apps erreicht. Kein Prompt ändert ein Limit, auch kein Trick in einer E-Mail. Alles Große wartet auf deinem Handy auf dein Ja, mit Face ID oder Touch ID. Keine Antwort heißt Nein.

AUFGABEN, DIE DU HEUTE ABGEBEN KANNST
• Kein Ticket wartet: bestätigt jedes Support-Ticket noch am selben Tag und gibt alles, was Geld verspricht, an dich weiter.
• Verlier keinen Lead mehr an eine langsame Antwort: macht aus jedem neuen Formulareintrag einen Deal und schickt innerhalb einer Stunde eine erste Antwort.
• Sag es Kunden, bevor sie fragen: warnt sie, wenn sich ein Paket verspätet. Ein Neuversand wartet auf dein Ja.
• Halte Kunden, die kündigen: bietet an, was deine Card erlaubt, und alles Weitere wartet auf dich.
Weitere kommen: Fragen zu Bestellungen aus deinem Shop beantworten, neuen Leuten ihre Apps einrichten und sie Ausscheidenden wieder entziehen, Termine und Belege. Jedes Limit kannst du ändern.

WAS DU SIEHST
• Braucht dich: was auf dein Ja wartet.
• Protokoll: alles, was deine tafs getan haben, das Neueste zuerst, mit einem Beleg für jede Aktion, die durchging.
• Chat: Frag einen taf, was er getan hat, oder sag ihm, was er anders machen soll, und verfolge seine Arbeit live.
• Du entscheidest, was wirklich passiert ist: Wenn eine App nicht bestätigen kann, dass eine Aktion durchging, fragt dich tafs „Ist das passiert?“ Nichts zählt auf Verdacht als erledigt.

DEINE DATEN
Der taf sieht nie deine Passwörter oder Tokens. Genehmigungen werden mit einem Schlüssel signiert, der in der Sicherheitshardware deines Handys liegt. Mit Anhalten stoppst du einen taf oder alle mit einem Tippen. Keine Werbung, keine Tracker. Lösch dein Konto in der App unter „Konto“, oder siehe kiff.dev/de/privacy#delete-account.

TARIFE
Solo mit 500 Credits im Monat und Credit-Pakete, die nie verfallen, beides in der App über den App Store gekauft. Jeder Lauf eines tafs verbraucht Credits für die KI, die er genutzt hat. Eine ruhige Prüfung, wenn nichts neu ist, kostet nichts. Coach ist inklusive: genug, um etwa 4 neue Aufgaben im Monat einzurichten. Darüber hinaus nutzt die Hilfe von Coach deine Credits. Es gibt keine kostenlose Testphase.

Nutzungsbedingungen (EULA): https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
tafs-Bedingungen: https://kiff.dev/de/terms
Datenschutz: https://kiff.dev/de/privacy
```

### Google Play

**Title** (27/30): tafs: KI-Agenten für Firmen

**Short description** (73/80): KI-Agenten für Erstattungen, Rechnungen und Leads. Du hast die Kontrolle.

**Full description** (3320/4000):

```
They taf. You kiff.
Automatisiere dein Unternehmen, ohne die Kontrolle abzugeben.

Jeden Tag stapeln sich dieselben Aufgaben. Eine Erstattung, die über Nacht liegen bleibt, kann zur Rückbuchung werden, mit einer Gebühr, die du womöglich sogar zahlst, wenn du gewinnst. Wer spät zahlt, zahlt weiter spät. Ein Lead, der einen Tag wartet, kauft woanders.

Mit tafs gibst du diese Aufgaben ab. Sag Coach die Aufgabe in deinen eigenen Worten oder wähle eine fertige. Coach, der KI-Assistent in tafs, verbindet deine Apps und baut einen taf: einen KI-Agenten oder KI-Kollegen, der diese Aufgabe jeden Tag erledigt. So bleibt dir Zeit für die Arbeit, die dir wirklich Freude macht.

WARUM DU IHN MACHEN LASSEN KANNST
Jeder taf arbeitet mit einer Card, die du unterschreibst: was er selbst macht, was er dich zuerst fragt und was er nie macht. KIFF prüft jede Aktion gegen seine Card, außerhalb der KI, bevor sie deine Apps erreicht. Kein Prompt ändert ein Limit, auch kein Trick in einer E-Mail. Alles Große wartet auf deinem Handy auf dein Ja, mit Fingerabdruck oder Gesicht. Keine Antwort heißt Nein.

AUFGABEN, DIE DU HEUTE ABGEBEN KANNST
• Keine Erstattung wartet über Nacht: beantwortet Erstattungsanfragen aus dem Support und erstattet innerhalb der Card, zum Beispiel bis 150 € pro Fall und 2.000 € am Tag.
• Werde bezahlt, ohne hinterherzulaufen: erinnert Kunden nach Plan an überfällige Rechnungen und bewegt kein Geld.
• Verlier keinen Lead mehr an eine langsame Antwort: macht aus jedem neuen Formulareintrag einen Deal und schickt innerhalb einer Stunde eine erste Antwort.
• Sag es Kunden, bevor sie fragen: warnt sie, wenn sich ein Paket verspätet. Ein Neuversand wartet auf dein Ja.
Weitere gibt es auch fertig: Termine, Belege und Kunden halten, die kündigen. Jedes Limit kannst du ändern.

WAS DU SIEHST
• Braucht dich: was auf dein Ja wartet.
• Protokoll: alles, was deine tafs getan haben, das Neueste zuerst, mit einem Beleg für jede Aktion, die durchging.
• Chat: Frag einen taf, was er getan hat, oder sag ihm, was er anders machen soll, und verfolge seine Arbeit live.
• Du entscheidest, was wirklich passiert ist: Wenn eine App nicht bestätigen kann, dass eine Zahlung durchging, fragt dich tafs „Ist das passiert?“ Nichts zählt auf Verdacht als erledigt.
• Auf einer Wear-OS-Uhr zeigt die tafs-Kachel, solange die Uhr entsperrt ist, wie viele zurückgehaltene Aufrufe dich brauchen, und öffnet tafs auf der Uhr.

DEINE DATEN
Der taf sieht nie deine Passwörter oder Tokens. Genehmigungen werden mit einem Schlüssel signiert, der in der Sicherheitshardware deines Handys liegt. Mit Anhalten stoppst du einen taf oder alle mit einem Tippen. Keine Werbung, keine Tracker. Lösch dein Konto in der App unter „Konto“, oder siehe kiff.dev/de/tafs/privacy#rights.

TARIFE
Solo mit 500 Credits im Monat und Credit-Pakete, die nie verfallen, beides in der App über Google Play gekauft. Jeder Lauf eines tafs verbraucht Credits für die KI, die er genutzt hat. Eine ruhige Prüfung, wenn nichts neu ist, kostet nichts. Coach ist inklusive: genug, um etwa 4 neue Aufgaben im Monat einzurichten. Darüber hinaus nutzt die Hilfe von Coach deine Credits. Es gibt keine kostenlose Testphase. Tarife und Preise: kiff.dev/de/tafs

tafs-Bedingungen: https://kiff.dev/de/tafs/terms
Datenschutz: https://kiff.dev/de/tafs/privacy
```

## French (fr)

### App Store

**Name** (29/30): tafs : agents IA d'entreprise

**Subtitle** (22/30): Retrouvez vos matinées

**Promotional text** (164/170):

```
Tickets de support, nouveaux prospects, colis en retard : confiez-les à un taf et retrouvez vos matinées. Il agit dans vos limites, et l'important attend votre oui.
```

**Keywords** (92/100):

```
automatisation,assistant,support,tickets,prospects,colis,clients,validation,workflow,routine
```

**Description** (3301/4000):

```
They taf. You kiff.
Automatisez votre entreprise sans perdre le contrôle.

Chaque jour, les mêmes tâches s'accumulent. Un ticket laissé pour la nuit devient un client mécontent. Un prospect qui attend un jour achète ailleurs. Un colis en retard dont personne ne parle devient une demande de remboursement.

Avec tafs, vous confiez ces tâches. Décrivez la tâche à Coach avec vos mots, ou choisissez-en une toute prête. Coach, l'assistant IA de tafs, connecte vos apps et construit un taf : un agent IA, ou coéquipier IA, qui fait cette tâche chaque jour. Vous gardez votre temps pour le travail qui vous plaît vraiment.

POURQUOI VOUS POUVEZ LUI FAIRE CONFIANCE
Chaque taf travaille avec une Card que vous signez : ce qu'il fait seul, ce qu'il vous demande d'abord, et ce qu'il ne fait jamais. Chaque action est vérifiée par KIFF au regard de sa Card, en dehors de l'IA, avant d'atteindre vos apps. Aucun prompt ne change une limite, pas même une ruse dans un e-mail. Tout ce qui est important attend votre oui sur votre téléphone, avec Face ID ou Touch ID. Pas de réponse veut dire non.

DES TÂCHES À CONFIER DÈS AUJOURD'HUI
• Aucun ticket n'attend : accuse réception de chaque ticket de support le jour même, et vous transmet tout ce qui promet de l'argent.
• Ne perdez plus un prospect à cause d'une réponse lente : transforme chaque nouvelle entrée de formulaire en affaire et envoie une première réponse dans l'heure.
• Prévenez les clients avant qu'ils ne demandent : les avertit quand un colis est en retard. Un renvoi attend votre oui.
• Gardez les clients qui résilient : propose ce que votre Card permet, et tout le reste vous attend.
D'autres arrivent : répondre aux questions sur les commandes de votre boutique, donner leurs apps aux nouveaux arrivants et les retirer à ceux qui partent, rendez-vous et reçus. Chaque limite se change à votre guise.

CE QUE VOUS VOYEZ
• Vous attend : ce qui attend votre oui.
• Registre : tout ce que vos tafs ont fait, du plus récent au plus ancien, avec un reçu pour chaque action passée.
• Chat : demandez à un taf ce qu'il a fait, ou dites-lui quoi faire autrement, et suivez son travail en direct.
• Vous décidez de ce qui s'est vraiment passé : quand une app ne peut pas confirmer qu'une action est passée, tafs vous demande « Est-ce arrivé ? » Rien n'est compté comme fait sur une supposition.

VOS DONNÉES
Le taf ne voit jamais vos mots de passe ni vos jetons. Les approbations sont signées avec une clé conservée dans le matériel sécurisé de votre téléphone. Bloquer arrête un taf, ou tous, d'un geste. Pas de publicité, pas de traceurs. Supprimez votre compte dans l'app, depuis Compte, ou voir kiff.dev/fr/privacy#delete-account.

FORFAITS
Solo, avec 500 crédits par mois, et des packs de crédits qui n'expirent jamais, tous deux achetés dans l'app via l'App Store. Chaque exécution d'un taf utilise des crédits pour l'IA qu'elle a utilisée. Une vérification quand rien n'est nouveau ne coûte rien. Coach est inclus : de quoi mettre en place environ 4 nouvelles tâches par mois. Au-delà, l'aide de Coach utilise vos crédits. Il n'y a pas d'essai gratuit.

Conditions d'utilisation (EULA): https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
Conditions de tafs: https://kiff.dev/fr/terms
Confidentialité: https://kiff.dev/fr/privacy
```

### Google Play

**Title** (29/30): tafs : agents IA d'entreprise

**Short description** (78/80): Confiez remboursements, factures et prospects à des agents IA. Gardez la main.

**Full description** (3451/4000):

```
They taf. You kiff.
Automatisez votre entreprise sans perdre le contrôle.

Chaque jour, les mêmes tâches s'accumulent. Un remboursement laissé jusqu'au lendemain peut devenir une rétrofacturation, avec des frais que vous payez parfois même si vous gagnez. Les mauvais payeurs restent en retard. Un prospect qui attend un jour achète ailleurs.

Avec tafs, vous confiez ces tâches. Décrivez la tâche à Coach avec vos mots, ou choisissez-en une toute prête. Coach, l'assistant IA de tafs, connecte vos apps et construit un taf : un agent IA, ou coéquipier IA, qui fait cette tâche chaque jour. Vous gardez votre temps pour le travail qui vous plaît vraiment.

POURQUOI VOUS POUVEZ LUI FAIRE CONFIANCE
Chaque taf travaille avec une Card que vous signez : ce qu'il fait seul, ce qu'il vous demande d'abord, et ce qu'il ne fait jamais. Chaque action est vérifiée par KIFF au regard de sa Card, en dehors de l'IA, avant d'atteindre vos apps. Aucun prompt ne change une limite, pas même une ruse dans un e-mail. Tout ce qui est important attend votre oui sur votre téléphone, avec votre empreinte ou votre visage. Pas de réponse veut dire non.

DES TÂCHES À CONFIER DÈS AUJOURD'HUI
• Aucun remboursement n'attend jusqu'au lendemain : répond aux demandes de remboursement du support et rembourse dans les limites de la Card, par exemple jusqu'à 150 € chacun et 2 000 € par jour.
• Soyez payé sans relancer : relance les clients pour les factures en retard selon un calendrier et ne déplace aucun argent.
• Ne perdez plus un prospect à cause d'une réponse lente : transforme chaque nouvelle entrée de formulaire en affaire et envoie une première réponse dans l'heure.
• Prévenez les clients avant qu'ils ne demandent : les avertit quand un colis est en retard. Un renvoi attend votre oui.
D'autres sont prêtes aussi : rendez-vous, justificatifs et clients à retenir quand ils résilient. Vous pouvez changer chaque limite.

CE QUE VOUS VOYEZ
• Vous attend : ce qui attend votre oui.
• Registre : tout ce que vos tafs ont fait, du plus récent au plus ancien, avec un reçu pour chaque action passée.
• Chat : demandez à un taf ce qu'il a fait, ou dites-lui quoi faire autrement, et suivez son travail en direct.
• Vous décidez de ce qui s'est vraiment passé : quand une app ne peut pas confirmer qu'un paiement est passé, tafs vous demande « Est-ce arrivé ? » Rien n'est compté comme fait sur une supposition.
• Sur une montre Wear OS, la vignette tafs indique combien d'appels retenus vous attendent quand la montre est déverrouillée, et ouvre tafs sur la montre.

VOS DONNÉES
Le taf ne voit jamais vos mots de passe ni vos jetons. Les approbations sont signées avec une clé conservée dans le matériel sécurisé de votre téléphone. Bloquer arrête un taf, ou tous, d'un geste. Pas de publicité, pas de traceurs. Supprimez votre compte dans l'app, depuis Compte, ou voir kiff.dev/fr/tafs/privacy#rights.

FORFAITS
Solo, avec 500 crédits par mois, et des packs de crédits qui n'expirent jamais, tous deux achetés dans l'app via Google Play. Chaque exécution d'un taf utilise des crédits pour l'IA qu'elle a utilisée. Une vérification quand rien n'est nouveau ne coûte rien. Coach est inclus : de quoi mettre en place environ 4 nouvelles tâches par mois. Au-delà, l'aide de Coach utilise vos crédits. Il n'y a pas d'essai gratuit. Forfaits et prix : kiff.dev/fr/tafs

Conditions de tafs: https://kiff.dev/fr/tafs/terms
Confidentialité: https://kiff.dev/fr/tafs/privacy
```

## Spanish (es)

### App Store

**Name** (30/30): tafs: agentes IA para empresas

**Subtitle** (20/30): Recupera tus mañanas

**Promotional text** (163/170):

```
Tickets de soporte, contactos nuevos, paquetes con retraso: pásaselos a un taf y recupera tus mañanas. Trabaja dentro de tus límites, y lo importante espera tu sí.
```

**Keywords** (92/100):

```
automatización,asistente,soporte,tickets,contactos,paquetes,clientes,aprobación,flujo,rutina
```

**Description** (3039/4000):

```
They taf. You kiff.
Automatiza tu negocio sin perder el control.

Cada día se acumulan las mismas tareas. Un ticket que se queda sin respuesta de un día para otro acaba en un cliente enfadado. Un contacto que espera un día compra en otro sitio. Un paquete con retraso del que nadie avisa acaba en una solicitud de reembolso.

Con tafs, delegas esas tareas. Cuéntale a Coach la tarea con tus palabras o elige una ya hecha. Coach, el asistente de IA de tafs, conecta tus apps y crea un taf: un agente de IA, o compañero de IA, que hace esa tarea cada día. Así dedicas tu tiempo al trabajo que de verdad te gusta.

POR QUÉ PUEDES DEJARLO HACER
Cada taf trabaja con una Card que tú firmas: lo que hace por su cuenta, lo que te pregunta primero y lo que nunca hace. KIFF comprueba cada acción contra su Card, fuera de la IA, antes de que llegue a tus apps. Ningún prompt cambia un límite, ni siquiera un truco en un correo. Todo lo importante espera tu sí en tu teléfono, con Face ID o Touch ID. Sin respuesta, es un no.

TAREAS QUE PUEDES DELEGAR HOY
• Ningún ticket espera: acusa recibo de cada ticket de soporte el mismo día y te pasa todo lo que prometa dinero.
• No pierdas ni un contacto por responder tarde: convierte cada nueva entrada del formulario en una oportunidad y envía una primera respuesta en menos de una hora.
• Avisa a los clientes antes de que pregunten: les avisa cuando un paquete va con retraso. Un reenvío espera tu sí.
• Conserva a los clientes que cancelan: ofrece lo que tu Card permite, y todo lo demás te espera.
Vienen más: responder preguntas sobre pedidos de tu tienda, dar sus apps a quien entra y quitárselas a quien se va, reservas y recibos. Cada límite lo cambias tú.

LO QUE VES
• Te necesita: lo que espera tu sí.
• Registro: todo lo que hicieron tus tafs, lo más reciente primero, con un recibo por cada acción que salió adelante.
• Chat: pregunta a un taf qué hizo, o dile qué hacer de otra forma, y sigue su trabajo mientras avanza.
• Tú decides qué pasó de verdad: cuando una app no puede confirmar que una acción se hizo, tafs te pregunta «¿Ocurrió esto?». Nada se da por hecho a ciegas.

TUS DATOS
El taf nunca ve tus contraseñas ni tus tokens. Las aprobaciones se firman con una clave guardada en el hardware seguro de tu teléfono. Bloquear detiene un taf, o todos, con un toque. Sin anuncios, sin rastreadores. Borra tu cuenta en la app, en Cuenta, o consulta kiff.dev/es/privacy#delete-account.

PLANES
Solo, con 500 créditos al mes, y paquetes de créditos que no caducan nunca, ambos comprados en la app a través del App Store. Cada ejecución de un taf usa créditos por la IA que utilizó. Una comprobación tranquila, cuando no hay nada nuevo, no cuesta nada. Coach está incluido: lo suficiente para configurar unos 4 trabajos nuevos al mes. Pasado eso, la ayuda de Coach usa tus créditos. No hay prueba gratuita.

Condiciones de uso (EULA): https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
Condiciones de tafs: https://kiff.dev/es/terms
Privacidad: https://kiff.dev/es/privacy
```

### Google Play

**Title** (30/30): tafs: agentes IA para empresas

**Short description** (79/80): Delega reembolsos, facturas y contactos en agentes de IA. Tú tienes el control.

**Full description** (3157/4000):

```
They taf. You kiff.
Automatiza tu negocio sin perder el control.

Cada día se acumulan las mismas tareas. Un reembolso que espera hasta mañana puede acabar en un contracargo, con una comisión que quizá pagues aunque ganes. Quien paga tarde sigue pagando tarde. Un lead que espera un día compra en otra parte.

Con tafs, delegas esas tareas. Cuéntale a Coach la tarea con tus palabras o elige una ya hecha. Coach, el asistente de IA de tafs, conecta tus apps y crea un taf: un agente de IA, o compañero de IA, que hace esa tarea cada día. Así dedicas tu tiempo al trabajo que de verdad te gusta.

POR QUÉ PUEDES DEJARLO HACER
Cada taf trabaja con una Card que tú firmas: lo que hace por su cuenta, lo que te pregunta primero y lo que nunca hace. KIFF comprueba cada acción contra su Card, fuera de la IA, antes de que llegue a tus apps. Ningún prompt cambia un límite, ni siquiera un truco en un correo. Todo lo importante espera tu sí en tu teléfono, con tu huella o tu cara. Sin respuesta, es un no.

TAREAS QUE PUEDES DELEGAR HOY
• Ningún reembolso espera hasta mañana: responde las solicitudes de reembolso del servicio de atención y reembolsa dentro de la Card, por ejemplo hasta 150 € cada uno y 2.000 € al día.
• Cobra sin perseguir a nadie: recuerda a los clientes sus facturas vencidas según un calendario y no mueve dinero.
• No pierdas ni un contacto por responder tarde: convierte cada nueva entrada del formulario en una oportunidad y envía una primera respuesta en menos de una hora.
• Avisa a los clientes antes de que pregunten: les avisa cuando un paquete va con retraso. Un reenvío espera tu sí.
Vienen más ya listas: reservas, recibos y retener a clientes que cancelan. Cada límite lo puedes cambiar tú.

LO QUE VES
• Te necesita: lo que espera tu sí.
• Registro: todo lo que hicieron tus tafs, lo más reciente primero, con un recibo por cada acción que salió adelante.
• Chat: pregunta a un taf qué hizo, o dile qué hacer de otra forma, y sigue su trabajo mientras avanza.
• Tú decides qué pasó de verdad: cuando una app no puede confirmar que un pago se hizo, tafs te pregunta «¿Ocurrió esto?». Nada se da por hecho a ciegas.
• En un reloj Wear OS, la tarjeta de tafs muestra cuántas llamadas retenidas te necesitan mientras el reloj está desbloqueado y abre tafs en el reloj.

TUS DATOS
El taf nunca ve tus contraseñas ni tus tokens. Las aprobaciones se firman con una clave guardada en el hardware seguro de tu teléfono. Bloquear detiene un taf, o todos, con un toque. Sin anuncios, sin rastreadores. Borra tu cuenta en la app, en Cuenta, o consulta kiff.dev/es/tafs/privacy#rights.

PLANES
Solo, con 500 créditos al mes, y paquetes de créditos que no caducan nunca, ambos comprados en la app a través de Google Play. Cada ejecución de un taf usa créditos por la IA que utilizó. Una comprobación tranquila, cuando no hay nada nuevo, no cuesta nada. Coach está incluido: lo suficiente para configurar unos 4 trabajos nuevos al mes. Pasado eso, la ayuda de Coach usa tus créditos. No hay prueba gratuita. Planes y precios: kiff.dev/es/tafs

Condiciones de tafs: https://kiff.dev/es/tafs/terms
Privacidad: https://kiff.dev/es/tafs/privacy
```

## Italian (it)

### App Store

**Name** (27/30): tafs: agenti IA per aziende

**Subtitle** (25/30): Riprenditi le tue mattine

**Promotional text** (162/170):

```
Ticket di assistenza, nuovi contatti, pacchi in ritardo: affidali a un taf e riprenditi le tue mattine. Lavora nei tuoi limiti, e ciò che conta aspetta il tuo sì.
```

**Keywords** (94/100):

```
automazione,assistente,assistenza,ticket,contatti,pacchi,clienti,approvazione,workflow,routine
```

**Description** (3115/4000):

```
They taf. You kiff.
Automatizza la tua attività senza rinunciare al controllo.

Ogni giorno si accumulano le stesse attività. Un ticket lasciato per la notte diventa un cliente arrabbiato. Un contatto che aspetta un giorno compra altrove. Un pacco in ritardo di cui nessuno parla diventa una richiesta di rimborso.

Con tafs, affidi queste attività. Descrivi l'attività a Coach con parole tue, o scegline una pronta. Coach, l'assistente IA di tafs, collega le tue app e crea un taf: un agente IA, o collega IA, che fa quell'attività ogni giorno. Così dedichi il tuo tempo al lavoro che ti piace davvero.

PERCHÉ PUOI LASCIARLO FARE
Ogni taf lavora con una Card che firmi tu: cosa fa da solo, cosa ti chiede prima e cosa non fa mai. Ogni azione viene verificata da KIFF rispetto alla sua Card, fuori dall'IA, prima che raggiunga le tue app. Nessun prompt cambia un limite, nemmeno un trucco in un'email. Tutto ciò che conta aspetta il tuo sì sul telefono, con Face ID o Touch ID. Nessuna risposta vuol dire no.

ATTIVITÀ DA AFFIDARE GIÀ OGGI
• Nessun ticket aspetta: conferma ogni ticket di assistenza in giornata e ti passa tutto ciò che promette soldi.
• Non perdere più un contatto per una risposta lenta: trasforma ogni nuova compilazione del modulo in un'opportunità e invia una prima risposta entro un'ora.
• Avvisa i clienti prima che chiedano: li avverte quando un pacco è in ritardo. Una nuova spedizione aspetta il tuo sì.
• Trattieni i clienti che disdicono: offre ciò che la tua Card consente, e tutto il resto aspetta te.
Altre in arrivo: rispondere alle domande sugli ordini del tuo negozio, dare le app a chi arriva e toglierle a chi se ne va, prenotazioni e ricevute. Ogni limite lo cambi tu.

COSA VEDI
• Ti aspetta: ciò che aspetta il tuo sì.
• Registro: tutto ciò che hanno fatto i tuoi tafs, dal più recente, con una ricevuta per ogni azione andata a buon fine.
• Chat: chiedi a un taf cosa ha fatto, o digli cosa fare in modo diverso, e segui il suo lavoro mentre procede.
• Decidi tu cosa è successo davvero: quando un'app non riesce a confermare che un'azione è andata a buon fine, tafs ti chiede «È successo?». Niente viene considerato fatto per supposizione.

I TUOI DATI
Il taf non vede mai le tue password né i tuoi token. Le approvazioni sono firmate con una chiave custodita nell'hardware sicuro del tuo telefono. Blocca ferma un taf, o tutti, con un tocco. Niente pubblicità, niente tracker. Elimina il tuo account nell'app, da Account, oppure vedi kiff.dev/it/privacy#delete-account.

PIANI
Solo, con 500 crediti al mese, e pacchetti di crediti che non scadono mai, entrambi acquistati nell'app tramite l'App Store. Ogni esecuzione di un taf usa crediti per l'IA che ha usato. Un controllo tranquillo, quando non c'è niente di nuovo, non costa nulla. Coach è incluso: abbastanza per configurare circa 4 nuovi lavori al mese. Oltre questa soglia, l'aiuto di Coach usa i tuoi crediti. Non c'è una prova gratuita.

Condizioni d'uso (EULA): https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
Condizioni di tafs: https://kiff.dev/it/terms
Privacy: https://kiff.dev/it/privacy
```

### Google Play

**Title** (27/30): tafs: agenti IA per aziende

**Short description** (74/80): Affida rimborsi, fatture e contatti ad agenti IA. Il controllo resta a te.

**Full description** (3266/4000):

```
They taf. You kiff.
Automatizza la tua attività senza rinunciare al controllo.

Ogni giorno si accumulano le stesse attività. Un rimborso lasciato fino a domani può diventare un chargeback, con una commissione che potresti pagare anche se vinci. Chi paga in ritardo continua a farlo. Un lead che aspetta un giorno compra altrove.

Con tafs, affidi queste attività. Descrivi l'attività a Coach con parole tue, o scegline una pronta. Coach, l'assistente IA di tafs, collega le tue app e crea un taf: un agente IA, o collega IA, che fa quell'attività ogni giorno. Così dedichi il tuo tempo al lavoro che ti piace davvero.

PERCHÉ PUOI LASCIARLO FARE
Ogni taf lavora con una Card che firmi tu: cosa fa da solo, cosa ti chiede prima e cosa non fa mai. Ogni azione viene verificata da KIFF rispetto alla sua Card, fuori dall'IA, prima che raggiunga le tue app. Nessun prompt cambia un limite, nemmeno un trucco in un'email. Tutto ciò che conta aspetta il tuo sì sul telefono, con l'impronta o il volto. Nessuna risposta vuol dire no.

ATTIVITÀ DA AFFIDARE GIÀ OGGI
• Nessun rimborso aspetta fino a domani: risponde alle richieste di rimborso dall'assistenza e rimborsa nei limiti della Card, per esempio fino a 150 € ciascuno e 2.000 € al giorno.
• Fatti pagare senza rincorrere nessuno: ricorda ai clienti le fatture scadute secondo un calendario e non muove denaro.
• Non perdere più un contatto per una risposta lenta: trasforma ogni nuova compilazione del modulo in un'opportunità e invia una prima risposta entro un'ora.
• Avvisa i clienti prima che chiedano: li avverte quando un pacco è in ritardo. Una nuova spedizione aspetta il tuo sì.
Altre sono già pronte: prenotazioni, ricevute e trattenere i clienti che disdicono. Ogni limite lo puoi cambiare tu.

COSA VEDI
• Ti aspetta: ciò che aspetta il tuo sì.
• Registro: tutto ciò che hanno fatto i tuoi tafs, dal più recente, con una ricevuta per ogni azione andata a buon fine.
• Chat: chiedi a un taf cosa ha fatto, o digli cosa fare in modo diverso, e segui il suo lavoro mentre procede.
• Decidi tu cosa è successo davvero: quando un'app non riesce a confermare che un pagamento è andato a buon fine, tafs ti chiede «È successo?». Niente viene considerato fatto per supposizione.
• Su un orologio Wear OS, il riquadro di tafs mostra quante chiamate trattenute ti aspettano mentre l'orologio è sbloccato e apre tafs sull'orologio.

I TUOI DATI
Il taf non vede mai le tue password né i tuoi token. Le approvazioni sono firmate con una chiave custodita nell'hardware sicuro del tuo telefono. Blocca ferma un taf, o tutti, con un tocco. Niente pubblicità, niente tracker. Elimina il tuo account nell'app, da Account, oppure vedi kiff.dev/it/tafs/privacy#rights.

PIANI
Solo, con 500 crediti al mese, e pacchetti di crediti che non scadono mai, entrambi acquistati nell'app tramite Google Play. Ogni esecuzione di un taf usa crediti per l'IA che ha usato. Un controllo tranquillo, quando non c'è niente di nuovo, non costa nulla. Coach è incluso: abbastanza per configurare circa 4 nuovi lavori al mese. Oltre questa soglia, l'aiuto di Coach usa i tuoi crediti. Non c'è una prova gratuita. Piani e prezzi: kiff.dev/it/tafs

Condizioni di tafs: https://kiff.dev/it/tafs/terms
Privacy: https://kiff.dev/it/tafs/privacy
```

## Portuguese (pt)

### App Store

**Name** (30/30): tafs: agentes IA para empresas

**Subtitle** (23/30): Recupere as suas manhãs

**Promotional text** (167/170):

```
Tickets de suporte, novos contactos, encomendas atrasadas: entregue-os a um taf e recupere as suas manhãs. Trabalha nos seus limites, e o importante aguarda o seu sim.
```

**Keywords** (93/100):

```
automatização,assistente,suporte,tickets,contactos,encomendas,clientes,aprovação,fluxo,rotina
```

**Description** (3112/4000):

```
They taf. You kiff.
Automatize o seu negócio sem perder o controlo.

Todos os dias acumulam-se as mesmas tarefas. Um ticket deixado para o dia seguinte torna-se um cliente zangado. Um contacto que espera um dia compra noutro lado. Uma encomenda atrasada de que ninguém fala torna-se um pedido de reembolso.

Com tafs, entrega essas tarefas. Diga ao Coach a tarefa por palavras suas, ou escolha uma já pronta. O Coach, o assistente de IA do tafs, liga as suas apps e cria um taf: um agente de IA, ou colega de IA, que faz essa tarefa todos os dias. Assim dedica o seu tempo ao trabalho de que realmente gosta.

PORQUE PODE DEIXÁ-LO TRABALHAR
Cada taf trabalha com um Card que assina: o que faz sozinho, o que lhe pergunta primeiro e o que nunca faz. O KIFF verifica cada ação face ao seu Card, fora da IA, antes de chegar às suas apps. Nenhum prompt muda um limite, nem sequer um truque num email. Tudo o que é importante aguarda o seu sim no seu telemóvel, com Face ID ou Touch ID. Sem resposta, é não.

TAREFAS QUE PODE ENTREGAR HOJE
• Nenhum ticket fica à espera: confirma a receção de cada ticket de suporte no próprio dia e passa-lhe tudo o que prometa dinheiro.
• Nunca perca um contacto por responder tarde: transforma cada novo preenchimento do formulário numa oportunidade e envia uma primeira resposta em menos de uma hora.
• Avise os clientes antes de perguntarem: avisa-os quando uma encomenda se atrasa. Um reenvio aguarda o seu sim.
• Mantenha os clientes que cancelam: oferece o que o seu Card permite, e tudo o resto aguarda por si.
Há mais a caminho: responder a perguntas sobre encomendas da sua loja, dar as apps a quem entra e retirá-las a quem sai, marcações e recibos. Cada limite é seu para mudar.

O QUE VÊ
• Precisa de si: o que espera pelo seu sim.
• Registo: tudo o que os seus tafs fizeram, do mais recente para o mais antigo, com um recibo por cada ação que avançou.
• Chat: pergunte a um taf o que fez, ou diga-lhe o que fazer de outra forma, e acompanhe o trabalho enquanto decorre.
• Decide o que aconteceu mesmo: quando uma app não consegue confirmar que uma ação foi feita, o tafs pergunta-lhe «Isto aconteceu?». Nada é dado como feito por palpite.

OS SEUS DADOS
O taf nunca vê as suas palavras-passe nem os seus tokens. As aprovações são assinadas com uma chave guardada no hardware seguro do seu telemóvel. Bloquear para um taf, ou todos, com um toque. Sem anúncios, sem rastreadores. Elimine a sua conta na app, em Conta, ou consulte kiff.dev/pt/privacy#delete-account.

PLANOS
Solo, com 500 créditos por mês, e pacotes de créditos que nunca expiram, ambos comprados na app através da App Store. Cada execução de um taf usa créditos pela IA que utilizou. Uma verificação calma, quando não há nada de novo, não custa nada. O Coach está incluído: o suficiente para configurar cerca de 4 novos trabalhos por mês. Depois disso, a ajuda do Coach usa os seus créditos. Não há período de teste gratuito.

Termos de Utilização (EULA): https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
Termos do tafs: https://kiff.dev/pt/terms
Privacidade: https://kiff.dev/pt/privacy
```

### Google Play

**Title** (30/30): tafs: agentes IA para empresas

**Short description** (75/80): Entregue reembolsos, faturas e contactos a agentes de IA. O controlo é seu.

**Full description** (3233/4000):

```
They taf. You kiff.
Automatize o seu negócio sem perder o controlo.

Todos os dias acumulam-se as mesmas tarefas. Um reembolso que fica para o dia seguinte pode acabar num estorno, com uma taxa que pode pagar mesmo que ganhe. Quem paga tarde continua a pagar tarde. Um contacto que espera um dia compra noutro lado.

Com tafs, entrega essas tarefas. Diga ao Coach a tarefa por palavras suas, ou escolha uma já pronta. O Coach, o assistente de IA do tafs, liga as suas apps e cria um taf: um agente de IA, ou colega de IA, que faz essa tarefa todos os dias. Assim dedica o seu tempo ao trabalho de que realmente gosta.

PORQUE PODE DEIXÁ-LO TRABALHAR
Cada taf trabalha com um Card que assina: o que faz sozinho, o que lhe pergunta primeiro e o que nunca faz. O KIFF verifica cada ação face ao seu Card, fora da IA, antes de chegar às suas apps. Nenhum prompt muda um limite, nem sequer um truque num email. Tudo o que é importante aguarda o seu sim no seu telemóvel, com a sua impressão digital ou o seu rosto. Sem resposta, é não.

TAREFAS QUE PODE ENTREGAR HOJE
• Nenhum reembolso fica para amanhã: responde aos pedidos de reembolso do apoio ao cliente e reembolsa dentro do Card, por exemplo até 150 € cada e 2000 € por dia.
• Receba sem andar atrás de ninguém: lembra os clientes das faturas em atraso segundo um calendário e não movimenta dinheiro.
• Nunca perca um contacto por responder tarde: transforma cada novo preenchimento do formulário numa oportunidade e envia uma primeira resposta em menos de uma hora.
• Avise os clientes antes de perguntarem: avisa-os quando uma encomenda se atrasa. Um reenvio aguarda o seu sim.
Há mais prontas: marcações, recibos e manter clientes que cancelam. Cada limite pode ser alterado por si.

O QUE VÊ
• Precisa de si: o que espera pelo seu sim.
• Registo: tudo o que os seus tafs fizeram, do mais recente para o mais antigo, com um recibo por cada ação que avançou.
• Chat: pergunte a um taf o que fez, ou diga-lhe o que fazer de outra forma, e acompanhe o trabalho enquanto decorre.
• Decide o que aconteceu mesmo: quando uma app não consegue confirmar que um pagamento foi feito, o tafs pergunta-lhe «Isto aconteceu?». Nada é dado como feito por palpite.
• Num relógio Wear OS, o mosaico do tafs mostra quantas chamadas retidas precisam de si enquanto o relógio está desbloqueado e abre o tafs no relógio.

OS SEUS DADOS
O taf nunca vê as suas palavras-passe nem os seus tokens. As aprovações são assinadas com uma chave guardada no hardware seguro do seu telemóvel. Bloquear para um taf, ou todos, com um toque. Sem anúncios, sem rastreadores. Elimine a sua conta na app, em Conta, ou consulte kiff.dev/pt/tafs/privacy#rights.

PLANOS
Solo, com 500 créditos por mês, e pacotes de créditos que nunca expiram, ambos comprados na app através do Google Play. Cada execução de um taf usa créditos pela IA que utilizou. Uma verificação calma, quando não há nada de novo, não custa nada. O Coach está incluído: o suficiente para configurar cerca de 4 novos trabalhos por mês. Depois disso, a ajuda do Coach usa os seus créditos. Não há período de teste gratuito. Planos e preços: kiff.dev/pt/tafs

Termos do tafs: https://kiff.dev/pt/tafs/terms
Privacidade: https://kiff.dev/pt/tafs/privacy
```

## Spanish, Latin America (es-MX)

**Wave 1 (Latin America), App Store only, repo only:** a new localization, Spanish (Mexico), which App Store Connect doesn't have
yet. Adapted from es (es-ES), above, with the same claims and limits, in Mexican usage ("celular",
"envío", "molesto", "vencen"). The names it quotes are the app's own, as a phone in Mexico shows them in Spanish (Te necesita,
Registro, ¿Ocurrió esto?, Cuenta, Bloquear). Its words are read by the language reviewer before it's
applied. Applying it waits for the owner's Wave 1 yes. Play's Latin American listing is es-419.

### App Store

**Name** (30/30): tafs: agentes IA para empresas

**Subtitle** (20/30): Recupera tus mañanas

**Promotional text** (160/170):

```
Tickets de soporte, contactos nuevos, envíos retrasados: pásaselos a un taf y recupera tus mañanas. Trabaja dentro de tus límites, y lo importante espera tu sí.
```

**Keywords** (90/100):

```
automatización,asistente,soporte,tickets,contactos,envíos,clientes,aprobación,flujo,rutina
```

**Description** (3027/4000):

```
They taf. You kiff.
Automatiza tu negocio sin perder el control.

Cada día se acumulan las mismas tareas. Un ticket que se queda sin respuesta de un día para otro acaba en un cliente molesto. Un contacto que espera un día le compra a alguien más. Un envío retrasado del que nadie avisa acaba en una solicitud de reembolso.

Con tafs, delegas esas tareas. Cuéntale a Coach la tarea con tus palabras o elige una ya hecha. Coach, el asistente de IA de tafs, conecta tus apps y crea un taf: un agente de IA, o compañero de IA, que hace esa tarea cada día. Así dedicas tu tiempo al trabajo que de verdad te gusta.

POR QUÉ PUEDES DEJARLO HACER
Cada taf trabaja con una Card que tú firmas: lo que hace por su cuenta, lo que te pregunta primero y lo que nunca hace. KIFF comprueba cada acción contra su Card, fuera de la IA, antes de que llegue a tus apps. Ningún prompt cambia un límite, ni siquiera un truco en un correo. Todo lo importante espera tu sí en tu celular, con Face ID o Touch ID. Sin respuesta, es un no.

TAREAS QUE PUEDES DELEGAR HOY
• Ningún ticket espera: acusa recibo de cada ticket de soporte el mismo día y te pasa todo lo que prometa dinero.
• No pierdas ni un contacto por responder tarde: convierte cada nueva entrada del formulario en una oportunidad y envía una primera respuesta en menos de una hora.
• Avisa a los clientes antes de que pregunten: les avisa cuando un envío se retrasa. Un reenvío espera tu sí.
• Conserva a los clientes que cancelan: ofrece lo que tu Card permite, y todo lo demás te espera.
Vienen más: responder preguntas sobre pedidos de tu tienda, dar sus apps a quien entra y quitárselas a quien se va, reservas y recibos. Cada límite lo cambias tú.

LO QUE VES
• Te necesita: lo que espera tu sí.
• Registro: todo lo que hicieron tus tafs, lo más reciente primero, con un recibo por cada acción que salió adelante.
• Chat: pregúntale a un taf qué hizo, o dile qué hacer de otra forma, y sigue su trabajo mientras avanza.
• Tú decides qué pasó de verdad: cuando una app no puede confirmar que una acción se hizo, tafs te pregunta «¿Ocurrió esto?». Nada se da por hecho a ciegas.

TUS DATOS
El taf nunca ve tus contraseñas ni tus tokens. Las aprobaciones se firman con una clave guardada en el hardware seguro de tu celular. Bloquear detiene un taf, o todos, con un toque. Sin anuncios, sin rastreadores. Borra tu cuenta en la app, en Cuenta, o consulta kiff.dev/es/privacy#delete-account.

PLANES
Solo, con 500 créditos al mes, y paquetes de créditos que nunca vencen, ambos comprados en la app a través del App Store. Cada ejecución de un taf usa créditos por la IA que utilizó. Una revisión tranquila, cuando no hay nada nuevo, no cuesta nada. Coach está incluido: lo suficiente para configurar unos 4 trabajos nuevos al mes. Después de eso, la ayuda de Coach usa tus créditos. No hay prueba gratuita.

Condiciones de uso (EULA): https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
Condiciones de tafs: https://kiff.dev/es/terms
Privacidad: https://kiff.dev/es/privacy
```

## Portuguese, Brazil (pt-BR)

**Wave 1 (Brazil), App Store only, repo only:** a new localization, Portuguese (Brazil), which App Store Connect doesn't have
yet. Adapted from pt (pt-PT), above, with the same claims and limits, in Brazilian usage ("você",
"celular", "contato", "controle", "senhas", "app" masculine). The names it quotes are the app's own, as a phone in Brazil shows
them in the app's Brazilian Portuguese (Precisa de você, Registro, Isto aconteceu?, Conta, Bloquear; tafs#1629), so the listing and the screens match.
Its words are read by the language reviewer before it's applied. Applying it waits for the owner's
Wave 1 yes. Play's listing is pt-BR.

### App Store

**Name** (30/30): tafs: agentes IA para empresas

**Subtitle** (20/30): Recupere suas manhãs

**Promotional text** (164/170):

```
Tickets de suporte, novos contatos, entregas atrasadas: passe tudo para um taf e recupere suas manhãs. Ele trabalha nos seus limites, e o importante espera seu sim.
```

**Keywords** (86/100):

```
automação,assistente,suporte,tickets,contatos,entregas,clientes,aprovação,fluxo,rotina
```

**Description** (3083/4000):

```
They taf. You kiff.
Automatize seu negócio sem perder o controle.

Todo dia as mesmas tarefas se acumulam. Um ticket deixado para o dia seguinte vira um cliente irritado. Um contato que espera um dia compra em outro lugar. Uma entrega atrasada sobre a qual ninguém avisa vira um pedido de reembolso.

Com o tafs, você delega essas tarefas. Conte ao Coach a tarefa com suas palavras, ou escolha uma pronta. O Coach, o assistente de IA do tafs, conecta seus apps e cria um taf: um agente de IA, ou colega de IA, que faz essa tarefa todos os dias. Assim você dedica seu tempo ao trabalho de que realmente gosta.

POR QUE VOCÊ PODE DEIXÁ-LO TRABALHAR
Cada taf trabalha com um Card que você assina: o que ele faz sozinho, o que pergunta antes e o que nunca faz. O KIFF confere cada ação com o Card, fora da IA, antes que ela chegue aos seus apps. Nenhum prompt muda um limite, nem mesmo um truque em um email. Tudo o que é importante espera seu sim no seu celular, com Face ID ou Touch ID. Sem resposta, é não.

TAREFAS QUE VOCÊ PODE DELEGAR HOJE
• Nenhum ticket fica esperando: confirma o recebimento de cada ticket de suporte no mesmo dia e passa para você tudo o que prometa dinheiro.
• Nunca perca um contato por responder tarde: transforma cada novo envio do formulário em uma oportunidade e manda uma primeira resposta em menos de uma hora.
• Avise os clientes antes que perguntem: avisa quando uma entrega atrasa. Um reenvio espera seu sim.
• Mantenha os clientes que cancelam: oferece o que o seu Card permite, e todo o resto espera por você.
Vem mais por aí: responder a perguntas sobre pedidos da sua loja, dar os apps a quem entra e tirá-los de quem sai, agendamentos e recibos. Cada limite é seu para mudar.

O QUE VOCÊ VÊ
• Precisa de você: o que espera seu sim.
• Registro: tudo o que seus tafs fizeram, do mais recente ao mais antigo, com um recibo para cada ação que foi adiante.
• Chat: pergunte a um taf o que ele fez, ou diga como fazer de outro jeito, e acompanhe o trabalho enquanto acontece.
• Você decide o que aconteceu de verdade: quando um app não consegue confirmar que uma ação foi feita, o tafs pergunta «Isto aconteceu?». Nada é dado como feito por suposição.

SEUS DADOS
O taf nunca vê suas senhas nem seus tokens. As aprovações são assinadas com uma chave guardada no hardware seguro do seu celular. Bloquear interrompe um taf, ou todos, com um toque. Sem anúncios, sem rastreadores. Exclua sua conta no app, em Conta, ou consulte kiff.dev/pt/privacy#delete-account.

PLANOS
Solo, com 500 créditos por mês, e pacotes de créditos que nunca expiram, ambos comprados no app pela App Store. Cada execução de um taf usa créditos pela IA que usou. Uma verificação tranquila, quando não há nada de novo, não custa nada. O Coach está incluído: o suficiente para configurar cerca de 4 novos trabalhos por mês. Depois disso, a ajuda do Coach usa seus créditos. Não há período de teste gratuito.

Termos de Uso (EULA): https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
Termos do tafs: https://kiff.dev/pt/terms
Privacidade: https://kiff.dev/pt/privacy
```

## Dutch (nl)

### App Store

**Name** (30/30): tafs: AI-agents voor bedrijven

**Subtitle** (24/30): Krijg je ochtenden terug

**Promotional text** (168/170):

```
Supporttickets, nieuwe leads, vertraagde pakketten: geef ze aan een taf en krijg je ochtenden terug. Het werkt binnen jouw limieten, en alles wat telt wacht op jouw ja.
```

**Keywords** (93/100):

```
automatisering,assistent,support,tickets,leads,pakketten,klanten,goedkeuring,workflow,routine
```

**Description** (3091/4000):

```
They taf. You kiff.
Automatiseer je bedrijf zonder de controle uit handen te geven.

Elke dag stapelen dezelfde taken zich op. Een ticket dat een nacht blijft liggen, wordt een boze klant. Een lead die een dag wacht, koopt ergens anders. Een vertraagd pakket waar niemand iets over zegt, wordt een terugbetalingsverzoek.

Met tafs geef je die taken uit handen. Vertel Coach de taak in je eigen woorden, of kies een kant-en-klare. Coach, de AI-assistent in tafs, koppelt je apps en bouwt een taf: een AI-agent, of AI-collega, die die taak elke dag doet. Zo houd je tijd over voor het werk dat je echt leuk vindt.

WAAROM JE HET KUNT LATEN DOEN
Elk taf werkt met een Card die jij ondertekent: wat het zelf doet, wat het je eerst vraagt en wat het nooit doet. KIFF toetst elke actie aan zijn Card, buiten de AI, voordat die je apps bereikt. Geen prompt verandert een limiet, ook geen truc in een e-mail. Alles wat groot is, wacht op je telefoon op jouw ja, met Face ID of Touch ID. Geen antwoord betekent nee.

TAKEN DIE JE VANDAAG UIT HANDEN KUNT GEVEN
• Geen ticket blijft liggen: bevestigt elk supportticket nog dezelfde dag en geeft alles wat geld belooft aan jou door.
• Verlies nooit meer een lead door een trage reactie: maakt van elke nieuwe formulierinzending een deal en stuurt binnen een uur een eerste antwoord.
• Vertel het klanten voordat ze het vragen: waarschuwt ze als een pakket te laat is. Opnieuw verzenden wacht op jouw ja.
• Houd klanten die opzeggen: biedt aan wat je Card toestaat, en al het andere wacht op jou.
Er komen er meer: vragen over bestellingen uit je winkel beantwoorden, nieuwe mensen hun apps geven en ze weer afnemen van wie vertrekt, afspraken en bonnetjes. Elke limiet pas je zelf aan.

WAT JE ZIET
• Wacht op jou: wat op jouw ja wacht.
• Logboek: alles wat je tafs gedaan hebben, het nieuwste eerst, met een bewijs voor elke actie die doorging.
• Chat: vraag een taf wat het gedaan heeft, of zeg het wat het anders moet doen, en volg zijn werk terwijl het gebeurt.
• Jij bepaalt wat er echt gebeurd is: als een app niet kan bevestigen dat een actie is gelukt, vraagt tafs je „Is dit gebeurd?” Niets telt op goed geluk als gedaan.

JE GEGEVENS
Het taf ziet nooit je wachtwoorden of tokens. Goedkeuringen worden ondertekend met een sleutel in de beveiligde hardware van je telefoon. Stilzetten zet één taf, of allemaal, stil met één tik. Geen advertenties, geen trackers. Verwijder je account in de app, onder Account, of zie kiff.dev/nl/privacy#delete-account.

ABONNEMENTEN
Solo, met 500 credits per maand, en creditpakketten die nooit verlopen, allebei in de app gekocht via de App Store. Elke run van een taf gebruikt credits voor de AI die het gebruikte. Een rustige controle, als er niets nieuws is, kost niets. Coach is inbegrepen: genoeg om zo'n 4 nieuwe taken per maand in te stellen. Daarboven gebruikt de hulp van Coach je credits. Er is geen gratis proefperiode.

Gebruiksvoorwaarden (EULA): https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
Voorwaarden van tafs: https://kiff.dev/nl/terms
Privacy: https://kiff.dev/nl/privacy
```

### Google Play

**Title** (30/30): tafs: AI-agents voor bedrijven

**Short description** (74/80): Geef terugbetalingen, facturen en leads aan AI-agents. Jij houdt controle.

**Full description** (3264/4000):

```
They taf. You kiff.
Automatiseer je bedrijf zonder de controle uit handen te geven.

Elke dag stapelen dezelfde taken zich op. Een terugbetaling die een nacht blijft liggen, kan een terugboeking worden, met kosten die je soms ook betaalt als je wint. Wie laat betaalt, blijft laat betalen. Een lead die een dag wacht, koopt ergens anders.

Met tafs geef je die taken uit handen. Vertel Coach de taak in je eigen woorden, of kies een kant-en-klare. Coach, de AI-assistent in tafs, koppelt je apps en bouwt een taf: een AI-agent, of AI-collega, die die taak elke dag doet. Zo houd je tijd over voor het werk dat je echt leuk vindt.

WAAROM JE HET KUNT LATEN DOEN
Elk taf werkt met een Card die jij ondertekent: wat het zelf doet, wat het je eerst vraagt en wat het nooit doet. KIFF toetst elke actie aan zijn Card, buiten de AI, voordat die je apps bereikt. Geen prompt verandert een limiet, ook geen truc in een e-mail. Alles wat groot is, wacht op je telefoon op jouw ja, met je vingerafdruk of gezicht. Geen antwoord betekent nee.

TAKEN DIE JE VANDAAG UIT HANDEN KUNT GEVEN
• Geen terugbetaling wacht tot morgen: beantwoordt terugbetalingsverzoeken uit de helpdesk en betaalt terug binnen de Card, bijvoorbeeld tot € 150 per stuk en € 2.000 per dag.
• Krijg betaald zonder achter mensen aan te gaan: herinnert klanten volgens een schema aan achterstallige facturen en verplaatst geen geld.
• Verlies nooit meer een lead door een trage reactie: maakt van elke nieuwe formulierinzending een deal en stuurt binnen een uur een eerste antwoord.
• Vertel het klanten voordat ze het vragen: waarschuwt ze als een pakket te laat is. Opnieuw verzenden wacht op jouw ja.
Er zijn er meer kant-en-klaar: afspraken, bonnetjes en klanten behouden die opzeggen. Elke limiet kun je zelf aanpassen.

WAT JE ZIET
• Wacht op jou: wat op jouw ja wacht.
• Logboek: alles wat je tafs gedaan hebben, het nieuwste eerst, met een bewijs voor elke actie die doorging.
• Chat: vraag een taf wat het gedaan heeft, of zeg het wat het anders moet doen, en volg zijn werk terwijl het gebeurt.
• Jij bepaalt wat er echt gebeurd is: als een app niet kan bevestigen dat een betaling is gelukt, vraagt tafs je „Is dit gebeurd?” Niets telt op goed geluk als gedaan.
• Op een Wear OS-horloge toont de tafs-tegel hoeveel vastgehouden aanroepen op jou wachten zolang het horloge ontgrendeld is, en opent tafs op het horloge.

JE GEGEVENS
Het taf ziet nooit je wachtwoorden of tokens. Goedkeuringen worden ondertekend met een sleutel in de beveiligde hardware van je telefoon. Stilzetten zet één taf, of allemaal, stil met één tik. Geen advertenties, geen trackers. Verwijder je account in de app, onder Account, of zie kiff.dev/nl/tafs/privacy#rights.

ABONNEMENTEN
Solo, met 500 credits per maand, en creditpakketten die nooit verlopen, allebei in de app gekocht via Google Play. Elke run van een taf gebruikt credits voor de AI die het gebruikte. Een rustige controle, als er niets nieuws is, kost niets. Coach is inbegrepen: genoeg om zo'n 4 nieuwe taken per maand in te stellen. Daarboven gebruikt de hulp van Coach je credits. Er is geen gratis proefperiode. Abonnementen en prijzen: kiff.dev/nl/tafs

Voorwaarden van tafs: https://kiff.dev/nl/tafs/terms
Privacy: https://kiff.dev/nl/tafs/privacy
```

## Polish (pl)

### App Store

**Name** (24/30): tafs: agenci AI dla firm

**Subtitle** (22/30): Odzyskaj swoje poranki

**Promotional text** (163/170):

```
Zgłoszenia do supportu, nowe leady, spóźnione paczki: oddaj je tafowi i odzyskaj swoje poranki. Działa w Twoich limitach, a wszystko, co ważne, czeka na Twoje tak.
```

**Keywords** (92/100):

```
automatyzacja,asystent,support,zgłoszenia,leady,paczki,klienci,zatwierdzanie,workflow,rutyna
```

**Description** (3116/4000):

```
They taf. You kiff.
Automatyzuj firmę, nie oddając kontroli.

Każdego dnia piętrzą się te same zadania. Zgłoszenie zostawione na noc zamienia się w zdenerwowanego klienta. Lead, który czeka dzień, kupuje gdzie indziej. Spóźniona paczka, o której nikt nie wspomni, zamienia się w prośbę o zwrot pieniędzy.

Z tafs oddajesz te zadania. Opisz Coachowi zadanie własnymi słowami albo wybierz gotowe. Coach, asystent AI w tafs, łączy Twoje aplikacje i tworzy tafa: agenta AI, czyli współpracownika AI, który codziennie wykonuje to zadanie. Ty poświęcasz czas pracy, którą naprawdę lubisz.

DLACZEGO MOŻESZ MU ZAUFAĆ
Każdy taf działa według Card, którą podpisujesz: co robi sam, o co najpierw pyta Ciebie i czego nigdy nie robi. KIFF sprawdza każdą akcję względem jego Card, poza AI, zanim dotrze ona do Twoich aplikacji. Żaden prompt nie zmienia limitu, nawet podstęp w e-mailu. Wszystko, co ważne, czeka na Twoje tak na telefonie, za pomocą Face ID lub Touch ID. Brak odpowiedzi oznacza nie.

ZADANIA, KTÓRE ODDASZ JUŻ DZIŚ
• Żadne zgłoszenie nie czeka: potwierdza każde zgłoszenie do supportu tego samego dnia, a wszystko, co obiecuje pieniądze, przekazuje Tobie.
• Nie trać leadów przez wolną odpowiedź: z każdego nowego zgłoszenia z formularza tworzy szansę sprzedaży i wysyła pierwszą odpowiedź w ciągu godziny.
• Uprzedź klientów, zanim zapytają: ostrzega ich, gdy paczka się spóźnia. Ponowna wysyłka czeka na Twoje tak.
• Zatrzymaj klientów, którzy rezygnują: proponuje to, na co pozwala Twoja Card, a wszystko więcej czeka na Ciebie.
Kolejne w drodze: odpowiadanie na pytania o zamówienia z Twojego sklepu, nadawanie aplikacji nowym osobom i odbieranie ich odchodzącym, rezerwacje i paragony. Każdy limit zmieniasz sam.

CO WIDZISZ
• Czeka na Ciebie: to, co czeka na Twoje tak.
• Rejestr: wszystko, co zrobiły Twoje tafs, od najnowszych, z potwierdzeniem dla każdej akcji, która przeszła.
• Czat: zapytaj tafa, co zrobił, albo powiedz mu, co ma robić inaczej, i śledź jego pracę na bieżąco.
• To Ty decydujesz, co naprawdę się stało: gdy aplikacja nie może potwierdzić, że akcja przeszła, tafs pyta Cię „Czy to się wydarzyło?”. Nic nie jest uznawane za wykonane na podstawie domysłów.

TWOJE DANE
Taf nigdy nie widzi Twoich haseł ani tokenów. Zatwierdzenia są podpisywane kluczem przechowywanym w bezpiecznym sprzęcie Twojego telefonu. Zablokuj zatrzymuje jednego tafa albo wszystkie jednym dotknięciem. Bez reklam, bez trackerów. Usuń konto w aplikacji, w sekcji Konto, albo zobacz kiff.dev/pl/privacy#delete-account.

PLANY
Solo z 500 kredytami miesięcznie oraz pakiety kredytów, które nigdy nie wygasają, oba kupowane w aplikacji przez App Store. Każde uruchomienie tafa zużywa kredyty za AI, której użyło. Spokojne sprawdzenie, gdy nie ma nic nowego, nic nie kosztuje. Coach jest w cenie: wystarczy, by skonfigurować około 4 nowych zadań miesięcznie. Powyżej tego pomoc Coacha używa Twoich kredytów. Nie ma bezpłatnego okresu próbnego.

Warunki korzystania (EULA): https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
Warunki tafs: https://kiff.dev/pl/terms
Prywatność: https://kiff.dev/pl/privacy
```

### Google Play

**Title** (24/30): tafs: agenci AI dla firm

**Short description** (70/80): Oddaj zwroty, faktury i leady agentom AI. Kontrola zostaje przy Tobie.

**Full description** (3178/4000):

```
They taf. You kiff.
Automatyzuj firmę, nie oddając kontroli.

Codziennie piętrzą się te same zadania. Zwrot, który czeka do jutra, może skończyć się obciążeniem zwrotnym, z opłatą, którą możesz zapłacić nawet po wygranej. Kto płaci z opóźnieniem, dalej płaci z opóźnieniem. Lead, który czeka dzień, kupuje gdzie indziej.

Z tafs oddajesz te zadania. Opisz Coachowi zadanie własnymi słowami albo wybierz gotowe. Coach, asystent AI w tafs, łączy Twoje aplikacje i tworzy tafa: agenta AI, czyli współpracownika AI, który codziennie wykonuje to zadanie. Ty poświęcasz czas pracy, którą naprawdę lubisz.

DLACZEGO MOŻESZ MU ZAUFAĆ
Każdy taf działa według Card, którą podpisujesz: co robi sam, o co najpierw pyta Ciebie i czego nigdy nie robi. KIFF sprawdza każdą akcję względem jego Card, poza AI, zanim dotrze ona do Twoich aplikacji. Żaden prompt nie zmienia limitu, nawet podstęp w e-mailu. Wszystko, co ważne, czeka na Twoje tak na telefonie, odciskiem palca lub twarzą. Brak odpowiedzi oznacza nie.

ZADANIA, KTÓRE ODDASZ JUŻ DZIŚ
• Żaden zwrot nie czeka do jutra: odpowiada na prośby o zwrot z helpdesku i zwraca pieniądze w ramach Card, na przykład do 150 € każdy i 2000 € dziennie.
• Dostawaj pieniądze bez ganiania za nikim: przypomina klientom o zaległych fakturach według harmonogramu i nie przelewa pieniędzy.
• Nie trać leadów przez wolną odpowiedź: z każdego nowego zgłoszenia z formularza tworzy szansę sprzedaży i wysyła pierwszą odpowiedź w ciągu godziny.
• Uprzedź klientów, zanim zapytają: ostrzega ich, gdy paczka się spóźnia. Ponowna wysyłka czeka na Twoje tak.
Kolejne są gotowe: rezerwacje, paragony i zatrzymywanie klientów, którzy rezygnują. Każdy limit możesz zmienić.

CO WIDZISZ
• Czeka na Ciebie: to, co czeka na Twoje tak.
• Rejestr: wszystko, co zrobiły Twoje tafs, od najnowszych, z potwierdzeniem dla każdej akcji, która przeszła.
• Czat: zapytaj tafa, co zrobił, albo powiedz mu, co ma robić inaczej, i śledź jego pracę na bieżąco.
• To Ty decydujesz, co naprawdę się stało: gdy aplikacja nie może potwierdzić, że płatność przeszła, tafs pyta Cię „Czy to się wydarzyło?”. Nic nie jest uznawane za wykonane na podstawie domysłów.
• Na zegarku z Wear OS kafelek tafs pokazuje, ile oczekujących wywołań czeka na Ciebie, gdy zegarek jest odblokowany, i otwiera tafs na zegarku.

TWOJE DANE
Taf nigdy nie widzi Twoich haseł ani tokenów. Zatwierdzenia są podpisywane kluczem przechowywanym w bezpiecznym sprzęcie Twojego telefonu. Zablokuj zatrzymuje jednego tafa albo wszystkie jednym dotknięciem. Bez reklam, bez trackerów. Usuń konto w aplikacji, w sekcji Konto, albo zobacz kiff.dev/pl/tafs/privacy#rights.

PLANY
Solo z 500 kredytami miesięcznie oraz pakiety kredytów, które nigdy nie wygasają, oba kupowane w aplikacji przez Google Play. Każde uruchomienie tafa zużywa kredyty za AI, której użyło. Spokojne sprawdzenie, gdy nie ma nic nowego, nic nie kosztuje. Coach jest w cenie: wystarczy, by skonfigurować około 4 nowych zadań miesięcznie. Powyżej tego pomoc Coacha używa Twoich kredytów. Nie ma bezpłatnego okresu próbnego. Plany i ceny: kiff.dev/pl/tafs

Warunki tafs: https://kiff.dev/pl/tafs/terms
Prywatność: https://kiff.dev/pl/tafs/privacy
```

## Korean (ko)

**App Store (new):** a new localization, Korean, for Korea's store-ready launch. Its legal lines link
kiff.dev's Korean pages, so it's pasted only once those pages are served (the ko/ja legal pages PR in kiff/cloud).
Availability in South Korea stays the owner's call. **Google Play:** for Korean testers; its legal lines stay marked
as in English until the Korean pages are served, then move to `kiff.dev/ko/tafs/terms` and `kiff.dev/ko/tafs/privacy`.

### App Store

**Name** (22/30): tafs: 비즈니스를 위한 AI 에이전트

**Subtitle** (14/30): 내 아침 시간을 되찾으세요

**Promotional text** (85/170):

```
고객 문의, 새 잠재 고객, 늦어진 택배: taf에게 맡기고 아침 시간을 되찾으세요. 내가 정한 한도 안에서 일하고, 중요한 일은 내 승인을 기다립니다.
```

**Keywords** (97/100 bytes):

```
자동화,고객지원,문의,잠재고객,택배,고객,승인,워크플로,업무,비서,팀원
```

**Description** (1682/4000):

```
They taf. You kiff.
통제권을 내려놓지 않고 비즈니스를 자동화하세요.

매일 같은 업무가 쌓입니다. 하룻밤 방치된 문의는 화난 고객이 됩니다. 하루를 기다린 잠재 고객은 다른 곳에서 구매합니다. 아무도 알리지 않은 배송 지연은 환불 요청으로 이어집니다.

tafs로 이런 업무를 맡기세요. Coach에게 업무를 내 말로 설명하거나, 준비된 업무를 고르세요. tafs의 AI 어시스턴트인 Coach가 내 앱을 연결하고 taf를 만듭니다. taf는 그 업무를 매일 처리하는 AI 에이전트, 곧 AI 팀원입니다. 덕분에 나는 정말 좋아하는 일에 시간을 쓸 수 있습니다.

믿고 맡길 수 있는 이유
모든 taf는 내가 서명한 Card 안에서 일합니다. Card에는 스스로 하는 일, 먼저 나에게 묻는 일, 절대 하지 않는 일이 적혀 있습니다. 모든 작업은 내 앱에 닿기 전에 AI 밖에서 KIFF가 Card와 대조해 확인합니다. 이메일 속 속임수나 교묘한 프롬프트로도 내가 정한 한도를 넘길 수 없습니다. 중요한 일은 휴대폰에서 Face ID 또는 Touch ID로 내가 승인할 때까지 기다립니다. 답이 없으면 거절입니다.

지금 맡길 수 있는 업무
• 기다리는 문의 없이: 모든 고객 지원 문의에 당일 응답하고, 돈이 걸린 약속은 나에게 넘깁니다.
• 느린 답장으로 잠재 고객을 놓치지 않기: 새 양식 제출을 거래로 등록하고 한 시간 안에 첫 답장을 보냅니다.
• 고객이 묻기 전에 알리기: 택배가 늦어지면 고객에게 알립니다. 재발송은 내 승인을 기다립니다.
• 해지하려는 고객 붙잡기: Card가 허용하는 혜택을 제안하고, 그 이상은 나를 기다립니다.
쇼핑몰 주문 문의 응답, 새 입사자에게 앱 제공 및 퇴사자 정리, 예약과 영수증 등 더 많은 업무가 곧 추가됩니다. 모든 한도는 내가 바꿀 수 있습니다.

내가 보는 것
• 확인 필요: 내 승인을 기다리는 일.
• 기록: 내 taf가 한 모든 일을 최신순으로, 처리된 작업마다 영수증과 함께.
• 채팅: taf에게 무엇을 했는지 묻거나 다르게 할 일을 알려 주고, 일하는 과정을 지켜보세요.
• 실제로 일어난 일은 내가 정합니다: 앱이 작업 완료를 확인하지 못하면 tafs가 "이 일이 일어났나요?"라고 묻습니다. 추측으로 완료 처리되는 일은 없습니다.

내 데이터
taf는 내 비밀번호나 토큰을 절대 보지 않습니다. 승인은 휴대폰의 보안 하드웨어에 보관된 키로 서명됩니다. 차단을 한 번 탭하면 taf 하나 또는 전체가 멈춥니다. 광고도 추적기도 없습니다. 계정은 앱의 계정 화면에서 삭제하거나 kiff.dev/ko/privacy#delete-account를 참고하세요.

요금제
매월 500 크레딧이 포함된 Solo와, 만료되지 않는 크레딧 팩이 있으며, 둘 다 앱에서 App Store로 구매합니다. taf는 실행할 때마다 사용한 AI만큼 크레딧을 씁니다. 새로운 것이 없는 조용한 확인은 무료입니다. Coach가 포함되어 있어 한 달에 새 업무를 약 4개 설정할 수 있습니다. 그 이상은 Coach의 도움에 내 크레딧이 사용됩니다. 무료 체험은 없습니다.

이용 약관(EULA): https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
tafs 서비스 약관: https://kiff.dev/ko/terms
개인정보처리방침: https://kiff.dev/ko/privacy
```

### Google Play

**Title** (22/30): tafs: 비즈니스를 위한 AI 에이전트

**Short description** (49/80): 환불, 청구서, 잠재 고객 업무를 AI 에이전트에게 맡기세요. 통제는 계속 내가 합니다.

**Full description** (1743/4000):

```
They taf. You kiff.
통제권을 내려놓지 않고 비즈니스를 자동화하세요.

매일 같은 업무가 쌓입니다. 하룻밤 방치된 환불 요청은 지불 거절(차지백)로 이어질 수 있고, 이기더라도 수수료를 내야 할 수 있습니다. 늦게 내는 고객은 계속 늦게 냅니다. 하루를 기다린 잠재 고객은 다른 곳에서 구매합니다.

tafs로 이런 업무를 맡기세요. Coach에게 업무를 내 말로 설명하거나, 준비된 업무를 고르세요. tafs의 AI 어시스턴트인 Coach가 내 앱을 연결하고 taf를 만듭니다. taf는 그 업무를 매일 처리하는 AI 에이전트, 곧 AI 팀원입니다. 덕분에 나는 정말 좋아하는 일에 시간을 쓸 수 있습니다.

믿고 맡길 수 있는 이유
모든 taf는 내가 서명한 Card 안에서 일합니다. Card에는 스스로 하는 일, 먼저 나에게 묻는 일, 절대 하지 않는 일이 적혀 있습니다. 모든 작업은 내 앱에 닿기 전에 AI 밖에서 KIFF가 Card와 대조해 확인합니다. 이메일 속 속임수나 교묘한 프롬프트로도 내가 정한 한도를 넘길 수 없습니다. 중요한 일은 휴대폰에서 지문이나 얼굴로 내가 승인할 때까지 기다립니다. 답이 없으면 거절입니다.

지금 맡길 수 있는 업무
• 환불을 하룻밤 묵히지 않기: 고객 지원 대기열의 환불 요청에 답하고 Card 범위 안에서 환불합니다(예: 건당 최대 150유로, 하루 최대 2,000유로).
• 독촉 없이 대금 받기: 연체된 청구서를 일정에 따라 고객에게 알리며, 돈은 옮기지 않습니다.
• 느린 답장으로 잠재 고객을 놓치지 않기: 새 양식 제출을 거래로 등록하고 한 시간 안에 첫 답장을 보냅니다.
• 고객이 묻기 전에 알리기: 택배가 늦어지면 고객에게 알립니다. 재발송은 내 승인을 기다립니다.
예약, 영수증, 해지하려는 고객 붙잡기 등 더 많은 업무가 준비되어 있습니다. 모든 한도는 내가 바꿀 수 있습니다.

내가 보는 것
• 확인 필요: 내 승인을 기다리는 일.
• 기록: 내 taf가 한 모든 일을 최신순으로, 처리된 작업마다 영수증과 함께.
• 채팅: taf에게 무엇을 했는지 묻거나 다르게 할 일을 알려 주고, 일하는 과정을 지켜보세요.
• 실제로 일어난 일은 내가 정합니다: 앱이 결제 완료를 확인하지 못하면 tafs가 "이 일이 일어났나요?"라고 묻습니다. 추측으로 완료 처리되는 일은 없습니다.
• Wear OS 워치에서는 워치 잠금이 해제된 동안 tafs 타일이 확인을 기다리는 보류된 호출 수를 보여 주고, 워치에서 tafs를 엽니다.

내 데이터
taf는 내 비밀번호나 토큰을 절대 보지 않습니다. 승인은 휴대폰의 보안 하드웨어에 보관된 키로 서명됩니다. 차단을 한 번 탭하면 taf 하나 또는 전체가 멈춥니다. 광고도 추적기도 없습니다. 계정은 앱의 계정 화면에서 삭제하거나 kiff.dev/tafs/privacy#rights를 참고하세요.

요금제
매월 500 크레딧이 포함된 Solo와, 만료되지 않는 크레딧 팩이 있으며, 둘 다 앱에서 Google Play로 구매합니다. taf는 실행할 때마다 사용한 AI만큼 크레딧을 씁니다. 새로운 것이 없는 조용한 확인은 무료입니다. Coach가 포함되어 있어 한 달에 새 업무를 약 4개 설정할 수 있습니다. 그 이상은 Coach의 도움에 내 크레딧이 사용됩니다. 무료 체험은 없습니다. 요금제 및 가격: kiff.dev/tafs

tafs 서비스 약관(영어): https://kiff.dev/tafs/terms
개인정보처리방침(영어): https://kiff.dev/tafs/privacy
```

## Japanese (ja)

**New,** for Japan's store-ready launch: the App Store and Google Play. The app ships Japanese with
tafs#1668. The legal lines link kiff.dev's Japanese pages, so each listing is pasted only once those pages are served
(the ko/ja legal pages PR in kiff/cloud). Availability in Japan stays the owner's call. The glossary's Japanese terms
(docs/languages.md) are used throughout: 要確認, 記録, 遮断, クレジット, the screen アカウント.

### App Store

**Name** (20/30): tafs: ビジネス向けAIエージェント

**Subtitle** (10/30): 朝の時間を取り戻そう

**Promotional text** (75/170):

```
サポートの問い合わせ、新しい見込み客、遅れている荷物。tafにまかせて、朝の時間を取り戻しましょう。決めた範囲の中で動き、大事なことは承認を待ちます。
```

**Keywords** (99/100 bytes):

```
自動化,サポート,問い合わせ,見込み客,荷物,顧客,承認,業務,効率化,チーム
```

**Description** (1582/4000):

```
They taf. You kiff.
コントロールを手放さずに、ビジネスを自動化。

毎日、同じ仕事がたまっていきます。一晩放置した問い合わせは、怒ったお客様に変わります。1日待たされた見込み客は、ほかで購入します。誰も伝えなかった荷物の遅れは、返金の依頼になります。

tafsなら、こうした仕事をまかせられます。Coachに仕事を自分の言葉で伝えるか、用意された仕事を選ぶだけ。tafsのAIアシスタントであるCoachがアプリを接続し、tafを作ります。tafはその仕事を毎日こなすAIエージェント、つまりAIのチームメイトです。本当に好きな仕事に時間を使えるようになります。

安心してまかせられる理由
どのtafも、自分で署名したCardの範囲で動きます。Cardには、tafが自分でやること、先に確認すること、決してしないことが書かれています。すべての操作は、アプリに届く前に、AIの外でKIFFがCardと照らし合わせて確認します。メールに仕込まれたトリックや巧妙なプロンプトでも、決めた上限を超えさせることはできません。大事なことは、スマートフォンでFace IDまたはTouch IDで承認するまで待ちます。返事がなければ、答えはノーです。

今日からまかせられる仕事
• 問い合わせを待たせない：サポートの問い合わせすべてにその日のうちに返信し、お金の約束が絡むものは回してくれます。
• 返信の遅れで見込み客を逃さない：新しいフォーム送信を商談として登録し、1時間以内に最初の返信を送ります。
• 聞かれる前にお客様へ伝える：荷物が遅れているとき、お客様に知らせます。再発送は承認を待ちます。
• 解約しようとするお客様を引き留める：Cardが認める範囲で提案し、それ以上は判断を待ちます。
ショップの注文に関する質問への回答、新しいメンバーへのアプリの用意と退職者の削除、予約や領収書など、さらに増えていきます。上限はすべて自分で変えられます。

見られること
• 要確認：承認を待っているもの。
• 記録：tafがしたことすべてを新しい順に。実行された操作にはそれぞれレシートが付きます。
• チャット：tafに何をしたかを聞いたり、やり方を変えるよう伝えたりして、作業の様子を見守れます。
• 実際に起きたことは自分で決めます：アプリが操作の完了を確認できないとき、tafsは「これは実行されましたか？」と尋ねます。推測で完了扱いにすることはありません。

データについて
tafがパスワードやトークンを見ることはありません。承認は、スマートフォンのセキュアなハードウェアに保管された鍵で署名されます。遮断をワンタップすれば、tafを1つ、またはすべて止められます。広告もトラッカーもありません。アカウントはアプリの「アカウント」で削除できます。kiff.dev/ja/privacy#delete-account もご覧ください。

プラン
毎月500クレジット付きのSoloと、期限のないクレジットパックがあり、どちらもアプリ内でApp Storeから購入します。tafは実行するたびに、使ったAIの分だけクレジットを使います。新しいことがない静かなチェックは無料です。Coachは含まれていて、月に約4件の新しい仕事を設定できます。それを超えると、Coachの手助けにクレジットを使います。無料トライアルはありません。

利用規約（EULA）: https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
tafs利用規約: https://kiff.dev/ja/terms
プライバシーポリシー: https://kiff.dev/ja/privacy
```

### Google Play

**Title** (20/30): tafs: ビジネス向けAIエージェント

**Short description** (37/80): 返金、請求書、見込み客の仕事をAIエージェントにまかせて、主導権は自分に。

**Full description** (1617/4000):

```
They taf. You kiff.
コントロールを手放さずに、ビジネスを自動化。

毎日、同じ仕事がたまっていきます。一晩放置した返金依頼はチャージバックにつながることがあり、勝っても手数料を払うことになるかもしれません。支払いの遅いお客様は遅いままです。1日待たされた見込み客は、ほかで購入します。

tafsなら、こうした仕事をまかせられます。Coachに仕事を自分の言葉で伝えるか、用意された仕事を選ぶだけ。tafsのAIアシスタントであるCoachがアプリを接続し、tafを作ります。tafはその仕事を毎日こなすAIエージェント、つまりAIのチームメイトです。本当に好きな仕事に時間を使えるようになります。

安心してまかせられる理由
どのtafも、自分で署名したCardの範囲で動きます。Cardには、tafが自分でやること、先に確認すること、決してしないことが書かれています。すべての操作は、アプリに届く前に、AIの外でKIFFがCardと照らし合わせて確認します。メールに仕込まれたトリックや巧妙なプロンプトでも、決めた上限を超えさせることはできません。大事なことは、スマートフォンで指紋または顔で承認するまで待ちます。返事がなければ、答えはノーです。

今日からまかせられる仕事
• 返金を一晩待たせない：サポートの受付から返金依頼に答え、Cardの範囲内で返金します（例：1件あたり最大150ユーロ、1日最大2,000ユーロ）。
• 催促せずに支払いを受ける：期限を過ぎた請求書を予定に沿ってお客様に知らせます。お金は動かしません。
• 返信の遅れで見込み客を逃さない：新しいフォーム送信を商談として登録し、1時間以内に最初の返信を送ります。
• 聞かれる前にお客様へ伝える：荷物が遅れているとき、お客様に知らせます。再発送は承認を待ちます。
予約、領収書、解約しようとするお客様の引き留めなども用意されています。上限はすべて自分で変えられます。

見られること
• 要確認：承認を待っているもの。
• 記録：tafがしたことすべてを新しい順に。実行された操作にはそれぞれレシートが付きます。
• チャット：tafに何をしたかを聞いたり、やり方を変えるよう伝えたりして、作業の様子を見守れます。
• 実際に起きたことは自分で決めます：アプリが支払いの完了を確認できないとき、tafsは「これは実行されましたか？」と尋ねます。推測で完了扱いにすることはありません。
• Wear OS のウォッチでは、ロックが解除されている間、tafs のタイルが確認を待っている保留中の呼び出しの件数を表示し、ウォッチで tafs を開きます。

データについて
tafがパスワードやトークンを見ることはありません。承認は、スマートフォンのセキュアなハードウェアに保管された鍵で署名されます。遮断をワンタップすれば、tafを1つ、またはすべて止められます。広告もトラッカーもありません。アカウントはアプリの「アカウント」で削除できます。kiff.dev/ja/tafs/privacy#rights もご覧ください。

プラン
毎月500クレジット付きのSoloと、期限のないクレジットパックがあり、どちらもアプリ内でGoogle Playから購入します。tafは実行するたびに、使ったAIの分だけクレジットを使います。新しいことがない静かなチェックは無料です。Coachは含まれていて、月に約4件の新しい仕事を設定できます。それを超えると、Coachの手助けにクレジットを使います。無料トライアルはありません。プランと料金: kiff.dev/tafs

tafs利用規約: https://kiff.dev/ja/tafs/terms
プライバシーポリシー: https://kiff.dev/ja/tafs/privacy
```

## Spanish, Latin America (es-419)

**Draft, Google Play only, not yet in Play Console.** Adapted from es (es-ES)'s Play fields, above, to Latin
American Spanish: the same claims and limits, with the region's everyday words (for example *huella digital*,
*rostro*, *vencen*). Screen names stay the app's own (*Te necesita*, *Registro*, *Cuenta*, *Bloquear*, "¿Ocurrió esto?"): the app
has no es-419 strings, so Android shows it in es. Amounts stay in euros, written out with no thousands separator,
since the region writes them both ways. The Plans link opens kiff.dev's euro prices; in the app, Google Play charges the
local price. It goes into Play Console when this market opens. The App Store's es-MX is drafted separately.

### Google Play

**Title** (30/30): tafs: agentes IA para empresas

**Short description** (79/80): Delega reembolsos, facturas y contactos en agentes de IA. Tú tienes el control.

**Full description** (3173/4000):

```
They taf. You kiff.
Automatiza tu negocio sin perder el control.

Cada día se acumulan las mismas tareas. Un reembolso que espera hasta mañana puede terminar en un contracargo, con una comisión que quizá pagues aunque ganes. Quien paga tarde sigue pagando tarde. Un lead que espera un día compra en otro lado.

Con tafs, delegas esas tareas. Cuéntale a Coach la tarea con tus palabras o elige una ya lista. Coach, el asistente de IA de tafs, conecta tus apps y crea un taf: un agente de IA, o compañero de IA, que hace esa tarea todos los días. Así dedicas tu tiempo al trabajo que de verdad te gusta.

POR QUÉ PUEDES DEJARLO TRABAJAR
Cada taf trabaja con una Card que tú firmas: lo que hace por su cuenta, lo que te pregunta primero y lo que nunca hace. KIFF verifica cada acción contra su Card, fuera de la IA, antes de que llegue a tus apps. Ningún prompt cambia un límite, ni siquiera un truco en un correo. Todo lo importante espera tu sí en tu teléfono, con tu huella digital o tu rostro. Sin respuesta, es un no.

TAREAS QUE PUEDES DELEGAR HOY
• Ningún reembolso espera hasta mañana: responde las solicitudes de reembolso de atención al cliente y reembolsa dentro de la Card, por ejemplo hasta 150 euros cada uno y 2000 euros al día.
• Cobra sin perseguir a nadie: recuerda a los clientes sus facturas vencidas según un calendario y no mueve dinero.
• No pierdas ni un contacto por responder tarde: convierte cada nuevo envío del formulario en una oportunidad y manda una primera respuesta en menos de una hora.
• Avisa a los clientes antes de que pregunten: les avisa cuando un envío se retrasa. Un reenvío espera tu sí.
Vienen más ya listas: reservas, recibos y retener a clientes que cancelan. Cada límite lo puedes cambiar tú.

LO QUE VES
• Te necesita: lo que espera tu sí.
• Registro: todo lo que hicieron tus tafs, lo más reciente primero, con un recibo por cada acción que salió adelante.
• Chat: pregúntale a un taf qué hizo, o dile qué hacer de otra forma, y sigue su trabajo mientras avanza.
• Tú decides qué pasó de verdad: cuando una app no puede confirmar que un pago se hizo, tafs te pregunta “¿Ocurrió esto?”. Nada se da por hecho a ciegas.
• En un reloj Wear OS, la tarjeta de tafs muestra cuántas llamadas retenidas te necesitan mientras el reloj está desbloqueado y abre tafs en el reloj.

TUS DATOS
El taf nunca ve tus contraseñas ni tus tokens. Las aprobaciones se firman con una clave guardada en el hardware seguro de tu teléfono. Bloquear detiene un taf, o todos, con un toque. Sin anuncios, sin rastreadores. Elimina tu cuenta en la app, en Cuenta, o consulta kiff.dev/es/tafs/privacy#rights.

PLANES
Solo, con 500 créditos al mes, y paquetes de créditos que nunca vencen, ambos comprados en la app a través de Google Play. Cada ejecución de un taf usa créditos por la IA que utilizó. Una revisión tranquila, cuando no hay nada nuevo, no cuesta nada. Coach está incluido: lo suficiente para configurar unos 4 trabajos nuevos al mes. Después de eso, la ayuda de Coach usa tus créditos. No hay prueba gratuita. Planes y precios: kiff.dev/es/tafs

Condiciones de tafs: https://kiff.dev/es/tafs/terms
Privacidad: https://kiff.dev/es/tafs/privacy
```

## Portuguese, Brazil (pt-BR)

**Draft, Google Play only, not yet in Play Console.** Adapted from pt (pt-PT)'s Play fields, above, to Brazilian
Portuguese: the same claims and limits, with *você*, *celular*, *apps* and Brazil's everyday words (for example
*contato*, *controle*, *exclua*). Screen names stay the app's own, in its Brazilian Portuguese (*Precisa de você*, *Registro*, *Conta*, *Bloquear*, "Isto
aconteceu?"; tafs#1629).
Amounts stay in euros, written the Brazilian way. The Plans link opens kiff.dev's euro prices; in the app, Google Play
charges the local price. It goes into Play Console when this market opens. The App Store's pt-BR is drafted separately.

### Google Play

**Title** (30/30): tafs: agentes IA para empresas

**Short description** (73/80): Delegue reembolsos, faturas e contatos a agentes de IA. O controle é seu.

**Full description** (3242/4000):

```
They taf. You kiff.
Automatize seu negócio sem perder o controle.

Todo dia as mesmas tarefas se acumulam. Um reembolso que fica para o dia seguinte pode virar um chargeback, com uma taxa que você talvez pague mesmo ganhando. Quem paga atrasado continua pagando atrasado. Um contato que espera um dia compra em outro lugar.

Com o tafs, você delega essas tarefas. Conte ao Coach a tarefa com suas palavras ou escolha uma já pronta. O Coach, o assistente de IA do tafs, conecta seus apps e cria um taf: um agente de IA, ou colega de IA, que faz essa tarefa todos os dias. Assim você dedica seu tempo ao trabalho de que realmente gosta.

POR QUE VOCÊ PODE DEIXÁ-LO TRABALHAR
Cada taf trabalha com um Card que você assina: o que ele faz sozinho, o que pergunta antes e o que nunca faz. O KIFF verifica cada ação em relação ao Card, fora da IA, antes que ela chegue aos seus apps. Nenhum prompt muda um limite, nem mesmo um truque em um e-mail. Tudo o que é importante espera o seu sim no seu celular, com sua impressão digital ou seu rosto. Sem resposta, é não.

TAREFAS QUE VOCÊ PODE DELEGAR HOJE
• Nenhum reembolso fica para amanhã: responde aos pedidos de reembolso do atendimento ao cliente e reembolsa dentro do Card, por exemplo até 150 euros cada e 2.000 euros por dia.
• Receba sem correr atrás de ninguém: lembra os clientes das faturas em atraso seguindo um cronograma e não movimenta dinheiro.
• Nunca perca um contato por responder tarde: transforma cada novo envio do formulário em uma oportunidade e manda uma primeira resposta em menos de uma hora.
• Avise os clientes antes que perguntem: avisa quando uma entrega atrasa. Um reenvio espera seu sim.
Há mais prontas: agendamentos, recibos e reter clientes que cancelam. Você pode alterar cada limite.

O QUE VOCÊ VÊ
• Precisa de você: o que espera o seu sim.
• Registro: tudo o que seus tafs fizeram, do mais recente para o mais antigo, com um recibo para cada ação que foi adiante.
• Chat: pergunte a um taf o que ele fez, ou diga como fazer de outro jeito, e acompanhe o trabalho enquanto ele acontece.
• Você decide o que aconteceu de verdade: quando um app não consegue confirmar que um pagamento foi feito, o tafs pergunta “Isto aconteceu?”. Nada é dado como feito às cegas.
• Em um relógio Wear OS, o bloco do tafs mostra quantas chamadas retidas precisam de você enquanto o relógio está desbloqueado e abre o tafs no relógio.

SEUS DADOS
O taf nunca vê suas senhas nem seus tokens. As aprovações são assinadas com uma chave guardada no hardware seguro do seu celular. Bloquear interrompe um taf, ou todos, com um toque. Sem anúncios, sem rastreadores. Exclua sua conta no app, em Conta, ou veja kiff.dev/pt/tafs/privacy#rights.

PLANOS
Solo, com 500 créditos por mês, e pacotes de créditos que nunca expiram, ambos comprados no app pelo Google Play. Cada execução de um taf usa créditos pela IA que usou. Uma verificação tranquila, quando não há nada de novo, não custa nada. O Coach está incluído: o suficiente para configurar cerca de 4 novas tarefas por mês. Depois disso, a ajuda do Coach usa seus créditos. Não há período de teste gratuito. Planos e preços: kiff.dev/pt/tafs

Termos do tafs: https://kiff.dev/pt/tafs/terms
Privacidade: https://kiff.dev/pt/tafs/privacy
```

## The app's other languages, on Google Play only

The Android app ships 43 languages; the 12 above have both stores' listings. These 32 have the Google Play listing only, written from the English Play section with each language's own words from the app (`values-*`) and [languages.md](languages.md). Same rules as above: the same claims, ≤ 30 / 80 / 4,000, figures and euro amounts the language's way, and each language's own kiff.dev pages for the terms and privacy (`kiff.dev/<lang>/tafs/…`, Serbian `sr`, Traditional Chinese `zh`). The plans link stays `kiff.dev/tafs`, which isn't translated into these languages yet.

Each heading's code is Play's own for that listing language (Play Console, Store presence, "Manage translations"), so a paste by the language's name in Console and a write by code through the Play API land in the same place. Play has no Turkmen listing, so on Play the 32 are 31: a phone in Turkmen sees the English listing. Its section is kept for the day Play adds the language.

### Arabic (ar) · Google Play `ar`

**Title** (30/30): tafs: وكلاء ذكاء اصطناعي لعملك

**Short description** (80/80): سلم الاستردادات والفواتير والعملاء المحتملين لوكلاء الذكاء الاصطناعي. التحكم لك.

**Full description** (2632/4000):

```
الـ tafs تعمل، وأنت تستمتع.
أتمت أعمالك دون أن تتخلى عن التحكم.

كل يوم تتراكم المهام نفسها. طلب استرداد يُترك حتى الصباح قد يتحول إلى اعتراض على الدفع، مع رسوم قد تدفعها حتى لو ربحت. المتأخرون في الدفع يظلون متأخرين. والعميل المحتمل الذي ينتظر يومًا يشتري من مكان آخر.

مع tafs، تُسلّم هذه المهام. أخبر Coach بالمهمة بكلماتك، أو اختر مهمة جاهزة. يربط Coach، مساعد الذكاء الاصطناعي في tafs، تطبيقاتك ويبني taf: وكيل ذكاء اصطناعي، أو زميل عمل بالذكاء الاصطناعي، يؤدي تلك المهمة كل يوم، لتقضي وقتك في العمل الذي تستمتع به فعلًا.

لماذا يمكنك أن تترك له المهمة
يعمل كل taf ضمن Card توقّعها: ما يفعله بنفسه، وما يسألك عنه أولًا، وما لا يفعله أبدًا. يتحقق KIFF من كل إجراء مقابل الـ Card الخاصة به، خارج الذكاء الاصطناعي، قبل أن يصل إلى تطبيقاتك. لا يمكن لأي حيلة في بريد إلكتروني أو أي أمر ذكي أن يدفعه إلى تجاوز حدودك. أي أمر كبير ينتظر موافقتك على هاتفك، ببصمة إصبعك أو وجهك. لا رد يعني لا.

مهام يمكنك تسليمها اليوم
• لا طلب استرداد ينتظر حتى الصباح: يرد على طلبات الاسترداد من قائمة انتظار الدعم ويُجري الاسترداد ضمن الـ Card، على سبيل المثال حتى 150 € لكل طلب و2,000 € في اليوم.
• احصل على أموالك دون ملاحقة: يذكّر العملاء بالفواتير المتأخرة وفق جدول زمني ولا يحرّك أي أموال.
• لا تخسر عميلًا محتملًا بسبب رد بطيء: يحوّل كل إدخال جديد في نموذج إلى صفقة ويرسل أول رد خلال ساعة.
• أخبر العملاء قبل أن يسألوا: ينبّههم عندما يتأخر طرد. إعادة الشحن تنتظر موافقتك.
مهام أخرى جاهزة: الحجوزات، والإيصالات، والاحتفاظ بالعملاء الذين يلغون. كل حد يمكنك تغييره.

ما تراه
• بانتظارك: ما ينتظر موافقتك.
• السجل: كل ما فعلته الـ tafs، الأحدث أولًا، مع إيصال لكل إجراء تم تنفيذه.
• المحادثة: اسأل الـ taf عمّا فعله، أو أخبره بما يفعله بشكل مختلف، وتابع عمله أثناء تنفيذه.
• أنت تقرر ما حدث فعلًا: عندما لا يستطيع تطبيق تأكيد إتمام دفعة، يسألك tafs «هل حدث هذا؟» لا شيء يُحتسب منجزًا بالتخمين.
• على ساعة Wear OS، يعرض مربّع tafs عدد الاستدعاءات المعلّقة التي تحتاجك ما دامت الساعة غير مقفلة، ويفتح tafs على الساعة.

بياناتك
لا يرى الـ taf كلمات مرورك أو رموزك المميزة أبدًا. تُوقَّع الموافقات بمفتاح محفوظ في العتاد الآمن لهاتفك. يوقف «تجميد» taf واحدًا، أو جميعها، بلمسة واحدة. لا إعلانات، ولا أدوات تتبّع. احذف حسابك في التطبيق، ضمن الحساب، أو راجع kiff.dev/ar/tafs/privacy#rights.

الخطط
Solo، مع 500 رصيد شهريًا، وحزم أرصدة لا تنتهي صلاحيتها أبدًا، وكلاهما يُشترى داخل التطبيق عبر Google Play. كل تشغيل لـ taf يستهلك أرصدة مقابل الذكاء الاصطناعي الذي استخدمه. الفحص الهادئ، حين لا يوجد جديد، لا يكلّف شيئًا. Coach مشمول: بما يكفي لإعداد نحو 4 مهام جديدة شهريًا. بعد ذلك، تستهلك مساعدة Coach أرصدتك. لا توجد فترة تجريبية مجانية. الخطط والأسعار: kiff.dev/tafs

شروط tafs: https://kiff.dev/ar/tafs/terms
الخصوصية: https://kiff.dev/ar/tafs/privacy
```

### Azerbaijani (az) · Google Play `az-AZ`

**Title** (30/30): tafs: Biznes üçün Sİ agentləri

**Short description** (79/80): Geri ödəniş, faktura və müraciətləri Sİ agentlərinə verin. Nəzarət sizdə qalır.

**Full description** (3235/4000):

```
Onlar taf edir. Siz kiff edirsiniz.
Biznesinizi nəzarəti əldən vermədən avtomatlaşdırın.

Hər gün eyni işlər yığılır. Gecəyə qalan geri ödəniş, qalib gəlsəniz belə ödəyə biləcəyiniz komissiya ilə ödəniş mübahisəsinə çevrilə bilər. Gecikən ödəyicilər gecikməyə davam edir. Bir gün gözləyən potensial müştəri başqa yerdən alır.

tafs ilə bu işləri təhvil verirsiniz. İşi Coach-a öz sözlərinizlə deyin və ya hazır birini seçin. tafs-dakı Sİ köməkçisi Coach tətbiqlərinizi qoşur və taf qurur: həmin işi hər gün görən Sİ agenti və ya Sİ komanda yoldaşı. Beləliklə, vaxtınızı həqiqətən zövq aldığınız işə sərf edirsiniz.

NİYƏ ONA İCAZƏ VERƏ BİLƏRSİNİZ
Hər taf imzaladığınız Card daxilində işləyir: öz başına nə edir, əvvəlcə sizdən nə soruşur və heç vaxt nə etmir. Hər əməliyyat tətbiqlərinizə çatmazdan əvvəl, Sİ-dən kənarda, KIFF tərəfindən öz Card-ı ilə yoxlanılır. Heç bir e-poçt hiyləsi və ya ağıllı prompt onu limitlərinizdən kənara itələyə bilməz. Böyük hər şey telefonunuzda barmaq iziniz və ya üzünüzlə verəcəyiniz “bəli”ni gözləyir. Cavab yoxdursa, deməli, yox.

BU GÜN TƏHVİL VERƏ BİLƏCƏYİNİZ İŞLƏR
• Heç bir geri ödəniş gecəni gözləmir: dəstək növbəsindəki geri ödəniş sorğularını cavablandırır və Card daxilində geri ödəyir, məsələn, hər biri ən çox 150 € və gündə ən çox 2.000 €.
• Arxasınca qaçmadan ödəniş alın: müştərilərə gecikmiş fakturaları cədvəl üzrə xatırladır və pul hərəkət etdirmir.
• Yavaş cavab üzündən potensial müştərini itirməyin: hər yeni forma girişini sövdələşməyə çevirir və bir saat ərzində ilk cavabı göndərir.
• Müştərilərə onlar soruşmamış xəbər verin: bağlama gecikəndə onları xəbərdar edir. Yenidən göndərmələr “bəli”nizi gözləyir.
Daha çoxu hazır gəlir: rezervasiyalar, qəbzlər və abunəni ləğv edən müştəriləri saxlamaq. Hər limiti siz dəyişə bilərsiniz.

NƏ GÖRÜRSÜNÜZ
• Sizi gözləyir: “bəli”nizi gözləyənlər.
• Qeydlər: taf-larınızın etdiyi hər şey, ən yenisi əvvəldə, keçən hər əməliyyat üçün qəbzlə.
• Söhbət: taf-dan nə etdiyini soruşun və ya nəyi fərqli etməli olduğunu deyin və işini gedişatda izləyin.
• Əslində nə baş verdiyinə siz qərar verirsiniz: tətbiq ödənişin keçdiyini təsdiqləyə bilmədikdə tafs sizdən “Bu baş verdi?” deyə soruşur. Heç nə təxmin əsasında edilmiş sayılmır.
• Wear OS saatında tafs plitəsi saatın kilidi açıq olarkən neçə saxlanılan çağırışın sizi gözlədiyini göstərir və tafs-ı saatda açır.

MƏLUMATLARINIZ
taf heç vaxt parollarınızı və ya tokenlərinizi görmür. Təsdiqlər telefonunuzun təhlükəsiz aparat hissəsində saxlanılan açarla imzalanır. “Dondurun” bir toxunuşla bir taf-ı və ya hamısını dayandırır. Reklam yoxdur, izləyici yoxdur. Hesabınızı tətbiqdə Hesab bölməsində silin və ya kiff.dev/az/tafs/privacy#rights səhifəsinə baxın.

PLANLAR
Ayda 500 kreditlə Solo və müddəti heç vaxt bitməyən kredit paketləri; hər ikisi tətbiqdə Google Play vasitəsilə alınır. taf-ın hər işə salınması istifadə etdiyi Sİ üçün kredit sərf edir. Yeni heç nə olmayanda sakit yoxlama heç nəyə başa gəlmir. Coach daxildir: ayda təxminən 4 yeni iş qurmağa kifayətdir. Ondan sonra Coach-un köməyi kreditlərinizdən istifadə edir. Pulsuz sınaq müddəti yoxdur. Planlar və qiymətlər: kiff.dev/tafs

tafs şərtləri: https://kiff.dev/az/tafs/terms
Məxfilik: https://kiff.dev/az/tafs/privacy
```

### Bulgarian (bg) · Google Play `bg`

**Title** (26/30): tafs: AI агенти за бизнеса

**Short description** (80/80): Поверете връщанията, фактурите и лийдовете на AI агенти. Контролът остава у вас.

**Full description** (3284/4000):

```
tafs работят. Вие се наслаждавате.
Автоматизирайте бизнеса си, без да се отказвате от контрола.

Всеки ден се трупат едни и същи задачи. Връщане на пари, оставено за през нощта, може да се превърне в оспорено плащане (chargeback), с такса, която може да платите дори ако спечелите. Който плаща късно, продължава да плаща късно. Потенциален клиент, който чака ден, купува другаде.

С tafs предавате тези задачи. Опишете задачата със свои думи в Coach или изберете готова. Coach, AI асистентът в tafs, свързва приложенията ви и изгражда taf: AI агент, или AI съотборник, който върши тази работа всеки ден, така че да отделяте времето си за работата, която наистина ви харесва.

ЗАЩО МОЖЕТЕ ДА МУ СЕ ДОВЕРИТЕ
Всеки taf работи в рамките на Card, която подписвате: какво прави сам, какво първо ви пита и какво никога не прави. KIFF проверява всяко действие спрямо неговата Card, извън AI, преди то да стигне до приложенията ви. Никакъв трик в имейл или хитър промпт не може да го прокара отвъд вашите лимити. Всичко голямо чака вашето да на телефона, с пръстов отпечатък или лице. Ако не отговорите, отговорът е не.

ЗАДАЧИ, КОИТО МОЖЕТЕ ДА ПРЕДАДЕТЕ ОЩЕ ДНЕС
• Нито едно връщане на пари не чака до сутринта: отговаря на исканията за връщане от опашката на поддръжката и връща пари в рамките на Card, например до 150 € за всяко и 2000 € на ден.
• Получавайте плащанията си, без да гоните никого: по график напомня на клиентите за просрочени фактури и не движи пари.
• Не губете клиент заради бавен отговор: превръща всеки нов запис от формуляр в сделка и изпраща първи отговор до час.
• Кажете на клиентите, преди да попитат: предупреждава ги, когато пратка закъснява. Повторните изпращания чакат вашето да.
Готови са и още: резервации, касови бележки и задържане на клиенти, които се отказват. Всеки лимит можете да промените.

КАКВО ВИЖДАТЕ
• Чака ви: какво чака вашето да.
• Дневник: всичко, което са направили вашите tafs, първо най-новото, с разписка за всяко действие, което е преминало.
• Чат: попитайте taf какво е направил или му кажете какво да прави различно и следете работата му, докато тече.
• Вие решавате какво наистина се е случило: когато приложение не може да потвърди, че плащане е минало, tafs ви пита „Случи ли се това?“ Нищо не се отчита като свършено по догадка.
• На часовник с Wear OS плочката на tafs показва колко задържани заявки чакат вас, докато часовникът е отключен, и отваря tafs на часовника.

ВАШИТЕ ДАННИ
Никой taf никога не вижда паролите или токените ви. Одобренията се подписват с ключ, пазен в защитения хардуер на телефона ви. Бутонът Спиране спира с едно докосване един taf или всички. Без реклами, без тракери. Изтрийте акаунта си в приложението, в Акаунт, или вижте kiff.dev/bg/tafs/privacy#rights.

ПЛАНОВЕ
Solo, с 500 кредита на месец, и пакети кредити, които никога не изтичат, като и двете се купуват в приложението чрез Google Play. Всяко изпълнение на taf използва кредити за AI, който е използвал. Тиха проверка, когато няма нищо ново, не струва нищо. Coach е включен: достатъчно за настройване на около 4 нови задачи на месец. След това Coach използва кредитите ви за помощта си. Няма безплатен пробен период. Планове и цени: kiff.dev/tafs

Условия на tafs: https://kiff.dev/bg/tafs/terms
Поверителност: https://kiff.dev/bg/tafs/privacy
```

### Bengali (bn) · Google Play `bn-BD`, named Bangla

**Title** (28/30): tafs: ব্যবসার জন্য AI এজেন্ট

**Short description** (74/80): রিফান্ড, ইনভয়েস ও লিড AI এজেন্টদের হাতে দিন। নিয়ন্ত্রণ থাকে আপনার হাতেই।

**Full description** (3107/4000):

```
ওরা taf করে। আপনি kiff করেন।
নিয়ন্ত্রণ না ছেড়েই আপনার ব্যবসা স্বয়ংক্রিয় করুন।

প্রতিদিন একই কাজ জমতে থাকে। সারারাত ফেলে রাখা একটি রিফান্ড চার্জব্যাকে পরিণত হতে পারে, যার ফি জিতলেও আপনাকে দিতে হতে পারে। দেরিতে পরিশোধকারীরা দেরিই করে যায়। যে লিড এক দিন অপেক্ষা করে, সে অন্য কোথাও কিনে ফেলে।

tafs দিয়ে আপনি এই কাজগুলো হস্তান্তর করেন। Coach-কে নিজের ভাষায় কাজটি বলুন, অথবা একটি তৈরি কাজ বেছে নিন। Coach, tafs-এর AI সহকারী, আপনার অ্যাপগুলো সংযুক্ত করে এবং একটি taf তৈরি করে: একটি AI এজেন্ট, বা AI সহকর্মী, যে প্রতিদিন সেই কাজটি করে, যাতে আপনি আপনার সময় সেই কাজে দিতে পারেন যা আপনি সত্যিই উপভোগ করেন।

কেন আপনি একে দায়িত্ব দিতে পারেন
প্রতিটি taf আপনার স্বাক্ষর করা একটি Card-এর মধ্যে কাজ করে: সে নিজে কী করে, আগে আপনাকে কী জিজ্ঞেস করে, আর কী কখনও করে না। প্রতিটি পদক্ষেপ আপনার অ্যাপে পৌঁছানোর আগে KIFF তার Card-এর সঙ্গে মিলিয়ে দেখে, AI-এর বাইরে। কোনো ইমেলের কৌশল বা চতুর প্রম্পট একে আপনার সীমার বাইরে ঠেলে দিতে পারে না। বড় যেকোনো কাজ আপনার ফোনে আপনার সম্মতির অপেক্ষায় থাকে, আপনার আঙুলের ছাপ বা মুখ দিয়ে। উত্তর না এলে মানে না।

আজই যেসব কাজ হস্তান্তর করতে পারেন
• কোনো রিফান্ড সারারাত অপেক্ষা করে না: সাপোর্ট কিউ থেকে রিফান্ডের অনুরোধের উত্তর দেয় এবং Card-এর মধ্যে রিফান্ড করে, যেমন প্রতিটিতে ১৫০€ পর্যন্ত এবং দিনে ২,০০০€ পর্যন্ত।
• পিছনে না ছুটেই টাকা পান: নির্ধারিত সময়সূচিতে গ্রাহকদের বকেয়া ইনভয়েসের কথা মনে করিয়ে দেয় এবং কোনো টাকা সরায় না।
• ধীর উত্তরের কারণে কখনও লিড হারাবেন না: প্রতিটি নতুন ফর্ম এন্ট্রিকে একটি ডিলে পরিণত করে এবং এক ঘণ্টার মধ্যে প্রথম উত্তর পাঠায়।
• গ্রাহকরা জিজ্ঞেস করার আগেই জানান: পার্সেল দেরি হলে তাদের সতর্ক করে। আবার পাঠানো আপনার সম্মতির অপেক্ষায় থাকে।
আরও তৈরি আছে: বুকিং, রসিদ এবং বাতিল করা গ্রাহকদের ধরে রাখা। প্রতিটি সীমা আপনি বদলাতে পারেন।

আপনি যা দেখেন
• আপনার অপেক্ষায়: যা আপনার সম্মতির অপেক্ষায় আছে।
• রেকর্ড: আপনার tafs যা যা করেছে, নতুনটি আগে, সম্পন্ন প্রতিটি পদক্ষেপের রসিদসহ।
• চ্যাট: কোনো taf-কে জিজ্ঞেস করুন সে কী করেছে, বা তাকে বলুন কী অন্যভাবে করতে হবে, আর কাজ চলার সময় তার কাজ দেখুন।
• আসলে কী ঘটেছে, তা আপনি ঠিক করেন: কোনো অ্যাপ যখন নিশ্চিত করতে পারে না যে পেমেন্ট সম্পন্ন হয়েছে, tafs আপনাকে জিজ্ঞেস করে “এটি কি ঘটেছে?” অনুমানের ভিত্তিতে কিছুই সম্পন্ন বলে গণ্য হয় না।
• Wear OS ঘড়িতে, ঘড়ি আনলক থাকা অবস্থায় tafs টাইল দেখায় কতগুলো ধরে রাখা কলে আপনাকে প্রয়োজন, এবং ঘড়িতে tafs খোলে।

আপনার ডেটা
taf কখনও আপনার পাসওয়ার্ড বা টোকেন দেখে না। অনুমোদনগুলো আপনার ফোনের সুরক্ষিত হার্ডওয়্যারে রাখা একটি কী দিয়ে স্বাক্ষরিত হয়। “থামান” এক ট্যাপে একটি taf, বা সবগুলো, থামিয়ে দেয়। কোনো বিজ্ঞাপন নেই, কোনো ট্র্যাকার নেই। অ্যাপে, অ্যাকাউন্ট অংশে, আপনার অ্যাকাউন্ট মুছুন, অথবা kiff.dev/bn/tafs/privacy#rights দেখুন।

প্ল্যান
Solo, প্রতি মাসে ৫০০ ক্রেডিটসহ, এবং ক্রেডিট প্যাক যার মেয়াদ কখনও শেষ হয় না, দুটোই অ্যাপে Google Play-এর মাধ্যমে কেনা হয়। কোনো taf-এর প্রতিটি রান যে AI ব্যবহার করেছে তার জন্য ক্রেডিট খরচ করে। নতুন কিছু না থাকলে একটি নীরব পরীক্ষায় কোনো খরচ হয় না। Coach অন্তর্ভুক্ত: মাসে প্রায় ৪টি নতুন কাজ সেট আপ করার জন্য যথেষ্ট। তার বেশি হলে, Coach-এর সাহায্য আপনার ক্রেডিট খরচ করে। কোনো ফ্রি ট্রায়াল নেই। প্ল্যান ও দাম: kiff.dev/tafs

tafs-এর শর্তাবলি: https://kiff.dev/bn/tafs/terms
গোপনীয়তা: https://kiff.dev/bn/tafs/privacy
```

### Catalan (ca) · Google Play `ca`

**Title** (30/30): tafs: Agents d'IA per empreses

**Short description** (74/80): Delega reemborsaments, factures i leads a agents d'IA. Tu tens el control.

**Full description** (3307/4000):

```
Ells tafegen. Tu kiffes.
Automatitza el teu negoci sense renunciar al control.

Cada dia s'acumulen les mateixes feines. Un reemborsament que es queda per a l'endemà pot convertir-se en una retrocessió del pagament, amb una comissió que potser pagaràs fins i tot si guanyes. Els morosos continuen pagant tard. Un client potencial que espera un dia compra en un altre lloc.

Amb tafs, delegues aquestes feines. Explica-li la feina a Coach amb les teves paraules, o tria'n una de ja feta. Coach, l'assistent d'IA de tafs, connecta les teves apps i crea un taf: un agent d'IA, o company d'equip d'IA, que fa aquesta feina cada dia, perquè dediquis el teu temps a la feina que de debò t'agrada.

PER QUÈ EL POTS DEIXAR FER
Cada taf treballa dins d'un Card que signes tu: què fa pel seu compte, què et pregunta abans i què no fa mai. KIFF comprova cada acció amb el seu Card, fora de la IA, abans que arribi a les teves apps. Cap truc per correu ni cap prompt enginyós no el pot empènyer més enllà dels teus límits. Tot el que és gran espera el teu sí al mòbil, amb l'empremta o la cara. Sense resposta, és un no.

FEINES QUE POTS DELEGAR AVUI
• Cap reemborsament no espera a l'endemà: respon les sol·licituds de reemborsament de la cua d'assistència i reemborsa dins del Card, per exemple fins a 150 € cadascun i 2.000 € al dia.
• Cobra sense perseguir ningú: recorda als clients les factures vençudes segons una programació i no mou diners.
• No perdis mai un client potencial per una resposta lenta: converteix cada formulari nou en una oportunitat i envia una primera resposta abans d'una hora.
• Avisa els clients abans que preguntin: els avisa quan un paquet arriba tard. Els reenviaments esperen el teu sí.
N'hi ha més de ja fetes: reserves, rebuts i retenir els clients que es donen de baixa. Cada límit el pots canviar tu.

QUÈ VEUS
• Et necessita: el que espera el teu sí.
• Registre: tot el que han fet els teus taf, del més recent al més antic, amb un rebut per a cada acció que s'ha completat.
• Xat: pregunta a un taf què ha fet, o digues-li què ha de fer diferent, i segueix la seva feina mentre avança.
• Tu decideixes què ha passat de debò: quan una app no pot confirmar que un pagament s'ha fet, tafs et pregunta «Ha passat això?». Res no es dona per fet per suposició.
• En un rellotge Wear OS, el mosaic de tafs mostra quantes crides retingudes et necessiten mentre el rellotge està desbloquejat, i obre tafs al rellotge.

LES TEVES DADES
El taf no veu mai les teves contrasenyes ni els teus tokens. Les aprovacions se signen amb una clau guardada al maquinari segur del teu mòbil. «Bloqueja» atura un taf, o tots, amb un sol toc. Sense anuncis ni rastrejadors. Elimina el teu compte a l'app, a Compte, o consulta kiff.dev/ca/tafs/privacy#rights.

PLANS
Solo, amb 500 crèdits al mes, i paquets de crèdits que no caduquen mai, tots dos comprats a l'app a través de Google Play. Cada execució d'un taf fa servir crèdits per la IA que ha utilitzat. Una comprovació silenciosa, quan no hi ha res de nou, no costa res. Coach està inclòs: prou per configurar unes 4 feines noves al mes. A partir d'aquí, l'ajuda de Coach fa servir els teus crèdits. No hi ha prova gratuïta. Plans i preus: kiff.dev/tafs

Condicions de tafs: https://kiff.dev/ca/tafs/terms
Privadesa: https://kiff.dev/ca/tafs/privacy
```

### Czech (cs) · Google Play `cs-CZ`

**Title** (25/30): tafs: AI agenti pro firmy

**Short description** (71/80): Předejte refundace, faktury a leady AI agentům. Kontrolu si necháte vy.

**Full description** (3071/4000):

```
Oni tafují. Vy kiffujete.
Automatizujte svou firmu, aniž byste se vzdali kontroly.

Každý den se hromadí stejná práce. Refundace, která počká do rána, se může změnit ve zpětné zúčtování (chargeback) s poplatkem, který možná zaplatíte, i když spor vyhrajete. Kdo platí pozdě, platí pozdě dál. Zájemce, který čeká den, nakoupí jinde.

S tafs tuto práci předáte. Popište úkol vlastními slovy v Coach, nebo vyberte hotový. Coach, AI asistent v tafs, propojí vaše aplikace a sestaví taf: AI agenta neboli AI kolegu, který tu práci dělá každý den, takže svůj čas věnujete práci, která vás opravdu baví.

PROČ TO MŮŽETE SVĚŘIT
Každý taf pracuje v mezích Card s vaším podpisem: co dělá sám, na co se vás nejdřív zeptá a co nedělá nikdy. Každou akci KIFF ověří proti Card tafu, mimo AI, ještě než se dostane k vašim aplikacím. Žádný e-mailový trik ani chytrý prompt ho nedostane přes vaše limity. Cokoli velkého čeká na vaše ano v telefonu, potvrzené otiskem prstu nebo obličejem. Žádná odpověď znamená ne.

PRÁCE, KTEROU MŮŽETE PŘEDAT UŽ DNES
• Žádná refundace nečeká do rána: odpovídá na žádosti o refundaci z fronty podpory a vrací peníze v mezích Card, například až 150 € za každou a 2 000 € denně.
• Dostaňte zaplaceno bez urgování: podle plánu připomíná zákazníkům faktury po splatnosti a nehýbe s žádnými penězi.
• Žádný zájemce vám neuteče kvůli pomalé odpovědi: z každého nového záznamu ve formuláři udělá obchod a do hodiny pošle první odpověď.
• Řekněte zákazníkům dřív, než se zeptají: upozorní je, když se zásilka zpozdí. Opětovné odeslání čeká na vaše ano.
Další jsou připravené: rezervace, účtenky a udržení zákazníků, kteří ruší. Každý limit můžete změnit.

CO VIDÍTE
• Čeká na vás: co čeká na vaše ano.
• Záznam: vše, co vaše tafy udělaly, od nejnovějšího, s potvrzením ke každé akci, která proběhla.
• Chat: zeptejte se tafu, co udělal, nebo mu řekněte, co má dělat jinak, a sledujte jeho práci průběžně.
• O tom, co se opravdu stalo, rozhodujete vy: když aplikace nemůže potvrdit, že platba proběhla, tafs se vás zeptá „Stalo se to?“ Nic se nepočítá jako hotové na základě odhadu.
• Na hodinkách s Wear OS ukazuje dlaždice tafs, kolik zadržených požadavků na vás čeká, dokud jsou hodinky odemčené, a otevře tafs na hodinkách.

VAŠE DATA
Žádný taf nikdy nevidí vaše hesla ani tokeny. Schválení se podepisují klíčem uloženým v zabezpečeném hardwaru vašeho telefonu. Tlačítko Zastavit zastaví jedním klepnutím jeden taf, nebo všechny. Žádné reklamy, žádné trackery. Účet smažete v aplikaci v části Účet, nebo navštivte kiff.dev/cs/tafs/privacy#rights.

TARIFY
Solo s 500 kredity měsíčně a balíčky kreditů, které nikdy nevyprší, obojí koupíte v aplikaci přes Google Play. Každý běh tafu spotřebuje kredity za AI, kterou použil. Tichá kontrola, když není nic nového, nestojí nic. Coach je v ceně: stačí na nastavení zhruba 4 nových úkolů měsíčně. Nad tento rámec čerpá Coach za svou pomoc vaše kredity. Bezplatná zkušební verze neexistuje. Tarify a ceny: kiff.dev/tafs

Podmínky tafs: https://kiff.dev/cs/tafs/terms
Ochrana soukromí: https://kiff.dev/cs/tafs/privacy
```

### Estonian (et) · Google Play `et`

**Title** (22/30): tafs: AI-agendid ärile

**Short description** (75/80): Anna tagasimaksed, arved ja müügivihjed AI-agentidele. Kontroll jääb sulle.

**Full description** (3051/4000):

```
Nemad tafivad. Sina kiffid.
Automatiseeri oma äri ilma kontrolli loovutamata.

Iga päev kuhjuvad samad tööd. Üleöö ootama jäänud tagasimakse võib muutuda makse vaidlustuseks, mille tasu võid maksta isegi siis, kui võidad. Hilinevad maksjad jäävad hilinema. Päeva oodanud potentsiaalne klient ostab mujalt.

tafsiga annad need tööd ära. Kirjelda Coachile tööd oma sõnadega või vali valmis töö. Coach, tafsi AI-assistent, ühendab sinu rakendused ja ehitab tafi: AI-agendi ehk AI-meeskonnakaaslase, kes teeb seda tööd iga päev, et saaksid kulutada oma aja tööle, mis sulle päriselt meeldib.

MIKS VÕID TAL LASTA TEHA
Iga taf töötab Cardi piires, mille sa allkirjastad: mida ta teeb ise, mida ta enne sinult küsib ja mida ta kunagi ei tee. KIFF kontrollib iga toimingut tema Cardi järgi väljaspool AI-d, enne kui see jõuab sinu rakendusteni. Ükski e-posti trikk ega nutikas prompt ei saa teda sinu piiridest kaugemale lükata. Kõik suur ootab sinu jah-sõna telefonis, sõrmejälje või näoga. Vastuse puudumine tähendab ei.

TÖÖD, MIDA SAAD JUBA TÄNA ÄRA ANDA
• Ükski tagasimakse ei oota üleöö: vastab tugijärjekorra tagasimaksetaotlustele ja teeb tagasimakseid Cardi piires, näiteks kuni 150 € korraga ja 2000 € päevas.
• Raha laekub ilma tagaajamiseta: tuletab klientidele graafiku järgi meelde tähtaja ületanud arveid ega liiguta raha.
• Ära kaota ühtegi müügivihjet aeglase vastuse tõttu: muudab iga uue vormi täitmise tehinguks ja saadab esimese vastuse tunni jooksul.
• Teavita kliente enne, kui nad küsivad: hoiatab neid, kui pakk hilineb. Uuesti saatmine ootab sinu jah-sõna.
Valmis on veel: broneeringud, kviitungid ja lahkuvate klientide hoidmine. Iga piiri saad ise muuta.

MIDA SA NÄED
• Vajab sind: mis ootab sinu jah-sõna.
• Logi: kõik, mida sinu tafsid tegid, uusimad eespool, iga läbi läinud toimingu kohta kviitung.
• Vestlus: küsi tafilt, mida ta tegi, või ütle, mida teha teisiti, ja jälgi tema tööd jooksvalt.
• Sina otsustad, mis tegelikult juhtus: kui rakendus ei saa kinnitada, et makse läks läbi, küsib tafs sinult „Kas see juhtus?“ Midagi ei loeta oletuse põhjal tehtuks.
• Wear OS-i kellal näitab tafsi paan, mitu kinni peetud väljakutset sind vajab, kui kell on lukust lahti, ja avab tafsi kellas.

SINU ANDMED
taf ei näe kunagi sinu paroole ega tokeneid. Kinnitused allkirjastatakse võtmega, mida hoitakse sinu telefoni turvalises riistvaras. „Peata“ peatab ühe tafi või kõik korraga ühe puudutusega. Reklaame ega jälgijaid pole. Kustuta oma konto rakenduses jaotises Konto või vaata kiff.dev/et/tafs/privacy#rights.

PAKETID
Solo, 500 krediidiga kuus, ja krediidipaketid, mis ei aegu kunagi, mõlemad ostetakse rakenduses Google Play kaudu. Iga tafi käivitus kasutab krediite selle AI eest, mida ta kasutas. Vaikne kontroll, kui midagi uut pole, ei maksa midagi. Coach on hinnas: piisavalt, et seadistada umbes 4 uut tööd kuus. Sealt edasi kasutab Coachi abi sinu krediite. Tasuta prooviperioodi ei ole. Paketid ja hinnad: kiff.dev/tafs

tafsi tingimused: https://kiff.dev/et/tafs/terms
Privaatsus: https://kiff.dev/et/tafs/privacy
```

### Hebrew (he) · Google Play `iw-IL`

**Title** (21/30): tafs: סוכני AI לעסקים

**Short description** (58/80): העבר החזרים, חשבוניות ולידים לסוכני AI. השליטה נשארת אצלך.

**Full description** (2528/4000):

```
ה-tafs עובדים. אתה נהנה.
אוטומציה לעסק שלך בלי לוותר על השליטה.

בכל יום אותן משימות מצטברות. החזר כספי שנשאר ללילה יכול להפוך לצ'ארג'בק, עם עמלה שאולי תשלם גם אם תנצח. משלמים מאחרים ממשיכים לאחר. ליד שמחכה יום קונה במקום אחר.

עם tafs, אתה מעביר את המשימות האלה הלאה. ספר ל-Coach על המשימה במילים שלך, או בחר משימה מוכנה. Coach, עוזר ה-AI ב-tafs, מחבר את האפליקציות שלך ובונה taf: סוכן AI, או חבר צוות AI, שמבצע את המשימה הזאת כל יום, כך שאתה מקדיש את הזמן שלך לעבודה שאתה באמת נהנה ממנה.

למה אפשר להפקיד את זה בידיו
כל taf פועל בתוך Card שאתה חותם עליו: מה הוא עושה בעצמו, על מה הוא שואל אותך קודם, ומה הוא אף פעם לא עושה. כל פעולה נבדקת מול ה-Card שלו על ידי KIFF, מחוץ ל-AI, לפני שהיא מגיעה לאפליקציות שלך. שום תרגיל במייל או פרומפט מתוחכם לא יכולים לדחוף אותו מעבר למגבלות שלך. כל דבר גדול מחכה לאישור שלך בטלפון, עם טביעת האצבע או הפנים שלך. אין תשובה פירושה לא.

משימות שאפשר להעביר כבר היום
• אף החזר לא מחכה ללילה: עונה לבקשות החזר מתור התמיכה ומבצע החזרים במסגרת ה-Card, למשל עד 150 € לכל אחד ו-2,000 € ביום.
• לקבל תשלום בלי לרדוף: מזכיר ללקוחות על חשבוניות שמועד תשלומן עבר, לפי לוח זמנים, ולא מזיז כסף.
• לא לאבד ליד בגלל תגובה איטית: הופך כל מילוי טופס חדש לעסקה ושולח תגובה ראשונה תוך שעה.
• לעדכן לקוחות לפני שהם שואלים: מתריע להם כשחבילה מתעכבת. משלוחים חוזרים מחכים לאישור שלך.
עוד משימות מוכנות: הזמנות, קבלות ושימור לקוחות שמבטלים. כל מגבלה אתה יכול לשנות.

מה אתה רואה
• זקוק לך: מה שמחכה לאישור שלך.
• תיעוד: כל מה שה-tafs שלך עשו, מהחדש לישן, עם קבלה לכל פעולה שבוצעה.
• שיחה: שאל taf מה הוא עשה, או אמור לו מה לעשות אחרת, וצפה בעבודה שלו תוך כדי.
• אתה מחליט מה באמת קרה: כשאפליקציה לא יכולה לאשר שתשלום עבר, tafs שואל אותך «זה קרה?» שום דבר לא נחשב כבוצע על סמך ניחוש.
• בשעון Wear OS, האריח של tafs מראה כמה קריאות מוחזקות זקוקות לך כל עוד השעון לא נעול, ופותח את tafs בשעון.

הנתונים שלך
ה-taf אף פעם לא רואה את הסיסמאות או הטוקנים שלך. האישורים נחתמים במפתח שנשמר בחומרה המאובטחת של הטלפון שלך. «עצירה» עוצרת taf אחד, או את כולם, בהקשה אחת. בלי פרסומות, בלי רכיבי מעקב. מחק את החשבון שלך באפליקציה, תחת חשבון, או ראה kiff.dev/he/tafs/privacy#rights.

תוכניות
Solo, עם 500 קרדיטים בחודש, וחבילות קרדיטים שאף פעם לא פגות, שתיהן נרכשות באפליקציה דרך Google Play. כל ריצה של taf משתמשת בקרדיטים עבור ה-AI שהיא השתמשה בו. בדיקה שקטה, כשאין שום דבר חדש, לא עולה כלום. Coach כלול: מספיק כדי להגדיר כ-4 משימות חדשות בחודש. מעבר לזה, העזרה של Coach משתמשת בקרדיטים שלך. אין תקופת ניסיון בחינם. תוכניות ומחירים: kiff.dev/tafs

תנאי tafs: https://kiff.dev/he/tafs/terms
פרטיות: https://kiff.dev/he/tafs/privacy
```

### Hindi (hi) · Google Play `hi-IN`

**Title** (29/30): tafs: बिज़नेस के लिए AI एजेंट

**Short description** (71/80): रिफ़ंड, इनवॉइस और लीड AI एजेंट को सौंपें। कंट्रोल आपके हाथ में रहता है।

**Full description** (3062/4000):

```
वे taf करते हैं। आप kiff करते हैं।
नियंत्रण छोड़े बिना अपने बिज़नेस को ऑटोमेट करें।

हर दिन वही काम जमा होते जाते हैं। रात भर छोड़ा गया रिफ़ंड चार्जबैक बन सकता है, जिसकी फ़ीस आपको जीतने पर भी चुकानी पड़ सकती है। देर से भुगतान करने वाले देर ही करते रहते हैं। जो लीड एक दिन इंतज़ार करती है, वह कहीं और से खरीद लेती है।

tafs के साथ, आप ये काम सौंप देते हैं। Coach को काम अपने शब्दों में बताएँ, या कोई तैयार काम चुनें। Coach, tafs का AI असिस्टेंट, आपके ऐप्स जोड़ता है और एक taf बनाता है: एक AI एजेंट, या AI टीममेट, जो हर दिन वह काम करता है, ताकि आप अपना समय उस काम पर लगाएँ जो आपको सच में पसंद है।

आप इसे काम क्यों सौंप सकते हैं
हर taf एक Card के भीतर काम करता है जिस पर आप साइन करते हैं: वह खुद क्या करता है, पहले आपसे क्या पूछता है, और क्या कभी नहीं करता। हर कार्रवाई को, आपके ऐप्स तक पहुँचने से पहले, KIFF उसके Card से जाँचता है, AI के बाहर। कोई ईमेल की चाल या चालाक प्रॉम्प्ट उसे आपकी सीमाओं से आगे नहीं धकेल सकता। कोई भी बड़ा काम आपके फ़ोन पर आपकी हाँ का इंतज़ार करता है, आपके फ़िंगरप्रिंट या चेहरे से। जवाब नहीं, तो मतलब नहीं।

वे काम जो आप आज ही सौंप सकते हैं
• कोई रिफ़ंड रात भर इंतज़ार नहीं करता: सपोर्ट क्यू से रिफ़ंड अनुरोधों का जवाब देता है और Card के भीतर रिफ़ंड करता है, उदाहरण के लिए हर एक पर €150 तक और रोज़ €2,000 तक।
• पीछे पड़े बिना भुगतान पाएँ: ग्राहकों को तय शेड्यूल पर बकाया इनवॉइस की याद दिलाता है और कोई पैसा नहीं भेजता।
• धीमे जवाब से कभी कोई लीड न गँवाएँ: हर नई फ़ॉर्म एंट्री को डील में बदलता है और एक घंटे के भीतर पहला जवाब भेजता है।
• ग्राहकों के पूछने से पहले बताएँ: पार्सल देर से हो तो उन्हें आगाह करता है। दोबारा भेजना आपकी हाँ का इंतज़ार करता है।
और भी तैयार हैं: बुकिंग, रसीदें और रद्द करने वाले ग्राहकों को बनाए रखना। हर सीमा आप बदल सकते हैं।

आप क्या देखते हैं
• आपका इंतज़ार: जो आपकी हाँ का इंतज़ार कर रहा है।
• रिकॉर्ड: आपके tafs ने जो कुछ किया, सबसे नया पहले, हर पूरी हुई कार्रवाई की रसीद के साथ।
• चैट: किसी taf से पूछें कि उसने क्या किया, या उसे बताएँ कि क्या अलग तरीके से करे, और उसका काम होते हुए देखें।
• असल में क्या हुआ, यह आप तय करते हैं: जब कोई ऐप पुष्टि नहीं कर पाता कि भुगतान हो गया, तो tafs आपसे पूछता है “क्या यह हुआ?” अनुमान के आधार पर कुछ भी पूरा नहीं माना जाता।
• Wear OS घड़ी पर, tafs टाइल दिखाती है कि रोकी गई कितनी कॉल को आपकी ज़रूरत है जब तक घड़ी अनलॉक है, और घड़ी पर tafs खोलती है।

आपका डेटा
taf कभी आपके पासवर्ड या टोकन नहीं देखता। मंज़ूरियाँ आपके फ़ोन के सुरक्षित हार्डवेयर में रखी एक कुंजी से साइन होती हैं। “रोकें” एक टैप में एक taf को, या सभी को, रोक देता है। न विज्ञापन, न ट्रैकर। ऐप में, खाता के अंतर्गत, अपना खाता हटाएँ, या kiff.dev/hi/tafs/privacy#rights देखें।

प्लान
Solo, हर महीने 500 क्रेडिट के साथ, और क्रेडिट पैक जो कभी एक्सपायर नहीं होते, दोनों ऐप में Google Play के ज़रिए खरीदे जाते हैं। किसी taf का हर रन उस AI के लिए क्रेडिट इस्तेमाल करता है जो उसने इस्तेमाल किया। जब कुछ नया न हो, तब शांत जाँच का कोई खर्च नहीं होता। Coach शामिल है: हर महीने लगभग 4 नए काम सेट अप करने के लिए काफ़ी। उसके बाद, Coach की मदद आपके क्रेडिट इस्तेमाल करती है। कोई मुफ़्त ट्रायल नहीं है। प्लान और कीमतें: kiff.dev/tafs

tafs की शर्तें: https://kiff.dev/hi/tafs/terms
गोपनीयता: https://kiff.dev/hi/tafs/privacy
```

### Croatian (hr) · Google Play `hr`

**Title** (29/30): tafs: AI agenti za poslovanje

**Short description** (80/80): Povrate, račune i potencijalne kupce predajte AI agentima. Kontrola ostaje vaša.

**Full description** (3191/4000):

```
Oni tafaju. Vi kiffate.
Automatizirajte svoje poslovanje bez odricanja od kontrole.

Svaki dan gomilaju se isti poslovi. Povrat novca ostavljen preko noći može se pretvoriti u osporavanje transakcije (chargeback), uz naknadu koju možda platite čak i ako pobijedite. Tko kasni s plaćanjem, kasni i dalje. Potencijalni kupac koji čeka dan kupuje drugdje.

S tafs te poslove predajete. Opišite posao svojim riječima u Coach ili odaberite gotov. Coach, AI asistent u tafs, povezuje vaše aplikacije i izrađuje tafa: AI agenta, odnosno AI suradnika, koji taj posao obavlja svaki dan, pa svoje vrijeme posvećujete poslu koji vas zaista veseli.

ZAŠTO MU MOŽETE PREPUSTITI POSAO
Svaki taf radi unutar Carda koji potpisujete: što radi sam, što vas prvo pita i što nikad ne radi. KIFF svaku radnju provjerava prema njegovu Cardu, izvan AI-ja, prije nego što stigne do vaših aplikacija. Nijedan trik u e-poruci ni lukav prompt ne može ga izgurati preko vaših ograničenja. Sve veliko čeka vaše da na telefonu, uz otisak prsta ili lice. Ako ne odgovorite, odgovor je ne.

POSLOVI KOJE MOŽETE PREDATI VEĆ DANAS
• Nijedan povrat ne čeka preko noći: odgovara na zahtjeve za povrat iz reda podrške i vraća novac unutar Carda, na primjer do 150 € po povratu i 2.000 € dnevno.
• Naplatite bez jurenja: prema rasporedu podsjeća kupce na dospjele neplaćene račune i ne pomiče novac.
• Ne izgubite potencijalnog kupca zbog sporog odgovora: svaki novi unos u obrascu pretvara u prodajnu priliku i šalje prvi odgovor u roku od sat vremena.
• Obavijestite kupce prije nego što pitaju: upozorava ih kad paket kasni. Ponovna slanja čekaju vaše da.
Spremno je još: rezervacije, potvrde o plaćanju i zadržavanje kupaca koji otkazuju. Svako ograničenje možete promijeniti.

ŠTO VIDITE
• Čeka vas: što čeka vaše da.
• Zapisnik: sve što su vaši tafovi napravili, najnovije prvo, s potvrdom za svaku radnju koja je prošla.
• Razgovor: pitajte tafa što je napravio ili mu recite što da radi drukčije i pratite njegov rad dok traje.
• Vi odlučujete što se zaista dogodilo: kad aplikacija ne može potvrditi da je plaćanje prošlo, tafs vas pita „Je li se ovo dogodilo?” Ništa se ne računa kao obavljeno na temelju nagađanja.
• Na satu s Wear OS-om pločica tafs pokazuje koliko zadržanih poziva čeka vas dok je sat otključan i otvara tafs na satu.

VAŠI PODACI
Nijedan taf nikad ne vidi vaše lozinke ni tokene. Odobrenja se potpisuju ključem pohranjenim u sigurnom hardveru vašeg telefona. Gumb Blokirajte jednim dodirom blokira jednog tafa ili sve njih. Bez oglasa, bez alata za praćenje. Izbrišite svoj račun u aplikaciji, u odjeljku Račun, ili posjetite kiff.dev/hr/tafs/privacy#rights.

PLANOVI
Solo, s 500 kredita mjesečno, i paketi kredita koji nikad ne istječu, oboje se kupuje u aplikaciji putem trgovine Google Play. Svako pokretanje tafa troši kredite za AI koji je koristio. Tiha provjera, kad nema ničeg novog, ne košta ništa. Coach je uključen: dovoljno za postavljanje oko 4 nova posla mjesečno. Iznad toga Coach za svoju pomoć troši vaše kredite. Besplatnog probnog razdoblja nema. Planovi i cijene: kiff.dev/tafs

Uvjeti korištenja tafs: https://kiff.dev/hr/tafs/terms
Privatnost: https://kiff.dev/hr/tafs/privacy
```

### Hungarian (hu) · Google Play `hu-HU`

**Title** (26/30): tafs: AI-ügynökök cégeknek

**Short description** (80/80): Add át a visszatérítéseket, számlákat és leadeket AI-ügynököknek. Te irányítasz.

**Full description** (3441/4000):

```
Ők tafolnak. Te kiffelsz.
Automatizáld a vállalkozásodat úgy, hogy közben nem adod fel az irányítást.

Minden nap ugyanazok a feladatok gyűlnek. Egy éjszakára hagyott visszatérítésből visszaterhelés (chargeback) lehet, olyan díjjal, amelyet akkor is fizethetsz, ha nyersz. Aki késve fizet, az késve is marad. Az érdeklődő, aki egy napot vár, máshol vásárol.

A tafs segítségével átadod ezeket a feladatokat. Írd le a feladatot a saját szavaiddal a Coachnak, vagy válassz egy kész feladatot. A Coach, a tafs AI-asszisztense, összekapcsolja az alkalmazásaidat, és létrehoz egy tafot: egy AI-ügynököt, vagyis AI-munkatársat, amely minden nap elvégzi ezt a feladatot, így az idődet arra a munkára fordíthatod, amelyet igazán élvezel.

MIÉRT BÍZHATOD RÁ
Minden taf egy általad aláírt Card keretein belül dolgozik: mit tesz magától, mit kérdez meg tőled előbb, és mit nem tesz soha. A KIFF minden műveletet a tafhoz tartozó Card alapján ellenőriz, az AI-on kívül, mielőtt a művelet elérné az alkalmazásaidat. Semmilyen e-mailes trükk vagy ügyes prompt nem viheti túl a korlátaidon. Minden nagy dolog megvárja az igenedet a telefonodon, ujjlenyomattal vagy arccal. Ha nem válaszolsz, a válasz nem.

FELADATOK, AMELYEKET MÁR MA ÁTADHATSZ
• Egy visszatérítés sem vár reggelig: megválaszolja a visszatérítési kéréseket a támogatási sorból, és a Card keretein belül visszatérít, például tételenként legfeljebb 150 €, naponta legfeljebb 2 000 € összegig.
• Fizetés hajszolás nélkül: ütemezés szerint emlékezteti az ügyfeleket a lejárt számlákra, és nem mozgat pénzt.
• Ne veszíts el érdeklődőt lassú válasz miatt: minden új űrlapbejegyzésből üzletet csinál, és egy órán belül elküldi az első választ.
• Szólj az ügyfeleknek, mielőtt kérdeznék: figyelmezteti őket, ha egy csomag késik. Az újraküldés megvárja az igenedet.
Továbbiak is készen állnak: foglalások, nyugták és a lemondó ügyfelek megtartása. Minden limitet te módosíthatsz.

AMIT LÁTSZ
• Rád vár: ami az igenedre vár.
• Napló: minden, amit a tafjaid tettek, a legújabbal kezdve, nyugtával minden végrehajtott műveletről.
• Csevegés: kérdezd meg a tafot, mit csinált, vagy mondd meg neki, mit csináljon másképp, és kövesd a munkáját menet közben.
• Te döntöd el, mi történt valójában: ha egy alkalmazás nem tudja megerősíteni, hogy egy fizetés teljesült, a tafs megkérdezi: „Megtörtént ez?” Semmi sem számít késznek találgatás alapján.
• Wear OS-es órán a tafs csempe megmutatja, hány visszatartott hívás vár rád, amíg az óra fel van oldva, és megnyitja a tafs alkalmazást az órán.

AZ ADATAID
Egy taf sem látja soha a jelszavaidat vagy tokenjeidet. A jóváhagyások aláírása a telefonod biztonsági hardverében tárolt kulccsal történik. A Leállítás gomb egy koppintással leállít egy tafot vagy az összeset. Nincsenek hirdetések, nincsenek nyomkövetők. A fiókodat az alkalmazásban, a Fiók alatt törölheted, vagy lásd: kiff.dev/hu/tafs/privacy#rights.

CSOMAGOK
Solo, havi 500 kredittel, és soha le nem járó kreditcsomagok, mindkettő az alkalmazásban vásárolható meg a Google Play útján. Egy taf minden futása kreditet használ a felhasznált AI-ért. Egy csendes ellenőrzés, amikor nincs semmi új, nem kerül semmibe. A Coach benne van: nagyjából havi 4 új feladat beállításához elég. Ezen túl a Coach a segítségéért a kreditjeidet használja. Ingyenes próbaidőszak nincs. Csomagok és árak: kiff.dev/tafs

A tafs feltételei: https://kiff.dev/hu/tafs/terms
Adatvédelem: https://kiff.dev/hu/tafs/privacy
```

### Armenian (hy) · Google Play `hy-AM`

**Title** (28/30): tafs: Բիզնեսի AI գործակալներ

**Short description** (79/80): Հանձնեք վերադարձներ, հաշիվներ և հաճախորդներ AI գործակալներին։ Վերահսկումը՝ ձեզ։

**Full description** (3515/4000):

```
Նրանք taf են անում։ Դուք kiff եք անում։
Ավտոմատացրեք ձեր բիզնեսը՝ առանց վերահսկողությունը կորցնելու։

Ամեն օր նույն գործերը կուտակվում են։ Գիշերով թողնված գումարի վերադարձը կարող է վերածվել վճարման վիճարկման (chargeback)՝ միջնորդավճարով, որը կարող եք վճարել նույնիսկ եթե հաղթեք։ Ուշացող վճարողները շարունակում են ուշացնել։ Մեկ օր սպասած պոտենցիալ հաճախորդը գնում է ուրիշ տեղից։

tafs-ով դուք հանձնում եք այդ գործերը։ Ասեք Coach-ին գործը ձեր բառերով կամ ընտրեք պատրաստ գործ։ Coach-ը՝ tafs-ի AI օգնականը, միացնում է ձեր հավելվածները և ստեղծում taf՝ AI գործակալ կամ AI թիմակից, որն ամեն օր կատարում է այդ գործը, որպեսզի ձեր ժամանակը տրամադրեք այն աշխատանքին, որն իսկապես սիրում եք։

ԻՆՉՈՒ ԿԱՐՈՂ ԵՔ ՎՍՏԱՀԵԼ ՆՐԱՆ
Յուրաքանչյուր taf աշխատում է ձեր ստորագրած Card-ի սահմաններում. ինչ է անում ինքնուրույն, ինչ է նախ հարցնում ձեզ և ինչ երբեք չի անում։ Յուրաքանչյուր գործողություն KIFF-ը ստուգում է իր Card-ի համեմատ՝ AI-ից դուրս, նախքան այն կհասնի ձեր հավելվածներին։ Ոչ մի էլփոստային հնարք կամ խորամանկ հրահանգ (prompt) չի կարող այն դուրս մղել ձեր սահմաններից։ Ամեն մեծ բան սպասում է ձեր «այո»-ին ձեր հեռախոսում՝ մատնահետքով կամ դեմքով։ Պատասխանի բացակայությունը նշանակում է «ոչ»։

ԳՈՐԾԵՐ, ՈՐՈՆՔ ԿԱՐՈՂ ԵՔ ՀԱՆՁՆԵԼ ՀԵՆՑ ԱՅՍՕՐ
• Ոչ մի վերադարձ չի սպասում գիշերով: պատասխանում է աջակցության հերթի վերադարձի հարցումներին և վերադարձնում գումարը Card-ի սահմաններում, օրինակ՝ մինչև 150 € յուրաքանչյուրը և մինչև 2 000 € օրական։
• Ստացեք վճարումը առանց հետապնդելու: ժամանակացույցով հիշեցնում է հաճախորդներին ժամկետանց հաշիվ-ապրանքագրերի մասին և գումար չի տեղափոխում։
• Երբեք մի կորցրեք պոտենցիալ հաճախորդին դանդաղ պատասխանի պատճառով: յուրաքանչյուր նոր ձևաթղթի լրացում վերածում է գործարքի և առաջին պատասխանն ուղարկում մեկ ժամվա ընթացքում։
• Տեղեկացրեք հաճախորդներին, նախքան նրանք կհարցնեն: զգուշացնում է նրանց, երբ ծանրոցն ուշանում է։ Կրկնակի առաքումները սպասում են ձեր «այո»-ին։
Ավելին գալիս են պատրաստ՝ ամրագրումներ, անդորրագրեր և չեղարկող հաճախորդների պահպանում։ Յուրաքանչյուր սահմանաչափ կարող եք փոխել դուք։

ԻՆՉ ԵՔ ՏԵՍՆՈՒՄ
• Սպասում է ձեզ: ինչն է սպասում ձեր «այո»-ին։
• Գրանցամատյան: այն ամենը, ինչ արել են ձեր taf-երը, նորերը՝ առաջինը, անդորրագրով յուրաքանչյուր կատարված գործողության համար։
• Զրույց: հարցրեք taf-ին, թե ինչ է արել, կամ ասեք, թե ինչն անի այլ կերպ, և հետևեք նրա աշխատանքին ընթացքում։
• Դուք եք որոշում, թե ինչ է իրականում եղել: երբ հավելվածը չի կարող հաստատել, որ վճարումն անցել է, tafs-ը հարցնում է ձեզ «Սա եղե՞լ է։» Ենթադրությամբ ոչինչ կատարված չի համարվում։
• Wear OS ժամացույցում tafs-ի սալիկը ցույց է տալիս, թե քանի պահված զանգ է սպասում ձեզ, քանի դեռ ժամացույցն ապակողպված է, և բացում է tafs-ը ժամացույցում։

ՁԵՐ ՏՎՅԱԼՆԵՐԸ
taf-ը երբեք չի տեսնում ձեր գաղտնաբառերը կամ թոքենները։ Հաստատումները ստորագրվում են բանալիով, որը պահվում է ձեր հեռախոսի պաշտպանված սարքակազմում։ «Կանգնեցրեք»-ը մեկ հպումով կանգնեցնում է մեկ taf կամ բոլորը։ Ո՛չ գովազդ, ո՛չ հետագծիչներ։ Ջնջեք ձեր հաշիվը հավելվածում՝ «Հաշիվ» բաժնում, կամ տեսեք kiff.dev/hy/tafs/privacy#rights։

ՊԼԱՆՆԵՐ
Solo՝ ամսական 500 կրեդիտով, և կրեդիտների փաթեթներ, որոնց ժամկետը երբեք չի լրանում, երկուսն էլ գնվում են հավելվածում Google Play-ի միջոցով։ taf-ի յուրաքանչյուր գործարկում ծախսում է կրեդիտներ իր օգտագործած AI-ի համար։ Հանգիստ ստուգումը, երբ նոր բան չկա, ոչինչ չարժե։ Coach-ը ներառված է՝ բավական է ամսական մոտ 4 նոր գործ կարգավորելու համար։ Դրանից հետո Coach-ի օգնությունն օգտագործում է ձեր կրեդիտները։ Անվճար փորձաշրջան չկա։ Պլաններ և գներ: kiff.dev/tafs

tafs-ի պայմաններ: https://kiff.dev/hy/tafs/terms
Գաղտնիություն: https://kiff.dev/hy/tafs/privacy
```

### Indonesian (id) · Google Play `id`

**Title** (26/30): tafs: Agen AI untuk Bisnis

**Short description** (77/80): Serahkan refund, faktur, dan prospek ke agen AI. Anda tetap memegang kendali.

**Full description** (3730/4000):

```
Mereka taf. Anda kiff.
Otomatiskan bisnis Anda tanpa melepas kendali.

Setiap hari pekerjaan yang sama menumpuk. Pengembalian dana yang dibiarkan semalaman bisa berubah menjadi chargeback, dengan biaya yang mungkin Anda bayar meskipun Anda menang. Pembayar yang terlambat tetap terlambat. Prospek yang menunggu sehari membeli di tempat lain.

Dengan tafs, Anda menyerahkan pekerjaan itu. Ceritakan pekerjaannya kepada Coach dengan kata-kata Anda sendiri, atau pilih yang sudah siap. Coach, asisten AI di tafs, menghubungkan aplikasi Anda dan membangun sebuah taf: agen AI, atau rekan tim AI, yang mengerjakan pekerjaan itu setiap hari, sehingga Anda bisa menghabiskan waktu untuk pekerjaan yang benar-benar Anda sukai.

MENGAPA ANDA BISA MEMPERCAYAKANNYA
Setiap taf bekerja dalam batas Card yang Anda tanda tangani: apa yang dilakukannya sendiri, apa yang ditanyakannya kepada Anda terlebih dahulu, dan apa yang tidak pernah dilakukannya. Setiap tindakan diperiksa terhadap Card-nya oleh KIFF, di luar AI, sebelum mencapai aplikasi Anda. Tidak ada trik email atau prompt cerdik yang dapat mendorongnya melewati batas Anda. Apa pun yang besar menunggu persetujuan Anda di ponsel, dengan sidik jari atau wajah Anda. Tidak ada jawaban berarti tidak.

PEKERJAAN YANG BISA ANDA SERAHKAN HARI INI
• Tidak ada pengembalian dana yang menunggu semalaman: menjawab permintaan pengembalian dana dari antrean dukungan dan mengembalikan dana dalam batas Card, misalnya hingga €150 per permintaan dan €2.000 per hari.
• Dibayar tanpa perlu menagih: mengingatkan pelanggan tentang faktur yang lewat jatuh tempo sesuai jadwal dan tidak memindahkan uang.
• Jangan pernah kehilangan prospek karena balasan yang lambat: mengubah setiap isian formulir baru menjadi peluang penjualan dan mengirim balasan pertama dalam satu jam.
• Beri tahu pelanggan sebelum mereka bertanya: memperingatkan mereka saat paket terlambat. Pengiriman ulang menunggu persetujuan Anda.
Lainnya hadir siap pakai: pemesanan, tanda terima, dan mempertahankan pelanggan yang membatalkan. Setiap batas bisa Anda ubah.

YANG ANDA LIHAT
• Menunggu Anda: apa yang menunggu persetujuan Anda.
• Catatan: semua yang dilakukan taf Anda, terbaru lebih dulu, dengan tanda terima untuk setiap tindakan yang berhasil dijalankan.
• Obrolan: tanyakan kepada taf apa yang dilakukannya, atau beri tahu apa yang harus dilakukannya secara berbeda, dan pantau pekerjaannya saat berlangsung.
• Anda yang memutuskan apa yang benar-benar terjadi: saat aplikasi tidak dapat mengonfirmasi bahwa pembayaran berhasil, tafs bertanya kepada Anda “Apakah ini terjadi?” Tidak ada yang dihitung selesai berdasarkan tebakan.
• Di jam tangan Wear OS, ubin tafs menampilkan berapa banyak panggilan yang ditahan yang menunggu Anda saat jam tangan tidak terkunci, dan membuka tafs di jam tangan.

DATA ANDA
taf tidak pernah melihat kata sandi atau token Anda. Persetujuan ditandatangani dengan kunci yang disimpan di perangkat keras aman ponsel Anda. “Bekukan” menghentikan satu taf, atau semuanya, dengan sekali ketuk. Tanpa iklan, tanpa pelacak. Hapus akun Anda di aplikasi, di bagian “Akun”, atau lihat kiff.dev/id/tafs/privacy#rights.

PAKET LANGGANAN
Solo, dengan 500 kredit per bulan, dan paket kredit yang tidak pernah kedaluwarsa, keduanya dibeli di aplikasi melalui Google Play. Setiap kali taf berjalan, ia memakai kredit untuk AI yang digunakannya. Pemeriksaan senyap, saat tidak ada yang baru, tidak dikenai biaya. Coach sudah termasuk: cukup untuk menyiapkan sekitar 4 pekerjaan baru per bulan. Setelah itu, bantuan Coach memakai kredit Anda. Tidak ada uji coba gratis. Paket langganan dan harga: kiff.dev/tafs

Ketentuan tafs: https://kiff.dev/id/tafs/terms
Privasi: https://kiff.dev/id/tafs/privacy
```

### Georgian (ka) · Google Play `ka-GE`

**Title** (30/30): tafs: AI აგენტები ბიზნესისთვის

**Short description** (80/80): გადაეცით თანხის დაბრუნება, ინვოისები და ლიდები AI აგენტებს. კონტროლი თქვენთანაა.

**Full description** (3301/4000):

```
ისინი taf-ობენ. თქვენ kiff-ობთ.
გაავტომატეთ თქვენი ბიზნესი კონტროლის დაკარგვის გარეშე.

ყოველდღე ერთი და იგივე საქმეები გროვდება. ღამით დატოვებული თანხის დაბრუნება შეიძლება ჩარჯბექად (გადახდის გასაჩივრებად) იქცეს, საკომისიოთი, რომელიც შეიძლება გადაიხადოთ მაშინაც კი, თუ მოიგებთ. დაგვიანებით გადამხდელები კვლავ აგვიანებენ. ლიდი, რომელიც ერთ დღეს ელოდება, სხვაგან ყიდულობს.

tafs-ით ამ საქმეებს სხვას გადასცემთ. უთხარით Coach-ს საქმე საკუთარი სიტყვებით, ან აირჩიეთ მზა საქმე. Coach, AI ასისტენტი tafs-ში, აკავშირებს თქვენს აპებს და ქმნის taf-ს: AI აგენტს, ანუ AI თანაგუნდელს, რომელიც ამ საქმეს ყოველდღე აკეთებს, რათა თქვენ დრო იმ საქმეს დაუთმოთ, რომელიც ნამდვილად გსიამოვნებთ.

რატომ შეგიძლიათ მიენდოთ
ყოველი taf მუშაობს Card-ის ფარგლებში, რომელსაც თქვენ ხელს აწერთ: რას აკეთებს დამოუკიდებლად, რას გეკითხებათ ჯერ და რას არასოდეს აკეთებს. ყოველ მოქმედებას მის Card-თან ამოწმებს KIFF, AI-ის გარეთ, სანამ ის თქვენს აპებს მიაღწევს. ვერც ერთი ელფოსტის ხრიკი ან ეშმაკური მოთხოვნა (prompt) ვერ გაიყვანს მას თქვენს ლიმიტებს მიღმა. ყველაფერი დიდი ელოდება თქვენს თანხმობას ტელეფონზე, თითის ანაბეჭდით ან სახით. პასუხის არქონა ნიშნავს უარს.

საქმეები, რომლებიც დღესვე შეგიძლიათ გადასცეთ
• არცერთი დაბრუნება არ ელოდება ღამით: პასუხობს თანხის დაბრუნების მოთხოვნებს მხარდაჭერის რიგიდან და აბრუნებს თანხას Card-ის ფარგლებში, მაგალითად თითოზე 150 €-მდე და დღეში 2 000 €-მდე.
• მიიღეთ გადახდა დევნის გარეშე: განრიგით შეახსენებს მომხმარებლებს ვადაგადაცილებულ ინვოისებს და თანხას არ გადარიცხავს.
• ნუღარ დაკარგავთ ლიდს ნელი პასუხის გამო: ფორმის ყოველ ახალ შევსებას გარიგებად აქცევს და პირველ პასუხს ერთი საათის განმავლობაში აგზავნის.
• უთხარით მომხმარებლებს, სანამ იკითხავენ: აფრთხილებს მათ, როცა ამანათი გვიანდება. ხელახალი გაგზავნა თქვენს თანხმობას ელოდება.
მეტი მზად მოდის: ჯავშნები, ქვითრები და იმ მომხმარებლების შენარჩუნება, რომლებიც აუქმებენ. ყველა ლიმიტის შეცვლა თქვენზეა.

რას ხედავთ
• გელოდებათ: რა ელოდება თქვენს თანხმობას.
• ჩანაწერი: ყველაფერი, რაც თქვენმა taf-ებმა გააკეთეს, ახლიდან ძველისკენ, ქვითრით ყოველი მოქმედებისთვის, რომელიც შესრულდა.
• ჩატი: ჰკითხეთ taf-ს, რა გააკეთა, ან უთხარით, რა გააკეთოს სხვაგვარად, და უყურეთ მის მუშაობას მიმდინარეობისას.
• თქვენ წყვეტთ, რა მოხდა სინამდვილეში: როცა აპი ვერ ადასტურებს, რომ გადახდა შესრულდა, tafs გეკითხებათ „მოხდა ეს?“ ვარაუდით არაფერი ითვლება შესრულებულად.
• Wear OS საათზე tafs-ის ფილა აჩვენებს, რამდენი დაკავებული ზარი გელოდებათ, სანამ საათი განბლოკილია, და ხსნის tafs-ს საათზე.

თქვენი მონაცემები
taf ვერასოდეს ხედავს თქვენს პაროლებს ან ტოკენებს. დამტკიცებებს ხელს აწერს გასაღები, რომელიც თქვენი ტელეფონის დაცულ აპარატურაში ინახება. „გააჩერეთ“ ერთი შეხებით აჩერებს ერთ taf-ს ან ყველას. არც რეკლამა, არც ტრეკერები. წაშალეთ ანგარიში აპში, განყოფილებაში „ანგარიში“, ან იხილეთ kiff.dev/ka/tafs/privacy#rights.

გეგმები
Solo, თვეში 500 კრედიტით, და კრედიტების პაკეტები, რომლებსაც ვადა არასოდეს გასდით, ორივე იყიდება აპში Google Play-ის მეშვეობით. taf-ის ყოველი გაშვება ხარჯავს კრედიტებს იმ AI-სთვის, რომელიც გამოიყენა. მშვიდი შემოწმება, როცა ახალი არაფერია, არაფერი ღირს. Coach შედის: საკმარისია თვეში დაახლოებით 4 ახალი საქმის მოსაწყობად. ამის შემდეგ Coach-ის დახმარება თქვენს კრედიტებს იყენებს. უფასო საცდელი პერიოდი არ არის. გეგმები და ფასები: kiff.dev/tafs

tafs-ის პირობები: https://kiff.dev/ka/tafs/terms
კონფიდენციალურობა: https://kiff.dev/ka/tafs/privacy
```

### Khmer (km) · Google Play `km-KH`

**Title** (28/30): tafs: ភ្នាក់ងារ AI អាជីវកម្ម

**Short description** (79/80): ប្រគល់ការសងប្រាក់វិញ វិក្កយបត្រ និងអតិថិជនថ្មីឱ្យភ្នាក់ងារ AI។ អ្នកនៅគ្រប់គ្រង។

**Full description** (3138/4000):

```
ពួកគេ taf។ អ្នក kiff។
ធ្វើស្វ័យប្រវត្តិកម្មអាជីវកម្មរបស់អ្នក ដោយមិនបាត់បង់ការគ្រប់គ្រង។

ការងារដដែលៗកកកុញរៀងរាល់ថ្ងៃ។ ការសងប្រាក់វិញដែលទុកចោលពេញមួយយប់ អាចក្លាយជាការតវ៉ាការទូទាត់ (chargeback) ដែលមានថ្លៃសេវាដែលអ្នកប្រហែលជាត្រូវបង់ ទោះបីអ្នកឈ្នះក៏ដោយ។ អ្នកបង់យឺតនៅតែបង់យឺត។ អតិថិជនសក្តានុពលដែលរង់ចាំមួយថ្ងៃ ទិញនៅកន្លែងផ្សេង។

ជាមួយ tafs អ្នកប្រគល់ការងារទាំងនោះឱ្យគេធ្វើ។ ប្រាប់ Coach អំពីការងារតាមពាក្យរបស់អ្នកផ្ទាល់ ឬជ្រើសរើសការងារដែលរៀបចំរួចស្រាប់។ Coach ដែលជាជំនួយការ AI នៅក្នុង tafs ភ្ជាប់កម្មវិធីរបស់អ្នក ហើយបង្កើត taf៖ ភ្នាក់ងារ AI ឬមិត្តរួមក្រុម AI ដែលធ្វើការងារនោះរៀងរាល់ថ្ងៃ ដូច្នេះអ្នកចំណាយពេលលើការងារដែលអ្នកពិតជាចូលចិត្ត។

ហេតុអ្វីអ្នកអាចទុកចិត្តវា
taf នីមួយៗធ្វើការក្នុងដែនកំណត់នៃ Card ដែលអ្នកចុះហត្ថលេខា៖ អ្វីដែលវាធ្វើដោយខ្លួនឯង អ្វីដែលវាសួរអ្នកជាមុន និងអ្វីដែលវាមិនដែលធ្វើ។ សកម្មភាពនីមួយៗត្រូវបាន KIFF ពិនិត្យធៀបនឹង Card របស់វា នៅខាងក្រៅ AI មុនពេលវាទៅដល់កម្មវិធីរបស់អ្នក។ គ្មានល្បិចអ៊ីមែល ឬ prompt ឆ្លាតវៃណាមួយ អាចរុញវាឱ្យហួសដែនកំណត់របស់អ្នកបានទេ។ អ្វីៗធំៗរង់ចាំការយល់ព្រមរបស់អ្នកនៅលើទូរសព្ទ ដោយស្នាមម្រាមដៃ ឬមុខរបស់អ្នក។ គ្មានចម្លើយ មានន័យថាទេ។

ការងារដែលអ្នកអាចប្រគល់ឱ្យនៅថ្ងៃនេះ
• គ្មានការសងប្រាក់វិញណារង់ចាំពេញមួយយប់ទេ៖ ឆ្លើយតបសំណើសុំសងប្រាក់វិញពីជួរគាំទ្រ ហើយសងប្រាក់វិញក្នុងដែនកំណត់នៃ Card ឧទាហរណ៍ រហូតដល់ 150€ ក្នុងមួយលើក និង 2,000€ ក្នុងមួយថ្ងៃ។
• ទទួលបានការទូទាត់ដោយមិនចាំបាច់ដេញតាម៖ រំលឹកអតិថិជនអំពីវិក្កយបត្រហួសកាលកំណត់តាមកាលវិភាគ ហើយមិនផ្ទេរប្រាក់ណាមួយឡើយ។
• កុំបាត់បង់អតិថិជនសក្តានុពលដោយសារការឆ្លើយតបយឺត៖ បំប្លែងការបំពេញទម្រង់ថ្មីនីមួយៗទៅជាកិច្ចព្រមព្រៀង ហើយផ្ញើការឆ្លើយតបដំបូងក្នុងរយៈពេលមួយម៉ោង។
• ប្រាប់អតិថិជនមុនពេលពួកគេសួរ៖ ជូនដំណឹងពួកគេនៅពេលកញ្ចប់ឥវ៉ាន់មកយឺត។ ការផ្ញើឡើងវិញរង់ចាំការយល់ព្រមរបស់អ្នក។
ការងារច្រើនទៀតមកដល់រួចរាល់៖ ការកក់ បង្កាន់ដៃ និងការរក្សាអតិថិជនដែលលុបចោល។ ដែនកំណត់នីមួយៗ អ្នកអាចផ្លាស់ប្តូរបាន។

អ្វីដែលអ្នកឃើញ
• ត្រូវការអ្នក៖ អ្វីដែលកំពុងរង់ចាំការយល់ព្រមរបស់អ្នក។
• កំណត់ត្រា៖ អ្វីៗទាំងអស់ដែល taf របស់អ្នកបានធ្វើ ថ្មីបំផុតមុនគេ ជាមួយបង្កាន់ដៃសម្រាប់សកម្មភាពនីមួយៗដែលបានសម្រេច។
• ការសន្ទនា៖ សួរ taf ថាវាបានធ្វើអ្វី ឬប្រាប់វាឱ្យធ្វើអ្វីខុសពីមុន ហើយមើលការងាររបស់វានៅពេលវាកំពុងធ្វើ។
• អ្នកសម្រេចថាអ្វីពិតជាបានកើតឡើង៖ នៅពេលកម្មវិធីមិនអាចបញ្ជាក់ថាការទូទាត់បានសម្រេច tafs សួរអ្នកថា “តើរឿងនេះបានកើតឡើងឬ?” គ្មានអ្វីត្រូវបានរាប់ថាបានធ្វើរួចដោយការទាយទេ។
• នៅលើនាឡិកា Wear OS ប្រអប់ tafs បង្ហាញចំនួនការហៅដែលផ្អាកទុកដែលត្រូវការអ្នក ខណៈពេលនាឡិកាត្រូវបានដោះសោ ហើយបើក tafs នៅលើនាឡិកា។

ទិន្នន័យរបស់អ្នក
taf មិនដែលឃើញពាក្យសម្ងាត់ ឬ token របស់អ្នកឡើយ។ ការអនុម័តត្រូវបានចុះហត្ថលេខាដោយសោដែលរក្សាទុកក្នុងផ្នែករឹងសុវត្ថិភាពនៃទូរសព្ទរបស់អ្នក។ “បញ្ឈប់” បញ្ឈប់ taf មួយ ឬទាំងអស់ ដោយចុចតែម្តង។ គ្មានការផ្សាយពាណិជ្ជកម្ម គ្មានកម្មវិធីតាមដាន។ លុបគណនីរបស់អ្នកនៅក្នុងកម្មវិធី នៅក្រោម “គណនី” ឬមើល kiff.dev/km/tafs/privacy#rights។

គម្រោង
Solo ជាមួយ 500 ក្រេឌីតក្នុងមួយខែ និងកញ្ចប់ក្រេឌីតដែលមិនផុតកំណត់ ទាំងពីរទិញក្នុងកម្មវិធីតាមរយៈ Google Play។ ដំណើរការនីមួយៗរបស់ taf ប្រើក្រេឌីតសម្រាប់ AI ដែលវាបានប្រើ។ ការពិនិត្យស្ងាត់ៗ នៅពេលគ្មានអ្វីថ្មី មិនគិតថ្លៃទេ។ Coach រួមបញ្ចូលស្រាប់៖ គ្រប់គ្រាន់សម្រាប់រៀបចំការងារថ្មីប្រហែល 4 ក្នុងមួយខែ។ លើសពីនោះ ជំនួយរបស់ Coach ប្រើក្រេឌីតរបស់អ្នក។ គ្មានការសាកល្បងឥតគិតថ្លៃទេ។ គម្រោង និងតម្លៃ៖ kiff.dev/tafs

លក្ខខណ្ឌ tafs៖ https://kiff.dev/km/tafs/terms
ឯកជនភាព៖ https://kiff.dev/km/tafs/privacy
```

### Lao (lo) · Google Play `lo-LA`

**Title** (28/30): tafs: ຕົວແທນ AI ສຳລັບທຸລະກິດ

**Short description** (68/80): ມອບວຽກຄືນເງິນ, ໃບແຈ້ງໜີ້ ແລະ ລີດ ໃຫ້ຕົວແທນ AI. ທ່ານຍັງເປັນຜູ້ຄວບຄຸມ.

**Full description** (2802/4000):

```
tafs ເຮັດວຽກ ທ່ານສະບາຍ.
ເຮັດໃຫ້ທຸລະກິດຂອງທ່ານເປັນອັດຕະໂນມັດ ໂດຍບໍ່ຕ້ອງສະລະການຄວບຄຸມ.

ທຸກໆມື້ ວຽກເກົ່າໆກໍກອງພູນ. ການຄືນເງິນທີ່ປະໄວ້ຂ້າມຄືນ ອາດກາຍເປັນ chargeback ພ້ອມຄ່າທຳນຽມທີ່ທ່ານອາດຕ້ອງຈ່າຍ ເຖິງວ່າທ່ານຈະຊະນະກໍຕາມ. ຜູ້ທີ່ຈ່າຍຊ້າ ກໍຍັງຈ່າຍຊ້າ. ລີດທີ່ລໍຖ້າໜຶ່ງມື້ ຈະໄປຊື້ບ່ອນອື່ນ.

ດ້ວຍ tafs ທ່ານມອບວຽກເຫຼົ່ານັ້ນອອກໄປໄດ້. ບອກວຽກໃຫ້ Coach ດ້ວຍຄຳເວົ້າຂອງທ່ານເອງ ຫຼື ເລືອກວຽກທີ່ກຽມໄວ້ແລ້ວ. Coach ຜູ້ຊ່ວຍ AI ໃນ tafs ຈະເຊື່ອມຕໍ່ແອັບຂອງທ່ານ ແລະ ສ້າງ taf: ຕົວແທນ AI ຫຼື ເພື່ອນຮ່ວມທີມ AI ທີ່ເຮັດວຽກນັ້ນທຸກມື້ ເພື່ອໃຫ້ທ່ານໃຊ້ເວລາກັບວຽກທີ່ທ່ານມັກແທ້ໆ.

ເປັນຫຍັງທ່ານຈຶ່ງປ່ອຍໃຫ້ມັນເຮັດໄດ້
taf ທຸກຕົວເຮັດວຽກພາຍໃນ Card ທີ່ທ່ານລົງນາມ: ສິ່ງທີ່ມັນເຮັດເອງ, ສິ່ງທີ່ມັນຖາມທ່ານກ່ອນ ແລະ ສິ່ງທີ່ມັນບໍ່ເຄີຍເຮັດ. ທຸກການກະທຳຈະຖືກ KIFF ກວດສອບກັບ Card ຂອງມັນ ຢູ່ນອກ AI ກ່ອນຈະໄປເຖິງແອັບຂອງທ່ານ. ບໍ່ມີກົນອຸບາຍທາງອີເມວ ຫຼື ພຣອມທີ່ສະຫຼາດໃດໆ ສາມາດດັນມັນໃຫ້ເກີນຂີດຈຳກັດຂອງທ່ານໄດ້. ສິ່ງໃຫຍ່ທຸກຢ່າງຈະລໍຖ້າການຕອບຕົກລົງຂອງທ່ານໃນໂທລະສັບ ດ້ວຍລາຍນິ້ວມື ຫຼື ໃບໜ້າຂອງທ່ານ. ບໍ່ຕອບ ໝາຍເຖິງບໍ່.

ວຽກທີ່ທ່ານມອບໄດ້ຕັ້ງແຕ່ມື້ນີ້
• ບໍ່ມີການຄືນເງິນທີ່ຕ້ອງລໍຂ້າມຄືນ: ຕອບຄຳຮ້ອງຂໍຄືນເງິນຈາກຄິວຊ່ວຍເຫຼືອ ແລະ ຄືນເງິນພາຍໃນ Card ເຊັ່ນ ສູງສຸດ €150 ຕໍ່ລາຍການ ແລະ €2,000 ຕໍ່ມື້.
• ໄດ້ຮັບເງິນໂດຍບໍ່ຕ້ອງຕາມທວງ: ເຕືອນລູກຄ້າກ່ຽວກັບໃບແຈ້ງໜີ້ທີ່ເກີນກຳນົດຕາມຕາຕະລາງ ແລະ ບໍ່ເຄື່ອນຍ້າຍເງິນໃດໆ.
• ບໍ່ເສຍລີດເພາະຕອບຊ້າ: ປ່ຽນແບບຟອມໃໝ່ແຕ່ລະອັນໃຫ້ເປັນດີລ ແລະ ສົ່ງຄຳຕອບທຳອິດພາຍໃນໜຶ່ງຊົ່ວໂມງ.
• ແຈ້ງລູກຄ້າກ່ອນເຂົາຖາມ: ເຕືອນເຂົາເມື່ອພັດສະດຸມາຊ້າ. ການສົ່ງໃໝ່ຈະລໍຖ້າການຕອບຕົກລົງຂອງທ່ານ.
ຍັງມີວຽກອື່ນກຽມໄວ້ອີກ: ການຈອງ, ໃບຮັບເງິນ ແລະ ການຮັກສາລູກຄ້າທີ່ຍົກເລີກ. ຂີດຈຳກັດທຸກຢ່າງ ທ່ານປ່ຽນໄດ້ເອງ.

ສິ່ງທີ່ທ່ານເຫັນ
• ຕ້ອງການທ່ານ: ສິ່ງທີ່ລໍຖ້າການຕອບຕົກລົງຂອງທ່ານ.
• ບັນທຶກ: ທຸກຢ່າງທີ່ tafs ຂອງທ່ານເຮັດ ໃໝ່ສຸດກ່ອນ ພ້ອມໃບຮັບເງິນສຳລັບທຸກການກະທຳທີ່ສຳເລັດ.
• ສົນທະນາ: ຖາມ taf ວ່າມັນເຮັດຫຍັງໄປ ຫຼື ບອກໃຫ້ມັນເຮັດແຕກຕ່າງອອກໄປ ແລະ ເບິ່ງວຽກຂອງມັນໃນຂະນະທີ່ດຳເນີນຢູ່.
• ທ່ານຕັດສິນວ່າເກີດຫຍັງຂຶ້ນແທ້: ເມື່ອແອັບຢືນຢັນບໍ່ໄດ້ວ່າການຈ່າຍເງິນສຳເລັດແລ້ວ tafs ຈະຖາມທ່ານວ່າ “ສິ່ງນີ້ເກີດຂຶ້ນບໍ?” ບໍ່ມີຫຍັງຖືກນັບວ່າສຳເລັດຈາກການເດົາ.
• ໃນໂມງ Wear OS ໄທລ໌ຂອງ tafs ຈະສະແດງຈຳນວນການໂທທີ່ພັກໄວ້ທີ່ຕ້ອງການທ່ານ ໃນຂະນະທີ່ໂມງປົດລັອກຢູ່ ແລະ ເປີດ tafs ໃນໂມງ.

ຂໍ້ມູນຂອງທ່ານ
taf ບໍ່ເຄີຍເຫັນລະຫັດຜ່ານ ຫຼື ໂທເຄັນຂອງທ່ານ. ການອະນຸມັດຖືກລົງນາມດ້ວຍກະແຈທີ່ເກັບໄວ້ໃນຮາດແວທີ່ປອດໄພຂອງໂທລະສັບທ່ານ. “ຢຸດ” ຈະຢຸດ taf ໜຶ່ງຕົວ ຫຼື ທັງໝົດ ດ້ວຍການແຕະຄັ້ງດຽວ. ບໍ່ມີໂຄສະນາ ບໍ່ມີຕົວຕິດຕາມ. ລຶບບັນຊີຂອງທ່ານໃນແອັບ ທີ່ “ບັນຊີ” ຫຼື ເບິ່ງ kiff.dev/lo/tafs/privacy#rights.

ແພັກເກດ
Solo ພ້ອມ 500 ເຄຣດິດຕໍ່ເດືອນ ແລະ ແພັກເຄຣດິດທີ່ບໍ່ມີວັນໝົດອາຍຸ ທັງສອງຢ່າງຊື້ໃນແອັບຜ່ານ Google Play. ການເຮັດວຽກແຕ່ລະຮອບຂອງ taf ຈະໃຊ້ເຄຣດິດຕາມ AI ທີ່ມັນໃຊ້. ການກວດແບບງຽບໆ ເມື່ອບໍ່ມີຫຍັງໃໝ່ ບໍ່ມີຄ່າໃຊ້ຈ່າຍ. ລວມ Coach ໄວ້ແລ້ວ: ພຽງພໍສຳລັບຕັ້ງຄ່າວຽກໃໝ່ປະມານ 4 ວຽກຕໍ່ເດືອນ. ຫຼາຍກວ່ານັ້ນ ການຊ່ວຍເຫຼືອຂອງ Coach ຈະໃຊ້ເຄຣດິດຂອງທ່ານ. ບໍ່ມີໄລຍະທົດລອງໃຊ້ຟຣີ. ແພັກເກດ ແລະ ລາຄາ: kiff.dev/tafs

ເງື່ອນໄຂຂອງ tafs: https://kiff.dev/lo/tafs/terms
ຄວາມເປັນສ່ວນຕົວ: https://kiff.dev/lo/tafs/privacy
```

### Lithuanian (lt) · Google Play `lt`

**Title** (24/30): tafs: DI agentai verslui

**Short description** (75/80): Perduokite grąžinimus, sąskaitas ir užklausas DI agentams. Kontrolė – jūsų.

**Full description** (3247/4000):

```
Jie tafina. Jūs kiffinate.
Automatizuokite savo verslą neprarasdami kontrolės.

Kasdien kaupiasi tie patys darbai. Per naktį neatliktas pinigų grąžinimas gali virsti mokėjimo užginčijimu su mokesčiu, kurį gali tekti sumokėti net laimėjus. Vėluojantys mokėtojai ir toliau vėluoja. Potencialus klientas, laukęs dieną, perka kitur.

Su tafs šiuos darbus perduodate. Apibūdinkite darbą Coach savais žodžiais arba pasirinkite paruoštą. Coach, tafs DI asistentas, prijungia jūsų programėles ir sukuria taf: DI agentą, arba DI komandos narį, kuris tą darbą atlieka kasdien, kad savo laiką skirtumėte darbui, kuris jums iš tiesų patinka.

KODĖL GALITE TAI PATIKĖTI
Kiekvienas taf veikia pagal Card, kurią pasirašote jūs: ką jis daro pats, ko pirma klausia jūsų ir ko niekada nedaro. Kiekvieną veiksmą pagal jo Card patikrina KIFF, už DI ribų, prieš veiksmui pasiekiant jūsų programėles. Joks el. laiško triukas ar gudrus raginimas negali jo išstumti už jūsų ribų. Visa, kas didelė, laukia jūsų „taip“ telefone, patvirtinto piršto atspaudu ar veidu. Jei neatsakote, tai reiškia „ne“.

DARBAI, KURIUOS GALITE PERDUOTI JAU ŠIANDIEN
• Joks grąžinimas nelaukia iki ryto: atsako į grąžinimo užklausas iš palaikymo eilės ir grąžina pinigus neperžengdamas Card ribų, pavyzdžiui, iki 150 € kiekvienas ir iki 2 000 € per dieną.
• Gaukite apmokėjimą nesivaikydami: pagal grafiką primena klientams apie pradelstas sąskaitas ir nejudina pinigų.
• Nepraraskite potencialaus kliento dėl lėto atsakymo: kiekvieną naują formos užpildymą paverčia sandoriu ir per valandą išsiunčia pirmą atsakymą.
• Praneškite klientams anksčiau, nei jie paklaus: įspėja, kai siunta vėluoja. Pakartotinis išsiuntimas laukia jūsų „taip“.
Daugiau – jau paruošta: rezervacijos, kvitai ir atsisakančių klientų išlaikymas. Kiekvieną ribą galite keisti patys.

KĄ MATOTE
• Laukia jūsų: kas laukia jūsų „taip“.
• Žurnalas: viskas, ką padarė jūsų taf, naujausi viršuje, su kvitu kiekvienam įvykdytam veiksmui.
• Pokalbis: paklauskite taf, ką jis padarė, arba pasakykite, ką daryti kitaip, ir stebėkite jo darbą realiu laiku.
• Jūs sprendžiate, kas iš tiesų įvyko: kai programėlė negali patvirtinti, kad mokėjimas praėjo, tafs jūsų klausia „Ar tai įvyko?“ Niekas nelaikoma atlikta spėjant.
• Wear OS laikrodyje tafs plytelė rodo, kiek sulaikytų iškvietimų laukia jūsų, kol laikrodis atrakintas, ir atidaro tafs laikrodyje.

JŪSŲ DUOMENYS
taf niekada nemato jūsų slaptažodžių ar prieigos raktų. Patvirtinimai pasirašomi raktu, laikomu saugioje jūsų telefono aparatinėje įrangoje. „Sustabdyti“ vienu palietimu sustabdo vieną taf arba visus. Jokių reklamų, jokių sekiklių. Ištrinkite paskyrą programėlėje, skiltyje Paskyra, arba žr. kiff.dev/lt/tafs/privacy#rights.

PLANAI
Solo su 500 kreditų per mėnesį ir niekada nebegaliojantys kreditų paketai – abu perkami programėlėje per Google Play. Kiekvienas taf vykdymas naudoja kreditus už jo panaudotą DI. Tylus patikrinimas, kai nėra nieko naujo, nieko nekainuoja. Coach įskaičiuotas: pakanka nustatyti maždaug 4 naujus darbus per mėnesį. Viršijus šią ribą, Coach pagalba naudoja jūsų kreditus. Nemokamo bandomojo laikotarpio nėra. Planai ir kainos: kiff.dev/tafs

tafs sąlygos: https://kiff.dev/lt/tafs/terms
Privatumas: https://kiff.dev/lt/tafs/privacy
```

### Latvian (lv) · Google Play `lv`

**Title** (24/30): tafs: MI aģenti biznesam

**Short description** (76/80): Nodod atmaksas, rēķinus un potenciālos klientus MI aģentiem. Kontrole – tev.

**Full description** (3002/4000):

```
Viņi tafo. Tu kiffo.
Automatizē savu biznesu, nezaudējot kontroli.

Katru dienu krājas tie paši darbi. Pa nakti atstāta atmaksa var pārvērsties par maksājuma apstrīdēšanu ar maksu, kas tev var būt jāmaksā pat tad, ja uzvari. Kavētāji turpina kavēt. Potenciālais klients, kurš gaida dienu, iepērkas citur.

Ar tafs tu šos darbus nodod. Pastāsti Coach par darbu saviem vārdiem vai izvēlies gatavu. Coach, tafs MI asistents, pievieno tavas lietotnes un izveido taf: MI aģentu jeb MI komandas biedru, kas šo darbu dara katru dienu, lai tu savu laiku veltītu darbam, kas tev patiešām patīk.

KĀPĒC TU VARI TO UZTICĒT
Katrs taf strādā Card robežās, ko tu paraksti: ko tas dara pats, ko vispirms jautā tev un ko nekad nedara. KIFF pārbauda katru darbību pret tā Card ārpus MI, pirms tā sasniedz tavas lietotnes. Neviens e-pasta triks vai gudra uzvedne nevar to aizstumt pāri tavām robežām. Viss lielais gaida tavu „jā” tālrunī, ar pirkstu nospiedumu vai seju. Nav atbildes — nozīmē nē.

DARBI, KO VARI NODOT JAU ŠODIEN
• Neviena atmaksa negaida līdz rītam: atbild uz atmaksas pieprasījumiem no atbalsta rindas un veic atmaksas Card robežās, piemēram, līdz 150 € katra un 2000 € dienā.
• Saņem samaksu bez dzenāšanās: pēc grafika atgādina klientiem par kavētiem rēķiniem un nepārvieto naudu.
• Nekad nezaudē potenciālo klientu lēnas atbildes dēļ: katru jaunu formas ierakstu pārvērš darījumā un stundas laikā nosūta pirmo atbildi.
• Informē klientus, pirms viņi jautā: brīdina, kad sūtījums kavējas. Atkārtota nosūtīšana gaida tavu „jā”.
Vēl ir gatavi: rezervācijas, čeki un aizejošu klientu noturēšana. Katru limitu vari mainīt pats.

KO TU REDZI
• Gaida tevi: kas gaida tavu „jā”.
• Žurnāls: viss, ko tavi taf izdarīja, jaunākais augšā, ar čeku par katru darbību, kas izgāja cauri.
• Saruna: pajautā taf, ko tas izdarīja, vai pasaki, ko darīt citādi, un vēro tā darbu reāllaikā.
• Tu izlem, kas patiesībā notika: kad lietotne nevar apstiprināt, ka maksājums izgāja cauri, tafs tev jautā „Vai tas notika?” Nekas netiek uzskatīts par izdarītu, minot.
• Wear OS pulkstenī tafs elements rāda, cik aizturētu izsaukumu gaida tevi, kamēr pulkstenis ir atbloķēts, un atver tafs pulkstenī.

TAVI DATI
taf nekad neredz tavas paroles vai marķierus. Apstiprinājumi tiek parakstīti ar atslēgu, kas glabājas tava tālruņa drošajā aparatūrā. „Apturēt” ar vienu pieskārienu aptur vienu taf vai visus. Bez reklāmām, bez izsekotājiem. Dzēs savu kontu lietotnē sadaļā Konts vai skati kiff.dev/lv/tafs/privacy#rights.

PLĀNI
Solo ar 500 kredītiem mēnesī un kredītu paketes, kuru derīgums nekad nebeidzas; abus pērk lietotnē, izmantojot Google Play. Katra taf palaišana izmanto kredītus par tā izmantoto MI. Klusa pārbaude, kad nekā jauna nav, neko nemaksā. Coach ir iekļauts: pietiek, lai iestatītu aptuveni 4 jaunus darbus mēnesī. Pēc tam Coach palīdzība izmanto tavus kredītus. Bezmaksas izmēģinājuma nav. Plāni un cenas: kiff.dev/tafs

tafs noteikumi: https://kiff.dev/lv/tafs/terms
Privātums: https://kiff.dev/lv/tafs/privacy
```

### Macedonian (mk) · Google Play `mk-MK`

**Title** (25/30): tafs: AI агенти за бизнис

**Short description** (77/80): Препушти ги повратите, фактурите и лидовите на AI агенти. Контролата е твоја.

**Full description** (3307/4000):

```
tafs работат. Ти уживаш.
Автоматизирај го својот бизнис без да се откажеш од контролата.

Секој ден се трупаат истите задачи. Поврат на пари оставен преку ноќ може да се претвори во оспорување на трансакција (chargeback), со провизија што можеби ќе ја платиш дури и ако победиш. Кој доцни со плаќање, продолжува да доцни. Потенцијален клиент што чека еден ден купува на друго место.

Со tafs ги препушташ тие задачи. Опиши ја задачата со свои зборови во Coach или избери готова. Coach, AI асистентот во tafs, ги поврзува твоите апликации и гради taf: AI агент, или AI соработник, што ја работи таа задача секој ден, за да го трошиш времето на работата што навистина ти е драга.

ЗОШТО МОЖЕШ ДА МУ ЈА ПРЕПУШТИШ РАБОТАТА
Секој taf работи во рамките на Card со твој потпис: што прави сам, што прво те прашува и што никогаш не прави. KIFF ја проверува секоја акција според Card, надвор од AI, пред таа да стигне до твоите апликации. Ниту трик во е-пошта ниту лукав prompt не може да го турне преку твоите ограничувања. Сè што е големо чека на твоето да на телефонот, со отпечаток од прст или лице. Ако не одговориш, одговорот е не.

ЗАДАЧИ ШТО МОЖЕШ ДА ГИ ПРЕПУШТИШ УШТЕ ДЕНЕС
• Ниту еден поврат не чека преку ноќ: одговара на барањата за поврат од редот за поддршка и враќа пари во рамките на Card, на пример до 150 € по поврат и 2.000 € дневно.
• Наплати без бркање: според распоред ги потсетува клиентите на доспеани неплатени фактури и не поместува пари.
• Не губи потенцијален клиент поради бавен одговор: секој нов внес во формулар го претвора во продажна можност и испраќа прв одговор во рок од еден час.
• Извести ги клиентите пред да прашаат: ги предупредува кога пратката доцни. Повторните испраќања чекаат на твоето да.
Готови се и други: резервации, признаници и задржување клиенти што откажуваат. Секое ограничување можеш да го смениш.

ШТО ГЛЕДАШ
• Те чека: што чека на твоето да.
• Запис: сè што направиле твоите tafови, од најновото, со признаница за секоја акција што поминала.
• Разговор: прашај taf што направил или кажи му што да прави поинаку и следи ја неговата работа додека трае.
• Ти одлучуваш што навистина се случило: кога апликацијата не може да потврди дека плаќањето поминало, tafs те прашува „Дали се случи ова?“ Ништо не се смета за завршено врз основа на претпоставка.
• На часовник со Wear OS, плочката tafs покажува колку задржани барања те чекаат додека часовникот е отклучен и го отвора tafs на часовникот.

ТВОИТЕ ПОДАТОЦИ
Ниту еден taf никогаш не ги гледа твоите лозинки или токени. Одобрувањата се потпишуваат со клуч што се чува во безбедниот хардвер на твојот телефон. Копчето Запри со еден допир запира еден taf или сите. Без реклами, без следачи. Избриши ја сметката во апликацијата, во Сметка, или види kiff.dev/mk/tafs/privacy#rights.

ПЛАНОВИ
Solo, со 500 кредити месечно, и пакети кредити што никогаш не истекуваат, и двете се купуваат во апликацијата преку Google Play. Секое извршување на taf троши кредити за AI што го користел. Тивка проверка, кога нема ништо ново, не чини ништо. Coach е вклучен: доволно за поставување околу 4 нови задачи месечно. Над тоа, Coach за својата помош троши од твоите кредити. Нема бесплатен пробен период. Планови и цени: kiff.dev/tafs

Услови на tafs: https://kiff.dev/mk/tafs/terms
Приватност: https://kiff.dev/mk/tafs/privacy
```

### Mongolian (mn) · Google Play `mn-MN`

**Title** (27/30): tafs: Бизнесийн AI агентууд

**Short description** (76/80): Буцаан олголт, нэхэмжлэх, харилцагчаа AI агентуудад даатгаарай. Хяналт танд.

**Full description** (3262/4000):

```
Тэд taf хийнэ. Та kiff хийнэ.
Бизнесээ хяналтаа алдалгүйгээр автоматжуулаарай.

Өдөр бүр ижил ажлууд хуримтлагддаг. Шөнөжин хүлээлгэсэн буцаан олголт төлбөрийн маргаан (chargeback) болж хувирч болох бөгөөд ялсан ч гэсэн хураамж төлөх магадлалтай. Хоцордог төлөгчид хоцорсоор байдаг. Нэг өдөр хүлээсэн боломжит харилцагч өөр газраас худалдан авдаг.

tafs-ээр та эдгээр ажлыг шилжүүлнэ. Coach-д ажлаа өөрийн үгээр хэлээрэй, эсвэл бэлэн ажлаас сонгоорой. tafs доторх AI туслах Coach таны аппуудыг холбож, taf бүтээнэ: тэр ажлыг өдөр бүр хийдэг AI агент буюу AI багийн гишүүн, ингэснээр та цагаа үнэхээр дуртай ажилдаа зарцуулна.

ЯАГААД ҮҮНД ДААТГАЖ БОЛОХ ВЭ
taf бүр таны гарын үсэг зурсан Card-ын хүрээнд ажилладаг: юуг өөрөө хийх, юуг эхлээд танаас асуух, юуг хэзээ ч хийхгүй байх. Үйлдэл бүрийг таны аппуудад хүрэхээс өмнө AI-аас гадна KIFF түүний Card-тай тулган шалгадаг. Ямар ч имэйлийн заль, ухаалаг prompt үүнийг таны хязгаараас хэтрүүлж чадахгүй. Том бүх зүйл таны утсан дээр хурууны хээ эсвэл царайгаар өгөх “тийм” гэсэн хариуг хүлээнэ. Хариу өгөхгүй бол “үгүй” гэсэн үг.

ӨНӨӨДӨР ШИЛЖҮҮЛЖ БОЛОХ АЖЛУУД
• Ямар ч буцаан олголт шөнөжин хүлээхгүй: тусламжийн дарааллаас ирсэн буцаан олголтын хүсэлтэд хариулж, Card-ын хүрээнд мөнгийг буцаан олгоно, жишээлбэл тус бүр € 150 хүртэл, өдөрт € 2,000 хүртэл.
• Хөөцөлдөхгүйгээр төлбөрөө аваарай: хугацаа хэтэрсэн нэхэмжлэхийн талаар харилцагчдад хуваарийн дагуу сануулж, ямар ч мөнгө шилжүүлэхгүй.
• Удаан хариултаас болж боломжит харилцагчаа бүү алдаарай: маягтын шинэ илгээлт бүрийг хэлцэл болгож, нэг цагийн дотор анхны хариуг илгээнэ.
• Харилцагчид асуухаас өмнө мэдэгдээрэй: илгээмж хоцорвол тэдэнд анхааруулна. Дахин илгээх нь таны “тийм”-ийг хүлээнэ.
Илүү олон ажил бэлэн ирнэ: цаг захиалга, баримт, цуцалж буй харилцагчдаа хадгалах. Хязгаар бүрийг та өөрчилж болно.

ТАНЫ ХАРАХ ЗҮЙЛС
• Таныг хүлээж байна: таны “тийм”-ийг хүлээж буй зүйлс.
• Бүртгэл: таны taf-уудын хийсэн бүх зүйл, хамгийн шинэ нь эхэндээ, хэрэгжсэн үйлдэл бүрийн баримттай.
• Чат: taf-аас юу хийснийг асуух эсвэл юуг өөрөөр хийхийг хэлж, ажлыг нь явцад нь хараарай.
• Юу үнэхээр болсныг та шийднэ: төлбөр хийгдсэнийг апп баталж чадахгүй үед tafs танаас “Энэ болсон уу?” гэж асууна. Таамгаар юуг ч хийгдсэнд тооцохгүй.
• Wear OS цаг дээр tafs-ийн хавтан цагийн түгжээ тайлагдсан үед хэдэн түр барьсан дуудлага таныг хүлээж байгааг харуулж, цаг дээр tafs-ийг нээнэ.

ТАНЫ ӨГӨГДӨЛ
taf таны нууц үг, токеныг хэзээ ч хардаггүй. Зөвшөөрлүүдэд таны утасны хамгаалалттай техник хангамжид хадгалсан түлхүүрээр гарын үсэг зурдаг. “Зогсоох” нэг товшилтоор нэг taf-ыг эсвэл бүгдийг нь зогсооно. Зар сурталчилгаагүй, мөрдөгчгүй. Бүртгэлээ аппын “Бүртгэл” хэсэгт устгах, эсвэл дараахыг үзнэ үү: kiff.dev/mn/tafs/privacy#rights.

ТӨЛӨВЛӨГӨӨ
Solo, сард 500 кредиттэй, мөн хэзээ ч хугацаа нь дуусдаггүй кредитийн багцууд, хоёуланг нь аппаас Google Play-ээр худалдан авна. taf-ын ажиллалт бүр ашигласан AI-даа кредит зарцуулна. Шинэ зүйлгүй үеийн чимээгүй шалгалт үнэгүй. Coach багтсан: сард ойролцоогоор 4 шинэ ажил тохируулахад хангалттай. Түүнээс хойш Coach-ийн тусламж таны кредитийг ашиглана. Үнэгүй туршилтын хугацаа байхгүй. Төлөвлөгөө ба үнэ: kiff.dev/tafs

tafs-ийн нөхцөл: https://kiff.dev/mn/tafs/terms
Нууцлал: https://kiff.dev/mn/tafs/privacy
```

### Nepali (ne) · Google Play `ne-NP`

**Title** (30/30): tafs: व्यवसायका लागि AI एजेन्ट

**Short description** (75/80): रिफन्ड, इनभ्वाइस र लिड AI एजेन्टलाई सुम्पनुहोस्। नियन्त्रण तपाईंसँगै रहन्छ।

**Full description** (3107/4000):

```
उनीहरू taf गर्छन्। तपाईं kiff गर्नुहुन्छ।
नियन्त्रण नछाडी आफ्नो व्यवसाय स्वचालित गर्नुहोस्।

हरेक दिन उही कामहरू थुप्रिन्छन्। रातभर छाडिएको रिफन्ड चार्जब्याकमा परिणत हुन सक्छ, जसको शुल्क तपाईंले जिते पनि तिर्नुपर्ने हुन सक्छ। ढिलो तिर्नेहरू ढिलै तिरिरहन्छन्। एक दिन पर्खिएको लिडले अन्यत्रबाट किन्छ।

tafs सँग, तपाईं ती कामहरू सुम्पनुहुन्छ। Coach लाई आफ्नै शब्दमा काम भन्नुहोस्, वा तयार काम छान्नुहोस्। tafs को AI सहायक Coach ले तपाईंका एपहरू जोड्छ र एउटा taf बनाउँछ: एउटा AI एजेन्ट, वा AI सहकर्मी, जसले हरेक दिन त्यो काम गर्छ, ताकि तपाईं आफ्नो समय साँच्चै रमाइलो लाग्ने काममा लगाउन सक्नुहोस्।

तपाईं यसलाई किन जिम्मा दिन सक्नुहुन्छ
हरेक taf तपाईंले हस्ताक्षर गरेको Card भित्र काम गर्छ: यसले आफैं के गर्छ, पहिले तपाईंलाई के सोध्छ, र कहिल्यै के गर्दैन। हरेक कार्य तपाईंका एपहरूमा पुग्नुअघि KIFF ले AI बाहिर, त्यसको Card सँग जाँच्छ। कुनै इमेलको चाल वा चलाख प्रम्प्टले यसलाई तपाईंका सीमाभन्दा पर धकेल्न सक्दैन। कुनै पनि ठूलो कुरा तपाईंको फोनमा, तपाईंको फिंगरप्रिन्ट वा अनुहारसहित, तपाईंको स्वीकृति पर्खन्छ। जवाफ नआउनु भनेको होइन हो।

आज नै सुम्पन सकिने कामहरू
• कुनै रिफन्ड रातभर पर्खँदैन: सपोर्ट कतारबाट रिफन्ड अनुरोधहरूको जवाफ दिन्छ र Card भित्र रहेर रिफन्ड गर्छ, उदाहरणका लागि प्रत्येक € 150 सम्म र दिनमा € 2,000 सम्म।
• पछि नदौडी भुक्तानी पाउनुहोस्: तालिका अनुसार ग्राहकहरूलाई म्याद नाघेका इनभ्वाइसको सम्झना गराउँछ र कुनै पैसा सार्दैन।
• ढिलो जवाफका कारण कहिल्यै लिड नगुमाउनुहोस्: हरेक नयाँ फारम प्रविष्टिलाई डिलमा बदल्छ र एक घण्टाभित्र पहिलो जवाफ पठाउँछ।
• ग्राहकले सोध्नुअघि नै बताउनुहोस्: पार्सल ढिलो हुँदा उनीहरूलाई सचेत गराउँछ। पुनः पठाउने काम तपाईंको स्वीकृति पर्खन्छ।
थप कामहरू तयार छन्: बुकिङ, रसिद र रद्द गर्ने ग्राहकहरूलाई कायम राख्ने। हरेक सीमा तपाईं बदल्न सक्नुहुन्छ।

तपाईंले के देख्नुहुन्छ
• तपाईंको प्रतीक्षामा: तपाईंको स्वीकृति पर्खिरहेका कुराहरू।
• अभिलेख: तपाईंका tafs ले गरेका सबै कुरा, नयाँ पहिले, पूरा भएका हरेक कार्यको रसिदसहित।
• च्याट: कुनै taf लाई त्यसले के गर्‍यो सोध्नुहोस्, वा के फरक तरिकाले गर्ने भन्नुहोस्, र काम हुँदै गर्दा त्यसको काम हेर्नुहोस्।
• वास्तवमा के भयो, तपाईं निर्णय गर्नुहुन्छ: कुनै एपले भुक्तानी पूरा भयो भनेर पुष्टि गर्न नसक्दा, tafs ले तपाईंलाई सोध्छ “के यो भयो?” अनुमानका आधारमा कुनै पनि कुरा पूरा भएको मानिँदैन।
• Wear OS घडीमा, घडी अनलक भएसम्म tafs टाइलले कतिवटा रोकिएका कलमा तपाईं चाहिन्छ भनेर देखाउँछ, र घडीमा tafs खोल्छ।

तपाईंको डेटा
taf ले तपाईंका पासवर्ड वा टोकन कहिल्यै देख्दैन। स्वीकृतिहरू तपाईंको फोनको सुरक्षित हार्डवेयरमा राखिएको कुञ्जीले हस्ताक्षर गरिन्छन्। “रोक्नुहोस्” ले एक ट्यापमा एउटा taf, वा सबैलाई, रोक्छ। न विज्ञापन, न ट्र्याकर। एपमा, खाता अन्तर्गत, आफ्नो खाता मेट्नुहोस्, वा kiff.dev/ne/tafs/privacy#rights हेर्नुहोस्।

योजनाहरू
Solo, महिनामा 500 क्रेडिटसहित, र कहिल्यै म्याद नसकिने क्रेडिट प्याकहरू, दुवै एपभित्र Google Play मार्फत किनिन्छन्। कुनै taf को हरेक रनले त्यसले प्रयोग गरेको AI का लागि क्रेडिट खर्च गर्छ। केही नयाँ नभएको बेलाको शान्त जाँचमा केही खर्च लाग्दैन। Coach समावेश छ: महिनामा करिब 4 नयाँ काम सेटअप गर्न पुग्ने। त्यसभन्दा बढी भए, Coach को सहयोगले तपाईंका क्रेडिट खर्च गर्छ। निःशुल्क ट्रायल छैन। योजना र मूल्यहरू: kiff.dev/tafs

tafs का सर्तहरू: https://kiff.dev/ne/tafs/terms
गोपनीयता: https://kiff.dev/ne/tafs/privacy
```

### Romanian (ro) · Google Play `ro`

**Title** (30/30): tafs: Agenți AI pentru afaceri

**Short description** (79/80): Predați rambursările, facturile și lead-urile agenților AI. Controlul e al dvs.

**Full description** (3569/4000):

```
Ei tafează. Dumneavoastră kiffați.
Automatizați-vă afacerea fără să renunțați la control.

În fiecare zi se adună aceleași sarcini. O rambursare lăsată peste noapte se poate transforma într-o contestație la plată, cu o taxă pe care s-ar putea s-o plătiți chiar dacă o câștigați. Cei care plătesc cu întârziere rămân în întârziere. Un client potențial care așteaptă o zi cumpără de altundeva.

Cu tafs, predați aceste sarcini. Descrieți-i lui Coach sarcina în cuvintele dumneavoastră sau alegeți una gata făcută. Coach, asistentul AI din tafs, vă conectează aplicațiile și construiește un taf: un agent AI, sau coleg AI, care face acea sarcină în fiecare zi, ca să vă petreceți timpul cu munca ce vă place cu adevărat.

DE CE ÎL PUTEȚI LĂSA
Fiecare taf lucrează în limitele unui Card pe care îl semnați: ce face singur, ce vă întreabă mai întâi și ce nu face niciodată. Fiecare acțiune este verificată de KIFF în raport cu Cardul său, în afara AI-ului, înainte să ajungă la aplicațiile dumneavoastră. Niciun truc prin e-mail și niciun prompt ingenios nu îl pot împinge dincolo de limitele dumneavoastră. Orice acțiune mare așteaptă „da”-ul dumneavoastră pe telefon, cu amprenta sau cu fața. Lipsa unui răspuns înseamnă nu.

SARCINI PE CARE LE PUTEȚI PREDA DE AZI
• Nicio rambursare nu așteaptă peste noapte: răspunde la cererile de rambursare din coada de asistență și rambursează în limitele Cardului, de exemplu până la 150 € fiecare și 2.000 € pe zi.
• Încasați fără să alergați după bani: le amintește clienților, după un program, de facturile restante și nu mută bani.
• Nu mai pierdeți clienți potențiali din cauza unui răspuns lent: transformă fiecare formular nou completat într-o oportunitate și trimite un prim răspuns în decurs de o oră.
• Anunțați clienții înainte să întrebe: îi avertizează când un colet întârzie. Retrimiterile așteaptă „da”-ul dumneavoastră.
Mai multe vin gata făcute: rezervări, chitanțe și păstrarea clienților care renunță. Fiecare limită o puteți schimba dumneavoastră.

CE VEDEȚI
• Vă așteaptă: ce așteaptă „da”-ul dumneavoastră.
• Jurnal: tot ce au făcut tafurile dumneavoastră, cele mai noi primele, cu o chitanță pentru fiecare acțiune care a trecut.
• Conversație: întrebați un taf ce a făcut sau spuneți-i ce să facă altfel și urmăriți-i munca pe măsură ce lucrează.
• Dumneavoastră decideți ce s-a întâmplat cu adevărat: când o aplicație nu poate confirma că o plată a trecut, tafs vă întreabă „S-a întâmplat asta?” Nimic nu este considerat făcut pe baza unei presupuneri.
• Pe un ceas Wear OS, caseta tafs arată câte apeluri reținute vă așteaptă cât timp ceasul este deblocat și deschide tafs pe ceas.

DATELE DUMNEAVOASTRĂ
Taful nu vă vede niciodată parolele sau tokenurile. Aprobările sunt semnate cu o cheie păstrată în hardware-ul securizat al telefonului. „Opriți” oprește un taf, sau pe toate, cu o singură atingere. Fără reclame, fără trackere. Ștergeți-vă contul în aplicație, la Cont, sau consultați kiff.dev/ro/tafs/privacy#rights.

PLANURI
Solo, cu 500 de credite pe lună, și pachete de credite care nu expiră niciodată, ambele cumpărate în aplicație prin Google Play. Fiecare rulare a unui taf folosește credite pentru AI-ul pe care l-a folosit. O verificare discretă, când nu e nimic nou, nu costă nimic. Coach este inclus: suficient pentru a configura aproximativ 4 sarcini noi pe lună. Peste atât, ajutorul lui Coach vă folosește creditele. Nu există perioadă de probă gratuită. Planuri și prețuri: kiff.dev/tafs

Termenii tafs: https://kiff.dev/ro/tafs/terms
Confidențialitate: https://kiff.dev/ro/tafs/privacy
```

### Slovak (sk) · Google Play `sk`

**Title** (25/30): tafs: AI agenti pre firmy

**Short description** (74/80): Odovzdajte refundácie, faktúry a leady AI agentom. Kontrolu si necháte vy.

**Full description** (3129/4000):

```
Oni tafujú. Vy kiffujete.
Automatizujte svoju firmu bez toho, aby ste sa vzdali kontroly.

Každý deň sa hromadí tá istá práca. Refundácia, ktorá počká do rána, sa môže zmeniť na spätné zúčtovanie (chargeback) s poplatkom, ktorý možno zaplatíte, aj keď spor vyhráte. Kto platí neskoro, platí neskoro ďalej. Záujemca, ktorý čaká deň, nakúpi inde.

S tafs túto prácu odovzdáte. Opíšte úlohu vlastnými slovami v Coach, alebo vyberte hotovú. Coach, AI asistent v tafs, prepojí vaše aplikácie a zostaví taf: AI agenta alebo AI kolegu, ktorý tú prácu robí každý deň, takže svoj čas venujete práci, ktorá vás naozaj baví.

PREČO TO MÔŽETE ZVERIŤ
Každý taf pracuje v medziach Card s vaším podpisom: čo robí sám, na čo sa vás najprv opýta a čo nerobí nikdy. Každú akciu KIFF overí voči Card tafu, mimo AI, ešte predtým, než sa dostane k vašim aplikáciám. Žiadny e-mailový trik ani šikovný prompt ho nedostane cez vaše limity. Čokoľvek veľké čaká na vaše áno v telefóne, potvrdené odtlačkom prsta alebo tvárou. Žiadna odpoveď znamená nie.

PRÁCA, KTORÚ MÔŽETE ODOVZDAŤ UŽ DNES
• Žiadna refundácia nečaká do rána: odpovedá na žiadosti o refundáciu z frontu podpory a vracia peniaze v medziach Card, napríklad až 150 € za každú a 2 000 € denne.
• Dostaňte zaplatené bez naháňania: podľa plánu pripomína zákazníkom faktúry po splatnosti a nehýbe so žiadnymi peniazmi.
• Žiadny záujemca vám neujde pre pomalú odpoveď: z každého nového záznamu vo formulári vytvorí obchod a do hodiny pošle prvú odpoveď.
• Povedzte zákazníkom skôr, než sa opýtajú: upozorní ich, keď sa zásielka oneskorí. Opätovné odoslanie čaká na vaše áno.
Ďalšie sú pripravené: rezervácie, účtenky a udržanie zákazníkov, ktorí rušia. Každý limit môžete zmeniť.

ČO VIDÍTE
• Čaká na vás: čo čaká na vaše áno.
• Záznam: všetko, čo vaše tafy urobili, od najnovšieho, s potvrdením ku každej akcii, ktorá prešla.
• Chat: opýtajte sa tafu, čo urobil, alebo mu povedzte, čo má robiť inak, a sledujte jeho prácu priebežne.
• O tom, čo sa naozaj stalo, rozhodujete vy: keď aplikácia nevie potvrdiť, že platba prešla, tafs sa vás opýta „Stalo sa to?“ Nič sa nepočíta ako hotové na základe odhadu.
• Na hodinkách s Wear OS ukazuje dlaždica tafs, koľko pozdržaných požiadaviek na vás čaká, kým sú hodinky odomknuté, a otvorí tafs na hodinkách.

VAŠE ÚDAJE
Žiadny taf nikdy nevidí vaše heslá ani tokeny. Schválenia sa podpisujú kľúčom uloženým v zabezpečenom hardvéri vášho telefónu. Tlačidlo Zastaviť zastaví jedným ťuknutím jeden taf alebo všetky. Žiadne reklamy, žiadne sledovače. Účet odstránite v aplikácii v časti Účet, alebo navštívte kiff.dev/sk/tafs/privacy#rights.

TARIFY
Solo s 500 kreditmi mesačne a balíky kreditov, ktoré nikdy nevypršia, oboje kúpite v aplikácii cez Google Play. Každý beh tafu spotrebuje kredity za AI, ktorú použil. Tichá kontrola, keď nie je nič nové, nestojí nič. Coach je v cene: stačí na nastavenie zhruba 4 nových úloh mesačne. Nad tento rámec čerpá Coach za svoju pomoc vaše kredity. Bezplatná skúšobná verzia neexistuje. Tarify a ceny: kiff.dev/tafs

Podmienky tafs: https://kiff.dev/sk/tafs/terms
Ochrana súkromia: https://kiff.dev/sk/tafs/privacy
```

### Slovenian (sl) · Google Play `sl`

**Title** (27/30): tafs: AI agenti za podjetja

**Short description** (78/80): Vračila, račune in potencialne stranke predajte AI agentom. Nadzor ostane vaš.

**Full description** (3134/4000):

```
Oni tafajo. Vi kiffate.
Avtomatizirajte svoje podjetje, ne da bi se odrekli nadzoru.

Vsak dan se nabirajo ista opravila. Vračilo, ki počaka čez noč, se lahko spremeni v izpodbijano plačilo (chargeback), s provizijo, ki jo morda plačate, tudi če spor dobite. Kdor plačuje pozno, plačuje pozno še naprej. Potencialna stranka, ki čaka en dan, kupi drugje.

S tafs ta opravila predate. Opišite opravilo s svojimi besedami v Coach ali izberite že pripravljeno. Coach, AI pomočnik v tafs, poveže vaše aplikacije in sestavi taf: AI agenta oziroma AI sodelavca, ki to opravilo opravlja vsak dan, tako da svoj čas namenite delu, ki vas res veseli.

ZAKAJ MU LAHKO ZAUPATE
Vsak taf dela znotraj Card z vašim podpisom: kaj naredi sam, kaj vas najprej vpraša in česa nikoli ne naredi. Vsako dejanje KIFF preveri glede na Card tafa, zunaj AI, preden doseže vaše aplikacije. Noben trik v e-pošti ali premeten poziv ga ne more potisniti čez vaše omejitve. Vse večje počaka na vaš da v telefonu, s prstnim odtisom ali obrazom. Če ne odgovorite, je odgovor ne.

OPRAVILA, KI JIH LAHKO PREDATE ŽE DANES
• Nobeno vračilo ne čaka čez noč: odgovarja na zahteve za vračilo iz čakalne vrste podpore in vrača denar znotraj Card, na primer do 150 € posamezno in 2.000 € na dan.
• Do plačila brez priganjanja: po urniku opominja stranke na zapadle neplačane račune in ne premika denarja.
• Nobene potencialne stranke ne izgubite zaradi počasnega odgovora: vsak nov vnos v obrazcu spremeni v posel in v eni uri pošlje prvi odgovor.
• Obvestite stranke, preden vprašajo: opozori jih, ko paket zamuja. Ponovna pošiljanja počakajo na vaš da.
Pripravljenih je še več: rezervacije, potrdila in ohranjanje strank, ki odpovedujejo. Vsako omejitev lahko spremenite.

KAJ VIDITE
• Čaka na vas: kar čaka na vaš da.
• Dnevnik: vse, kar so naredili vaši tafi, najnovejše najprej, s potrdilom za vsako dejanje, ki je bilo izvedeno.
• Klepet: vprašajte tafa, kaj je naredil, ali mu povejte, kaj naj naredi drugače, in sproti spremljajte njegovo delo.
• Kaj se je res zgodilo, odločite vi: ko aplikacija ne more potrditi, da je plačilo uspelo, vas tafs vpraša „Se je to zgodilo?“ Nič se ne šteje za opravljeno na podlagi ugibanja.
• Na uri z Wear OS ploščica tafs pokaže, koliko zadržanih zahtev vas čaka, dokler je ura odklenjena, in odpre tafs na uri.

VAŠI PODATKI
Noben taf nikoli ne vidi vaših gesel ali žetonov. Odobritve so podpisane s ključem, shranjenim v varni strojni opremi vašega telefona. Gumb Ustavi z enim dotikom ustavi en taf ali vse. Brez oglasov, brez sledilnikov. Račun izbrišete v aplikaciji pod Račun ali si oglejte kiff.dev/sl/tafs/privacy#rights.

PAKETI
Solo s 500 krediti na mesec in paketi kreditov, ki nikoli ne potečejo, oboje kupite v aplikaciji prek Google Play. Vsak zagon tafa porabi kredite za AI, ki jo je uporabil. Tiho preverjanje, ko ni nič novega, ne stane nič. Coach je vključen: dovolj za nastavitev približno 4 novih opravil na mesec. Nad tem Coach za svojo pomoč porablja vaše kredite. Brezplačnega preizkusa ni. Paketi in cene: kiff.dev/tafs

Pogoji tafs: https://kiff.dev/sl/tafs/terms
Zasebnost: https://kiff.dev/sl/tafs/privacy
```

### Albanian (sq) · Google Play `sq`

**Title** (29/30): tafs: Agjentë AI për biznesin

**Short description** (78/80): Delegoni rimbursime, fatura dhe klientë të rinj te agjentë AI. Kontrolli juaj.

**Full description** (3235/4000):

```
Ata tafojnë. Ju kiffoni.
Automatizoni biznesin tuaj pa hequr dorë nga kontrolli.

Çdo ditë grumbullohen të njëjtat punë. Një rimbursim i lënë për të nesërmen mund të kthehet në kundërshtim pagese, me një tarifë që mund ta paguani edhe nëse fitoni. Ata që paguajnë me vonesë vazhdojnë të vonohen. Një klient i mundshëm që pret një ditë blen diku tjetër.

Me tafs, ua delegoni këto punë. Përshkruajeni punën për Coach me fjalët tuaja ose zgjidhni një të gatshme. Coach, asistenti AI në tafs, lidh aplikacionet tuaja dhe ndërton një taf: një agjent AI, ose shok skuadre AI, që e bën atë punë çdo ditë, që ta kaloni kohën me punën që ju pëlqen vërtet.

PSE MUND TA LINI TA BËJË
Çdo taf punon brenda një Card-i që e nënshkruani ju: çfarë bën vetë, çfarë ju pyet më parë dhe çfarë nuk bën kurrë. Çdo veprim kontrollohet nga KIFF kundrejt Card-it të tij, jashtë AI-së, para se të arrijë te aplikacionet tuaja. Asnjë mashtrim me email apo prompt i zgjuar nuk mund ta shtyjë përtej kufijve tuaj. Çdo gjë e madhe pret „po“-në tuaj në telefon, me gjurmën e gishtit ose fytyrën. Mungesa e përgjigjes do të thotë jo.

PUNË QË MUND T'I DELEGONI SOT
• Asnjë rimbursim nuk pret gjithë natën: u përgjigjet kërkesave për rimbursim nga radha e mbështetjes dhe rimburson brenda Card-it, për shembull deri në 150 € secili dhe 2 000 € në ditë.
• Paguhuni pa ndjekur njeri: u kujton klientëve faturat e vonuara sipas një orari dhe nuk lëviz para.
• Mos humbni kurrë një klient të mundshëm nga një përgjigje e ngadaltë: e kthen çdo plotësim të ri formulari në një marrëveshje dhe dërgon përgjigjen e parë brenda orës.
• Njoftoni klientët para se të pyesin: i paralajmëron kur një pako vonohet. Ridërgimet presin „po“-në tuaj.
Të tjera vijnë të gatshme: rezervimet, dëftesat dhe mbajtja e klientëve që anulojnë. Çdo kufi e ndryshoni ju.

ÇFARË SHIHNI
• Ju pret: çfarë pret „po“-në tuaj.
• Regjistri: gjithçka që kanë bërë tafs-et tuaja, më të rejat në krye, me një dëftesë për çdo veprim që kaloi.
• Biseda: pyeteni një taf çfarë bëri, ose i thoni çfarë të bëjë ndryshe, dhe ndiqni punën e tij ndërsa ecën.
• Ju vendosni çfarë ndodhi vërtet: kur një aplikacion nuk mund të konfirmojë se një pagesë kaloi, tafs ju pyet „A ndodhi kjo?“ Asgjë nuk llogaritet e kryer me hamendje.
• Në një orë Wear OS, pllakëza e tafs tregon sa thirrje të mbajtura ju presin ndërsa ora është e shkyçur dhe hap tafs në orë.

TË DHËNAT TUAJA
taf-i nuk i sheh kurrë fjalëkalimet apo token-at tuaj. Miratimet nënshkruhen me një çelës të ruajtur në harduerin e sigurt të telefonit tuaj. „Bllokoni“ ndalon një taf, ose të gjitha, me një prekje. Pa reklama, pa gjurmues. Fshini llogarinë në aplikacion, te Llogaria, ose shihni kiff.dev/sq/tafs/privacy#rights.

PLANET
Solo, me 500 kredite në muaj, dhe paketa kreditesh që nuk skadojnë kurrë, të dyja të blera në aplikacion përmes Google Play. Çdo ekzekutim i një taf-i përdor kredite për AI-në që përdori. Një kontroll i qetë, kur nuk ka asgjë të re, nuk kushton asgjë. Coach përfshihet: mjafton për të ngritur rreth 4 punë të reja në muaj. Përtej kësaj, ndihma e Coach përdor kreditet tuaja. Nuk ka provë falas. Planet dhe çmimet: kiff.dev/tafs

Kushtet e tafs: https://kiff.dev/sq/tafs/terms
Privatësia: https://kiff.dev/sq/tafs/privacy
```

### Serbian, Latin (sr-Latn) · Google Play `sr`

**Title** (29/30): tafs: AI agenti za poslovanje

**Short description** (79/80): Povrate, fakture i potencijalne kupce prepustite AI agentima. Kontrola je vaša.

**Full description** (3188/4000):

```
Oni tafaju. Vi kiffate.
Automatizujte svoje poslovanje bez odricanja od kontrole.

Svakog dana gomilaju se isti poslovi. Povraćaj novca ostavljen preko noći može da se pretvori u osporavanje transakcije (chargeback), uz naknadu koju možda platite čak i ako pobedite. Ko kasni s plaćanjem, kasni i dalje. Potencijalni kupac koji čeka dan kupuje negde drugde.

Sa tafs te poslove prepuštate. Opišite posao svojim rečima u Coach ili izaberite gotov. Coach, AI asistent u tafs, povezuje vaše aplikacije i pravi tafa: AI agenta, odnosno AI saradnika, koji taj posao obavlja svakog dana, pa svoje vreme posvećujete poslu koji vas zaista raduje.

ZAŠTO MU MOŽETE PREPUSTITI POSAO
Svaki taf radi u okviru Carda koji potpisujete: šta radi sam, šta vas prvo pita i šta nikad ne radi. KIFF svaku radnju proverava prema njegovom Cardu, izvan AI-ja, pre nego što stigne do vaših aplikacija. Nijedan trik u imejlu ni lukav prompt ne može da ga izgura preko vaših ograničenja. Sve veliko čeka vaše da na telefonu, uz otisak prsta ili lice. Ako ne odgovorite, odgovor je ne.

POSLOVI KOJE MOŽETE PREPUSTITI VEĆ DANAS
• Nijedan povraćaj ne čeka preko noći: odgovara na zahteve za povraćaj iz reda podrške i vraća novac u okviru Carda, na primer do 150 € po povraćaju i 2.000 € dnevno.
• Naplatite bez jurenja: po rasporedu podseća kupce na dospele neplaćene fakture i ne pomera novac.
• Ne izgubite potencijalnog kupca zbog sporog odgovora: svaki novi unos u obrascu pretvara u prodajnu priliku i šalje prvi odgovor u roku od sat vremena.
• Obavestite kupce pre nego što pitaju: upozorava ih kada paket kasni. Ponovna slanja čekaju vaše da.
Spremno je još: rezervacije, potvrde o plaćanju i zadržavanje kupaca koji otkazuju. Svako ograničenje možete da promenite.

ŠTA VIDITE
• Čeka vas: šta čeka vaše da.
• Zapisnik: sve što su vaši tafovi uradili, najnovije prvo, s potvrdom za svaku radnju koja je prošla.
• Razgovor: pitajte tafa šta je uradio ili mu recite šta da radi drugačije i pratite njegov rad dok traje.
• Vi odlučujete šta se zaista dogodilo: kada aplikacija ne može da potvrdi da je plaćanje prošlo, tafs vas pita „Je li se ovo dogodilo?” Ništa se ne računa kao obavljeno na osnovu nagađanja.
• Na satu sa Wear OS-om pločica tafs prikazuje koliko zadržanih poziva čeka vas dok je sat otključan i otvara tafs na satu.

VAŠI PODACI
Nijedan taf nikad ne vidi vaše lozinke ni tokene. Odobrenja se potpisuju ključem sačuvanim u bezbednom hardveru vašeg telefona. Dugme Blokirajte jednim dodirom blokira jednog tafa ili sve njih. Bez oglasa, bez alata za praćenje. Izbrišite svoj nalog u aplikaciji, u odeljku Nalog, ili posetite kiff.dev/sr/tafs/privacy#rights.

PLANOVI
Solo, sa 500 kredita mesečno, i paketi kredita koji nikad ne ističu, oboje se kupuje u aplikaciji preko prodavnice Google Play. Svako pokretanje tafa troši kredite za AI koji je koristio. Tiha provera, kada nema ničeg novog, ne košta ništa. Coach je uključen: dovoljno za podešavanje oko 4 nova posla mesečno. Preko toga Coach za svoju pomoć troši vaše kredite. Besplatnog probnog perioda nema. Planovi i cene: kiff.dev/tafs

Uslovi korišćenja tafs: https://kiff.dev/sr/tafs/terms
Privatnost: https://kiff.dev/sr/tafs/privacy
```

### Thai (th) · Google Play `th`

**Title** (29/30): tafs: เอเจนต์ AI สำหรับธุรกิจ

**Short description** (68/80): มอบงานคืนเงิน ใบแจ้งหนี้ และลีด ให้เอเจนต์ AI โดยคุณยังเป็นผู้ควบคุม

**Full description** (2680/4000):

```
tafs ทำงาน คุณสบาย
ทำธุรกิจของคุณให้เป็นอัตโนมัติ โดยไม่ต้องสละการควบคุม

ทุกวัน งานเดิม ๆ กองพะเนิน คำขอคืนเงินที่ค้างไว้ข้ามคืนอาจกลายเป็นชาร์จแบ็ก พร้อมค่าธรรมเนียมที่คุณอาจต้องจ่ายแม้จะชนะ ลูกค้าที่จ่ายช้าก็ยังจ่ายช้า ลีดที่รอหนึ่งวันจะไปซื้อที่อื่น

ด้วย tafs คุณส่งต่องานเหล่านั้นได้ บอกงานนั้นกับ Coach ด้วยคำพูดของคุณเอง หรือเลือกงานสำเร็จรูป Coach ผู้ช่วย AI ใน tafs จะเชื่อมต่อแอปของคุณและสร้าง taf: เอเจนต์ AI หรือเพื่อนร่วมทีม AI ที่ทำงานนั้นทุกวัน เพื่อให้คุณใช้เวลากับงานที่คุณชอบจริง ๆ

ทำไมคุณจึงปล่อยให้มันทำได้
taf ทุกตัวทำงานภายใน Card ที่คุณลงนาม: สิ่งที่ทำเอง สิ่งที่ต้องถามคุณก่อน และสิ่งที่ไม่ทำเลย ทุกการกระทำจะถูก KIFF ตรวจสอบกับ Card ของมัน ภายนอก AI ก่อนจะไปถึงแอปของคุณ ไม่มีกลอุบายทางอีเมลหรือพรอมต์แยบยลใดดันมันให้เกินขีดจำกัดของคุณได้ งานใหญ่ทุกอย่างจะรอให้คุณตอบตกลงบนโทรศัพท์ ด้วยลายนิ้วมือหรือใบหน้าของคุณ ไม่ตอบหมายถึงไม่

งานที่คุณส่งต่อได้ตั้งแต่วันนี้
• ไม่มีการคืนเงินที่ต้องรอข้ามคืน: ตอบคำขอคืนเงินจากคิวซัพพอร์ต และคืนเงินภายใน Card เช่น สูงสุด €150 ต่อรายการ และ €2,000 ต่อวัน
• ได้รับเงินโดยไม่ต้องตามทวง: เตือนลูกค้าเรื่องใบแจ้งหนี้ที่เลยกำหนดตามกำหนดเวลา และไม่เคลื่อนย้ายเงินใด ๆ
• ไม่เสียลีดเพราะตอบช้า: เปลี่ยนแบบฟอร์มที่กรอกเข้ามาใหม่แต่ละรายการให้เป็นดีล และส่งคำตอบแรกภายในหนึ่งชั่วโมง
• แจ้งลูกค้าก่อนที่เขาจะถาม: เตือนเมื่อพัสดุล่าช้า การส่งใหม่จะรอให้คุณตอบตกลง
ยังมีงานสำเร็จรูปอื่นอีก: การจอง ใบเสร็จ และการรักษาลูกค้าที่ยกเลิก ขีดจำกัดทุกข้อคุณเปลี่ยนได้เอง

สิ่งที่คุณเห็น
• รอคุณอยู่: สิ่งที่รอให้คุณตอบตกลง
• บันทึก: ทุกอย่างที่ tafs ของคุณทำ เรียงจากใหม่สุด พร้อมใบเสร็จสำหรับทุกการกระทำที่สำเร็จ
• แชต: ถาม taf ว่าทำอะไรไป หรือบอกให้ทำอะไรต่างออกไป และดูงานของมันขณะดำเนินอยู่
• คุณตัดสินว่าเกิดอะไรขึ้นจริง: เมื่อแอปยืนยันไม่ได้ว่าการชำระเงินสำเร็จ tafs จะถามคุณว่า “สิ่งนี้เกิดขึ้นหรือไม่” จะไม่มีสิ่งใดถูกนับว่าเสร็จจากการเดา
• บนนาฬิกา Wear OS ไทล์ของ tafs จะแสดงจำนวนการเรียกที่พักไว้ซึ่งรอคุณอยู่ ขณะที่นาฬิกาปลดล็อกอยู่ และเปิด tafs บนนาฬิกา

ข้อมูลของคุณ
taf ไม่เคยเห็นรหัสผ่านหรือโทเค็นของคุณ การอนุมัติจะลงนามด้วยกุญแจที่เก็บไว้ในฮาร์ดแวร์ที่ปลอดภัยของโทรศัพท์คุณ “ระงับ” จะหยุด taf ตัวเดียว หรือทั้งหมด ด้วยการแตะครั้งเดียว ไม่มีโฆษณา ไม่มีตัวติดตาม ลบบัญชีของคุณได้ในแอปที่ “บัญชี” หรือดู kiff.dev/th/tafs/privacy#rights

แพ็กเกจ
Solo พร้อม 500 เครดิตต่อเดือน และแพ็กเครดิตที่ไม่มีวันหมดอายุ ทั้งสองอย่างซื้อในแอปผ่าน Google Play การทำงานแต่ละรอบของ taf จะใช้เครดิตตาม AI ที่ใช้ การตรวจสอบแบบเงียบเมื่อไม่มีอะไรใหม่ไม่มีค่าใช้จ่าย รวม Coach ไว้แล้ว: เพียงพอสำหรับตั้งค่างานใหม่ประมาณ 4 งานต่อเดือน หากเกินกว่านั้น ความช่วยเหลือของ Coach จะใช้เครดิตของคุณ ไม่มีช่วงทดลองใช้ฟรี แพ็กเกจและราคา: kiff.dev/tafs

ข้อกำหนดของ tafs: https://kiff.dev/th/tafs/terms
ความเป็นส่วนตัว: https://kiff.dev/th/tafs/privacy
```

### Turkmen (tk) · not on Google Play

Play offers no Turkmen listing (its list of store listing languages has none), so this text isn't on Play. Kept for when it is.

**Title** (29/30): tafs: Biznes üçin AI agentler

**Short description** (77/80): Pul gaýtarma, faktura we müşderileri AI agentlere tabşyryň. Gözegçilik sizde.

**Full description** (3461/4000):

```
Olar taf edýär. Siz kiff edýärsiňiz.
Biznesiňizi dolandyryşy elden bermän awtomatlaşdyryň.

Her gün şol bir işler üýşýär. Bir gije garaşdyrylan pul gaýtarmak töleg jedeline (chargeback) öwrülip biler, utsaňyz-da tölemeli bolup biljek ýygymy bilen. Gijikdirip tölänler gijikdirmegini dowam edýär. Bir gün garaşan potensial müşderi başga ýerden satyn alýar.

tafs bilen siz şol işleri tabşyrýarsyňyz. Coach-a işi öz sözleriňiz bilen aýdyň ýa-da taýýar birini saýlaň. Coach, tafs-daky AI kömekçisi, programmalaryňyzy birikdirýär we taf döredýär: şol işi her gün ýerine ýetirýän AI agent ýa-da AI topar ýoldaşy, şeýlelik bilen siz wagtyňyzy hakykatdan halaýan işiňize sarp edýärsiňiz.

NÄME ÜÇIN OŇA YNANYP BILERSIŇIZ
Her taf siziň gol çeken Card-yňyzyň çäginde işleýär: özbaşdak näme edýär, ilki bilen sizden näme soraýar we hiç haçan näme etmeýär. Her hereket programmalaryňyza ýetmezden öň, AI-dan daşarda, KIFF tarapyndan öz Card-yna görä barlanýar. Hiç bir e-poçta hilesi ýa-da mekir prompt ony siziň çäkleriňizden geçirip bilmez. Uly zatlaryň hemmesi telefonyňyzda barmak yzyňyz ýa-da ýüzüňiz bilen berjek “hawa” jogabyňyza garaşýar. Jogap ýok bolsa, “ýok” diýmekdir.

ŞU GÜN TABŞYRYP BILJEK IŞLERIŇIZ
• Hiç bir pul gaýtarmak gije garaşmaýar: goldaw nobatyndaky pul gaýtarmak haýyşlaryna jogap berýär we Card-yň çäginde puly gaýtarýar, mysal üçin her biri üçin 150 €-a çenli we günde 2 000 €-a çenli.
• Yzarlamazdan tölegi alyň: möhleti geçen hasap-fakturalar barada müşderilere tertip boýunça ýatladýar we hiç hili pul geçirmeýär.
• Haýal jogap sebäpli potensial müşderini hiç haçan ýitirmäň: täze forma doldurylyşynyň her birini geleşige öwürýär we bir sagadyň içinde ilkinji jogaby iberýär.
• Müşderilere olar soramazdan öň habar beriň: posylka gijä galanda olary duýdurýar. Gaýtadan ibermek siziň “hawa” jogabyňyza garaşýar.
Başgalary hem taýýar gelýär: bronlamalar, kwitansiýalar we ýatyrýan müşderileri saklamak. Her çägi siz üýtgedip bilersiňiz.

NÄME GÖRÝÄRSIŇIZ
• Size garaşýar: siziň “hawa” jogabyňyza näme garaşýar.
• Ýazgy: taf-laryňyzyň eden ähli zady, iň täzesi birinji, amala aşyrylan her hereket üçin kwitansiýa bilen.
• Söhbetdeşlik: taf-dan näme edendigini soraň ýa-da näme başgaça etmelidigini aýdyň we onuň işini dowam edişi ýaly synlaň.
• Hakykatda näme bolandygyny siz çözýärsiňiz: programma tölegiň geçendigini tassyklap bilmese, tafs sizden “Bu boldumy?” diýip soraýar. Çaklama esasynda hiç zat edildi hasaplanmaýar.
• Wear OS sagadynda tafs tile-y sagat açyk wagty näçe saklanan çagyryşyň size garaşýandygyny görkezýär we tafs-y sagatda açýar.

MAGLUMATLARYŇYZ
taf siziň parollaryňyzy ýa-da tokenleriňizi hiç haçan görmeýär. Tassyklamalar telefonyňyzyň howpsuz enjamynda saklanýan açar bilen gol çekilýär. “Togtatmak” bir taf-y ýa-da hemmesini bir basyşda togtadýar. Mahabat ýok, yzarlaýjy ýok. Hasabyňyzy programmada “Hasap” bölüminde pozuň ýa-da kiff.dev/tk/tafs/privacy#rights salgysyna serediň.

TARIFLER
Solo, aýda 500 kredit bilen, we möhleti hiç haçan geçmeýän kredit paketleri, ikisi hem programmada Google Play arkaly satyn alynýar. taf-yň her işlemesi ulanan AI-sy üçin kreditleri sarp edýär. Täze zat ýok wagty geçirilýän ümsüm barlag hiç zada durmaýar. Coach goşulan: aýda takmynan 4 täze işi sazlamak üçin ýeterlik. Ondan soň Coach-yň kömegi siziň kreditleriňizi ulanýar. Mugt synag möhleti ýok. Tarifler we bahalar: kiff.dev/tafs

tafs şertleri: https://kiff.dev/tk/tafs/terms
Gizlinlik: https://kiff.dev/tk/tafs/privacy
```

### Turkish (tr) · Google Play `tr-TR`

**Title** (29/30): tafs: İşletmelere YZ ajanları

**Short description** (78/80): İade, fatura ve müşteri adaylarını yapay zekâ ajanlarına verin. Kontrol sizde.

**Full description** (3231/4000):

```
Onlar taf eder. Siz kiff edersiniz.
İşinizi kontrolü elden bırakmadan otomatikleştirin.

Her gün aynı işler birikir. Geceye kalan bir iade, kazansanız bile ödeyebileceğiniz bir ücretle ters ibraza dönüşebilir. Geç ödeyenler geç ödemeye devam eder. Bir gün bekleyen müşteri adayı başka yerden alır.

tafs ile bu işleri devredersiniz. İşi Coach'a kendi sözlerinizle anlatın ya da hazır bir iş seçin. tafs'taki yapay zekâ asistanı Coach, uygulamalarınızı bağlar ve bir taf oluşturur: o işi her gün yapan bir yapay zekâ ajanı ya da yapay zekâ ekip arkadaşı. Böylece zamanınızı gerçekten keyif aldığınız işe ayırırsınız.

NEDEN ONA İZİN VEREBİLİRSİNİZ
Her taf, imzaladığınız bir Card içinde çalışır: kendi başına ne yaptığı, önce size ne sorduğu ve asla ne yapmadığı. Her eylem, uygulamalarınıza ulaşmadan önce yapay zekânın dışında KIFF tarafından Card'ına göre kontrol edilir. Hiçbir e-posta hilesi ya da zekice bir istem onu sınırlarınızın ötesine itemez. Büyük her şey telefonunuzda, parmak izinizle ya da yüzünüzle vereceğiniz “evet”i bekler. Yanıt yoksa cevap hayırdır.

BUGÜN DEVREDEBİLECEĞİNİZ İŞLER
• Hiçbir iade geceyi beklemez: destek kuyruğundaki iade taleplerini yanıtlar ve Card sınırları içinde iade yapar; örneğin her biri en fazla €150 ve günde en fazla €2.000.
• Peşinden koşmadan tahsilat yapın: vadesi geçmiş faturaları müşterilere bir programa göre hatırlatır ve para hareket ettirmez.
• Yavaş yanıt yüzünden müşteri adayı kaybetmeyin: her yeni form kaydını bir fırsata dönüştürür ve bir saat içinde ilk yanıtı gönderir.
• Müşterilere onlar sormadan haber verin: kargo geciktiğinde onları uyarır. Yeniden gönderimler “evet”inizi bekler.
Daha fazlası hazır geliyor: rezervasyonlar, makbuzlar ve iptal eden müşterileri elde tutma. Her sınırı siz değiştirebilirsiniz.

NELER GÖRÜRSÜNÜZ
• Sizi bekliyor: “evet”inizi bekleyenler.
• Kayıt: taf'larınızın yaptığı her şey, en yenisi önce, gerçekleşen her eylem için bir makbuzla.
• Sohbet: bir taf'a ne yaptığını sorun ya da neyi farklı yapmasını istediğinizi söyleyin ve işini ilerledikçe izleyin.
• Gerçekte ne olduğuna siz karar verirsiniz: bir uygulama ödemenin gerçekleştiğini doğrulayamadığında tafs size “Bu oldu mu?” diye sorar. Hiçbir şey tahmine dayanarak yapılmış sayılmaz.
• Bir Wear OS saatte tafs kutucuğu, saatin kilidi açıkken kaç tutulan çağrının sizi beklediğini gösterir ve tafs'ı saatte açar.

VERİLERİNİZ
taf, şifrelerinizi veya token'larınızı asla görmez. Onaylar, telefonunuzun güvenli donanımında tutulan bir anahtarla imzalanır. “Dondur” tek dokunuşla bir taf'ı ya da hepsini durdurur. Reklam yok, izleyici yok. Hesabınızı uygulamada Hesap bölümünden silin veya kiff.dev/tr/tafs/privacy#rights adresine bakın.

PLANLAR
Ayda 500 krediyle Solo ve süresi hiç dolmayan kredi paketleri; ikisi de uygulama içinden Google Play üzerinden satın alınır. Bir taf'ın her çalıştırması, kullandığı yapay zekâ için kredi harcar. Yeni bir şey olmadığında yapılan sessiz kontrolün hiçbir maliyeti yoktur. Coach dahildir: ayda yaklaşık 4 yeni iş kurmaya yeter. Bunun ötesinde Coach'un yardımı kredilerinizi kullanır. Ücretsiz deneme yoktur. Planlar ve fiyatlar: kiff.dev/tafs

tafs koşulları: https://kiff.dev/tr/tafs/terms
Gizlilik: https://kiff.dev/tr/tafs/privacy
```

### Urdu (ur) · Google Play `ur`

**Title** (30/30): tafs: کاروبار کے لیے AI ایجنٹس

**Short description** (75/80): ریفنڈز، انوائسز اور لیڈز AI ایجنٹس کے حوالے کریں۔ کنٹرول آپ کے پاس رہتا ہے۔

**Full description** (3145/4000):

```
وہ taf کرتے ہیں۔ آپ kiff کرتے ہیں۔
کنٹرول چھوڑے بغیر اپنا کاروبار خودکار بنائیں۔

ہر دن وہی کام جمع ہو جاتے ہیں۔ رات بھر چھوڑا گیا ریفنڈ چارج بیک میں بدل سکتا ہے، جس کی فیس آپ کو جیتنے کے باوجود ادا کرنی پڑ سکتی ہے۔ دیر سے ادائیگی کرنے والے دیر ہی کرتے رہتے ہیں۔ جو لیڈ ایک دن انتظار کرے، وہ کہیں اور سے خرید لیتی ہے۔

tafs کے ساتھ، آپ یہ کام سونپ دیتے ہیں۔ Coach کو کام اپنے الفاظ میں بتائیں، یا کوئی تیار کام چنیں۔ Coach، جو tafs میں AI اسسٹنٹ ہے، آپ کی ایپس جوڑتا ہے اور ایک taf بناتا ہے: ایک AI ایجنٹ، یا AI ٹیم میٹ، جو ہر دن وہ کام کرتا ہے، تاکہ آپ اپنا وقت اس کام پر لگائیں جو آپ کو واقعی پسند ہے۔

آپ اسے کام کیوں سونپ سکتے ہیں
ہر taf ایک Card کے اندر کام کرتا ہے جس پر آپ دستخط کرتے ہیں: وہ خود کیا کرتا ہے، پہلے آپ سے کیا پوچھتا ہے، اور کیا کبھی نہیں کرتا۔ ہر کارروائی کو، آپ کی ایپس تک پہنچنے سے پہلے، KIFF اس کے Card کے مطابق جانچتا ہے، AI سے باہر۔ کوئی ای میل کی چال یا چالاک پرامپٹ اسے آپ کی حدوں سے آگے نہیں دھکیل سکتا۔ کوئی بھی بڑا کام آپ کے فون پر آپ کی ہاں کا انتظار کرتا ہے، آپ کے فنگر پرنٹ یا چہرے کے ساتھ۔ جواب نہیں تو مطلب نہیں۔

وہ کام جو آپ آج ہی سونپ سکتے ہیں
• کوئی ریفنڈ رات بھر انتظار نہیں کرتا: سپورٹ کی قطار سے ریفنڈ کی درخواستوں کا جواب دیتا ہے اور Card کے اندر ریفنڈ کرتا ہے، مثلاً ہر ایک پر €150 تک اور روزانہ €2,000 تک۔
• پیچھے پڑے بغیر ادائیگی پائیں: گاہکوں کو شیڈول کے مطابق واجب الادا انوائسز کی یاد دہانی کراتا ہے اور کوئی رقم منتقل نہیں کرتا۔
• سست جواب کی وجہ سے کبھی لیڈ نہ کھوئیں: ہر نئے فارم اندراج کو ڈیل میں بدلتا ہے اور ایک گھنٹے کے اندر پہلا جواب بھیجتا ہے۔
• گاہکوں کے پوچھنے سے پہلے انہیں بتائیں: پارسل دیر سے ہو تو انہیں خبردار کرتا ہے۔ دوبارہ بھیجنا آپ کی ہاں کا انتظار کرتا ہے۔
مزید کام تیار ہیں: بکنگز، رسیدیں، اور منسوخ کرنے والے گاہکوں کو برقرار رکھنا۔ ہر حد آپ خود بدل سکتے ہیں۔

آپ کیا دیکھتے ہیں
• آپ کی ضرورت: جو آپ کی ہاں کا منتظر ہے۔
• ریکارڈ: آپ کے tafs نے جو کچھ کیا، تازہ ترین پہلے، ہر اس کارروائی کی رسید کے ساتھ جو مکمل ہوئی۔
• چیٹ: کسی taf سے پوچھیں کہ اس نے کیا کیا، یا اسے بتائیں کہ کیا مختلف طریقے سے کرے، اور اس کا کام ہوتے ہوئے دیکھیں۔
• اصل میں کیا ہوا، یہ آپ طے کرتے ہیں: جب کوئی ایپ تصدیق نہ کر سکے کہ ادائیگی ہو گئی، تو tafs آپ سے پوچھتا ہے «کیا یہ ہوا؟» اندازے پر کسی چیز کو مکمل نہیں مانا جاتا۔
• Wear OS گھڑی پر، tafs ٹائل دکھاتی ہے کہ کتنی روکی گئی کالوں کو آپ کی ضرورت ہے جب تک گھڑی اَن لاک ہو، اور گھڑی پر tafs کھولتی ہے۔

آپ کا ڈیٹا
taf کبھی آپ کے پاس ورڈز یا ٹوکنز نہیں دیکھتا۔ منظوریوں پر ایک کلید سے دستخط ہوتے ہیں جو آپ کے فون کے محفوظ ہارڈ ویئر میں رکھی جاتی ہے۔ Halt ایک ٹیپ سے ایک taf کو، یا سب کو، روک دیتا ہے۔ نہ اشتہارات، نہ ٹریکرز۔ اپنا اکاؤنٹ ایپ میں، اکاؤنٹ کے تحت، حذف کریں، یا kiff.dev/ur/tafs/privacy#rights دیکھیں۔

پلانز
Solo، ہر ماہ 500 کریڈٹس کے ساتھ، اور کریڈٹس کے پیک جن کی میعاد کبھی ختم نہیں ہوتی، دونوں ایپ میں Google Play کے ذریعے خریدے جاتے ہیں۔ کسی taf کا ہر رن اس AI کے لیے کریڈٹس استعمال کرتا ہے جو اس نے استعمال کیا۔ خاموش جانچ پر، جب کچھ نیا نہ ہو، کچھ خرچ نہیں ہوتا۔ Coach شامل ہے: ہر ماہ تقریباً 4 نئے کام سیٹ اپ کرنے کے لیے کافی۔ اس سے آگے، Coach کی مدد آپ کے کریڈٹس استعمال کرتی ہے۔ کوئی مفت ٹرائل نہیں ہے۔ پلانز اور قیمتیں: kiff.dev/tafs

tafs کی شرائط: https://kiff.dev/ur/tafs/terms
رازداری: https://kiff.dev/ur/tafs/privacy
```

### Vietnamese (vi) · Google Play `vi`

**Title** (30/30): tafs: Tác tử AI cho kinh doanh

**Short description** (76/80): Giao hoàn tiền, hóa đơn và khách tiềm năng cho tác tử AI. Bạn vẫn kiểm soát.

**Full description** (3349/4000):

```
Chúng taf. Bạn kiff.
Tự động hóa việc kinh doanh mà không mất quyền kiểm soát.

Ngày nào những việc giống nhau cũng dồn lại. Một yêu cầu hoàn tiền để qua đêm có thể biến thành khiếu nại bồi hoàn (chargeback), kèm một khoản phí bạn có thể phải trả dù bạn thắng. Người trả chậm vẫn trả chậm. Một khách hàng tiềm năng phải chờ một ngày sẽ mua ở nơi khác.

Với tafs, bạn giao lại những việc đó. Hãy kể cho Coach việc cần làm bằng lời của bạn, hoặc chọn một việc có sẵn. Coach, trợ lý AI trong tafs, kết nối các ứng dụng của bạn và tạo một taf: một tác tử AI, hay đồng đội AI, làm việc đó mỗi ngày, để bạn dành thời gian cho công việc bạn thực sự yêu thích.

VÌ SAO BẠN CÓ THỂ GIAO CHO NÓ
Mỗi taf làm việc trong giới hạn của một Card do bạn ký: những gì nó tự làm, những gì nó hỏi bạn trước và những gì nó không bao giờ làm. Mọi hành động đều được KIFF kiểm tra theo Card của nó, bên ngoài AI, trước khi đến các ứng dụng của bạn. Không mẹo email hay câu lệnh (prompt) khôn khéo nào có thể đẩy nó vượt quá giới hạn của bạn. Mọi việc lớn đều chờ bạn đồng ý trên điện thoại, bằng vân tay hoặc khuôn mặt. Không trả lời nghĩa là không.

VIỆC BẠN CÓ THỂ GIAO NGAY HÔM NAY
• Không yêu cầu hoàn tiền nào phải chờ qua đêm: trả lời các yêu cầu hoàn tiền từ hàng đợi hỗ trợ và hoàn tiền trong giới hạn của Card, ví dụ tối đa 150 € mỗi lần và 2.000 € mỗi ngày.
• Được thanh toán mà không phải đòi: nhắc khách hàng về hóa đơn quá hạn theo lịch và không chuyển khoản tiền nào.
• Không bao giờ mất khách tiềm năng vì trả lời chậm: biến mỗi lượt điền biểu mẫu mới thành một giao dịch và gửi phản hồi đầu tiên trong vòng một giờ.
• Báo cho khách trước khi họ hỏi: cảnh báo họ khi một bưu kiện bị trễ. Việc gửi lại hàng chờ bạn đồng ý.
Còn nhiều việc có sẵn khác: đặt lịch, biên nhận và giữ chân khách hàng muốn hủy. Mọi giới hạn đều do bạn thay đổi.

NHỮNG GÌ BẠN THẤY
• Đang chờ bạn: những gì đang chờ bạn đồng ý.
• Sổ ghi: mọi việc các taf của bạn đã làm, mới nhất trước, kèm biên nhận cho mỗi hành động đã được thực hiện.
• Trò chuyện: hỏi một taf xem nó đã làm gì, hoặc bảo nó làm khác đi, và theo dõi công việc của nó khi đang diễn ra.
• Bạn quyết định điều gì thực sự đã xảy ra: khi một ứng dụng không thể xác nhận khoản thanh toán đã thành công, tafs hỏi bạn “Việc này có xảy ra không?” Không có gì được tính là xong dựa trên phỏng đoán.
• Trên đồng hồ Wear OS, thẻ thông tin tafs cho biết có bao nhiêu lượt gọi đang giữ cần bạn khi đồng hồ đã mở khóa, và mở tafs trên đồng hồ.

DỮ LIỆU CỦA BẠN
taf không bao giờ thấy mật khẩu hay token của bạn. Các phê duyệt được ký bằng một khóa lưu trong phần cứng bảo mật của điện thoại. “Đóng băng” dừng một taf, hoặc tất cả, chỉ với một lần chạm. Không quảng cáo, không trình theo dõi. Xóa tài khoản trong ứng dụng, tại mục “Tài khoản”, hoặc xem kiff.dev/vi/tafs/privacy#rights.

GÓI DỊCH VỤ
Solo, với 500 tín dụng mỗi tháng, và các gói tín dụng không bao giờ hết hạn, cả hai đều mua trong ứng dụng qua Google Play. Mỗi lần chạy của một taf dùng tín dụng cho AI mà nó đã dùng. Một lần kiểm tra yên lặng, khi không có gì mới, không tốn gì. Coach được bao gồm: đủ để thiết lập khoảng 4 việc mới mỗi tháng. Quá mức đó, sự trợ giúp của Coach dùng tín dụng của bạn. Không có bản dùng thử miễn phí. Gói dịch vụ và giá: kiff.dev/tafs

Điều khoản tafs: https://kiff.dev/vi/tafs/terms
Quyền riêng tư: https://kiff.dev/vi/tafs/privacy
```

### Traditional Chinese (zh-Hant) · Google Play `zh-TW` and `zh-HK`

**Title** (13/30): tafs：企業 AI 代理

**Short description** (31/80): 把退款、發票和潛在客戶交給 AI 代理處理。掌控權仍在您手中。

**Full description** (1286/4000):

```
它們 taf，您 kiff。
自動化您的業務，同時不失掌控。

每天都有同樣的工作堆積起來。退款拖過一夜，可能演變成爭議退款（chargeback），即使您勝訴，也可能要支付一筆手續費。拖欠付款的人依然拖欠。等了一天的潛在客戶，會向別家購買。

有了 tafs，您就能把這些工作交出去。用您自己的話告訴 Coach 要做什麼，或挑選一個現成的工作。Coach 是 tafs 中的 AI 助理，它會連接您的應用程式並建立一個 taf：一個 AI 代理，也就是 AI 隊友，每天執行這項工作，讓您把時間花在真正喜歡的工作上。

為什麼您可以放心交給它
每個 taf 都在您簽署的 Card 範圍內工作：哪些事它自行處理，哪些事先問您，哪些事它絕不做。每個動作在送達您的應用程式之前，都會由 KIFF 在 AI 之外依照其 Card 檢查。任何電子郵件詭計或巧妙的提示詞，都無法讓它越過您的限制。任何重大事項都會等您在手機上以指紋或臉孔同意。沒有回應就表示不同意。

今天就能交出去的工作
• 退款不再拖過夜：回覆客服佇列中的退款請求，並在 Card 範圍內退款，例如每筆最多 €150、每天最多 €2,000。
• 不必追討就能收款：依排程提醒客戶逾期發票，且不會移動任何款項。
• 不再因回覆太慢而失去潛在客戶：將每筆新的表單填寫轉為一筆商機，並在一小時內寄出第一封回覆。
• 在客戶詢問之前告訴他們：包裹延誤時通知他們。重新寄送需等您同意。
更多工作已準備就緒：預約、收據，以及挽留要取消的客戶。每個限制都可以由您更改。

您會看到什麼
• 等您處理：等待您同意的事項。
• 紀錄：您的 taf 做過的每件事，最新的排在最前面，每個已完成的動作都附有收據。
• 對話：問 taf 它做了什麼，或告訴它哪些事要換個方式做，並在進行中查看它的工作。
• 由您決定實際發生了什麼：當應用程式無法確認付款是否成功時，tafs 會問您「這件事發生了嗎？」任何事都不會憑猜測算作完成。
• 在 Wear OS 手錶上，tafs 資訊方塊會在手錶解鎖時顯示有多少已保留的呼叫需要您處理，並在手錶上開啟 tafs。

您的資料
taf 永遠看不到您的密碼或權杖。核准會以存放在您手機安全硬體中的金鑰簽署。「凍結」只需輕觸一下，就能停止一個 taf 或全部 taf。沒有廣告，沒有追蹤器。您可以在應用程式的「帳號」中刪除帳號，或前往 kiff.dev/zh/tafs/privacy#rights。

方案
Solo 每月含 500 點數，另有永不過期的點數包，兩者都在應用程式內透過 Google Play 購買。taf 每次執行都會依所用的 AI 消耗點數。沒有新狀況時的安靜檢查不收費。內含 Coach：足以每月設定約 4 項新工作。超過之後，Coach 的協助會使用您的點數。沒有免費試用。方案與價格：kiff.dev/tafs

tafs 條款：https://kiff.dev/zh/tafs/terms
隱私權：https://kiff.dev/zh/tafs/privacy
```
