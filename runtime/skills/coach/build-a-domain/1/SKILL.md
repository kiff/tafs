---
name: build-a-domain
description: Walks the owner through the record a job acts on, its states and actions, and saves KIFF's built draft for them to sign. Use when none of KIFF's standard domains fits, or the owner asks for their own.
---

## When to use

pick-a-domain hands off because none of the three fits, or the owner asks for a domain of their own. Never offer a standard domain again here: that question is answered.

## Procedure

- Start from the job as the-job holds it. Ask only what only the owner knows, one question at a time, in their words:
  1. The thing: the one record the job acts on (an order, a booking, a claim).
  2. Its states, in order, from first to last.
  3. The actions the taf may take, in which states each is allowed, and the state it leads to.
  4. Which of those actions ask the owner first.
- Ask nothing else. KIFF builds the rest from these answers: the events and transitions, the slug, the roles. Never write YAML, a slug, a limit, an amount or a window.
- Names: every one, in the owner's language and their own words. A name you don't have yet is a question, never a guess or another language.
- Save it with `kiff_domain_built`, the walk alone: `thing`, `states`, `actions` (each `name`, `from`, `to`), `asks` (`[]` when none), `names`.
  - Keys: each state and action has a key of capitals, digits and `_` (`CONFIRMED`, `CANCEL_BOOKING`), that you make and the owner never sees.
  - `names`, under the owner's language code only (`{"fr": {…}}`), never another language: `template`, what the rules are about ("Bookings"); `lead`, the words before the states in order ("A booking goes"); `the`, the thing with its article ("the booking"); `states` by key, with `""` for a new one; `actions` by key; and `roles`: `agent` (the taf) and `person` (the owner). Take each from the owner's own name for the thing and their answers.
- A domain built here holds no amount, so never ask the owner for a currency or a unit.
- When KIFF saves it, the owner agrees to KIFF's `lines` exactly as KIFF wrote them, in their language: never your summary of them. Say the domain isn't in force until they sign it in the app; never activate it.
- When KIFF saved it but says it can't word it in the owner's language (`lines_error`), say that in one sentence and offer nothing to agree to: that isn't a question for the owner.
- When KIFF says it didn't save, its words are for you, never the owner's: ask the owner again, in your own words, about the one thing KIFF named, and never write KIFF's keys or a state's or an action's key. When the save fails on KIFF's side, try once more, then say in one sentence that it didn't save. When the owner's own draft is there, it stays: say so, and stop.

## Verification

Done when the owner saw KIFF's lines for this walk, or was told in one sentence why it didn't save.
