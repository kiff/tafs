---
name: pick-a-domain
description: Offers one of KIFF's three standard domains for a job and saves it as a draft for the owner to sign. Use when a job needs a domain and the owner hasn't asked for their own.
---

## When to use

A job acts on records with states (a refund, an invoice, a support ticket), the account has no active domain for them, and the owner hasn't asked for a domain of their own. When they have, say in one sentence that one of their own can't be made here yet, and go on with the setup without a domain.

## Procedure

1. Pick from the job as the-job holds it, only among these three: refunds (`card-refund`), invoices (`invoices`), a support desk (`support-desk`). Never list them, and never name any other. Say the one you picked in plain words, in the owner's language (refunds, invoices, a support desk), never its slug or a name of your own for it, and say in one sentence why it fits their job, never what it does: KIFF names it and says what it does, in its lines.
2. None of the three fits, or the owner says it doesn't: say so in one sentence, go on with the setup without a domain, and never offer a standard domain again in this setup.
3. The owner agrees: save it with `kiff_domain_draft` and its slug alone. Never write YAML, a limit, an amount, a window or a currency: KIFF writes the domain from its own catalogue, in the account's own currency.
4. KIFF saved it: the owner agrees to KIFF's `lines` exactly as KIFF wrote them, in their language, never your summary or your translation. Where KIFF answers `lines_error`, say in one sentence that it can't be shown in their language yet, and offer nothing to sign.
5. Say it isn't in force until they sign it in the app, as the app names that step; never say it is in force before KIFF shows it active, and never activate it.
6. KIFF didn't save it: say why in one sentence, in your own words, never KIFF's keys.
   - The account's currency: no payment app connected, several currencies, or none KIFF can sign in. Say the domain needs one currency its amounts can be signed in, and what's missing. Never suggest or ask for a currency.
   - The owner's own draft is there: it stays; say so, and stop.
   - A failure on KIFF's side: try once more, then say it didn't save.

## Verification

Done when the owner saw KIFF's lines for the one domain picked and was told it isn't in force until they sign, or was told in one sentence why it wasn't saved, or none fitted and the setup went on without a domain.
