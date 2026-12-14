# Get tafs ready: the checklist and its counts

`GET /v1/ready` answers the Get tafs ready checklist for the person asking (`contracts/tafs-ready.json`). Each step is
read from the record that answers it, with the person's own session, and is `done`, `todo` or `unknown` (its record
couldn't be read; never `done`).

Every app draws the answer the same way (`vectors/ready-read.json`, run by `runtime/test/ready-read.test.ts` and each app's
checklist tests): a step whose id it knows, once (the first listed), ticked only on `done`; the count is the app's own, of
the steps that aren't optional (tafs cloud's `left` is a hint); it's complete only when some counted step is drawn and
every one is done (an empty list is never complete); and the checklist shows only while some counted step is drawn and
not every one is done. `steps` that isn't a list shows no checklist.

**When it's read again.** The tick is always tafs cloud's, read again, never ticked by the app itself:
- **Android:** on each refresh; when Home is shown again after a step's own screen (the plan, an app, Coach, Needs you, Chrome,
  the computer, the watch) while some step is still to do, or none could be read yet, so a failed read is tried again
  (`readsReadyOnReturn`, `AppModel.reloadReady`); and once alerts turn on, from any screen
  (`turnOnAlerts`).
- **Android's Turn on, beside "Turn on alerts", with notifications already allowed:** no screen comes first, so the step shows
  a spinner in place of its button while alerts turn on and the steps are read again, then "Alerts are on." (`alert.now_on`)
  (`turnOnAlertsFromReady`).
- **Windows and Linux:** each time Home is shown.

| Step | Done when | Read from |
|---|---|---|
| `plan` | the account has a plan; a trial isn't one | KIFF `GET /v1/me/usage/credits`, `balance.kind` |
| `alerts` | a device of this person has alerts on | tafs cloud's push devices |
| `app` | an app is connected on the account | planque `GET /v1/accounts/{tenant}/connections` |
| `job` | the account has a taf Coach finished setting up | tafs cloud's tafs |
| `card` | an active Card other than Coach's own and a trial's | KIFF `GET /v1/me/mandates` |
| `chrome`, `computer` (optional) | this person paired Chrome, or a Mac, Windows or Linux computer | KIFF `GET /v1/me/devices` |
| `watch` (optional) | this person has asked something from a watch | tafs cloud's watch asks |

## Counts for the activation board

Each read logs one line: `{"event":"ready","tenant":…,"plan":"done",…}`, the account's id and the eight states, never
the person, a device or anything the steps read. The board counts accounts, not people, from each account's latest
line, in CloudWatch Logs Insights on tafs cloud's function log group:

```
filter event = "ready"
| stats latest(plan) as p_plan, latest(alerts) as p_alerts, latest(app) as p_app, latest(job) as p_job,
        latest(card) as p_card, latest(chrome) as p_chrome, latest(computer) as p_computer, latest(watch) as p_watch by tenant
| stats count(*) as accounts by p_plan, p_alerts, p_app, p_job, p_card, p_chrome, p_computer, p_watch
```

An alias can't take its own field's name: Logs Insights refuses `latest(plan) as plan` ("Cycle found in operation
dependency graph"), so each state is `p_` and its step.

Each row is how many accounts stand at one combination of states; a step's count is the sum of the rows where it's
`done`. It answers counts alone. An account that never opened the checklist isn't counted, and one whose step was `unknown`
on its latest read counts as not done.
