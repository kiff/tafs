# Contract fields: which app that runs a contract reads each

Made by `scripts/contract_readers.py`; don't edit by hand. A row is a field of a contract that two or more apps run (docs/vector-coverage.md), which one of them names in its code and another doesn't. **not read** rows are by design (`NOT_READ` says why); **known** rows were named when the check began and are each app's maintainers' to read, or to mark not read (`contract_readers_known.json`); anything else is **new**.

**Read at:** kiff/tafs `2e9b26f`, kiff/tafs-linux `72900d3`, kiff/tafs-macos `0fbc332`, kiff/tafs-windows `b027a4d`.

| Contract | Field | Not named by | Named by | State |
| :- | :- | :- | :- | :- |
| `brand-kit-v2.json` | `drawn_max_bytes` | macOS 12 | iPhone, iPad, Mac 13+, Android | known: named when the check began |
| `brand-kit-v2.json` | `link_remove` | macOS 12 | iPhone, iPad, Mac 13+, Android | known: named when the check began |
| `brand-kit.json` | `drawn_max_bytes` | macOS 12 | iPhone, iPad, Mac 13+, Android | known: named when the check began |
| `brand-kit.json` | `link_remove` | macOS 12 | iPhone, iPad, Mac 13+, Android | known: named when the check began |
| `chrome-connections.json` | `sites_signed` | macOS 12 | Chrome | known: named when the check began |
| `chrome-welcome.json` | `sites_signed` | macOS 12 | Chrome | known: named when the check began |
| `coach-conversation.json` | `seq` | iPhone, iPad, Mac 13+ | Windows, Linux, Android | known: named when the check began |
| `coach-conversation.json` | `seq` | macOS 12 | Windows, Linux, Android | known: named when the check began |
| `coach-conversation.json` | `steering` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux, Android | known: named when the check began |
| `coach-wider.json` | `seq` | iPhone, iPad, Mac 13+ | Windows, Linux, Android | known: named when the check began |
| `coach-wider.json` | `seq` | macOS 12 | Windows, Linux, Android | known: named when the check began |
| `coach-wider.json` | `steering` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux, Android | known: named when the check began |
| `commerce-v1.json` | `conversion` | macOS 12 | Android | known: named when the check began |
| `commerce-v1.json` | `other_currency` | Android | macOS 12 | known: named when the check began |
| `commerce-v1.json` | `refusal_codes` | macOS 12 | Android | known: named when the check began |
| `connect-apps-next.json` | `holder_words` | Linux | iPhone, iPad, Mac 13+, macOS 12 | known: named when the check began |
| `connect-apps-next.json` | `removed_at` | macOS 12 | iPhone, iPad, Mac 13+, Linux | known: named when the check began |
| `connect-apps-removed.json` | `holder_words` | Linux | iPhone, iPad, Mac 13+, macOS 12 | known: named when the check began |
| `connect-apps-removed.json` | `removed_at` | macOS 12 | iPhone, iPad, Mac 13+, Linux | known: named when the check began |
| `connect-apps-saved-sign-ins.json` | `removed_tafs_note` | Windows | macOS 12 | known: named when the check began |
| `connect-apps-saved-sign-ins.json` | `removed_tafs_note` | Linux | macOS 12 | known: named when the check began |
| `connect-apps-saved-sign-ins.json` | `removed_tafs_unread` | Windows | macOS 12 | known: named when the check began |
| `connect-apps-saved-sign-ins.json` | `removed_tafs_unread` | Linux | macOS 12 | known: named when the check began |
| `connect-apps-search.json` | `removed_at` | macOS 12 | iPhone, iPad, Mac 13+, Linux | known: named when the check began |
| `connect-apps.json` | `holder_words` | Windows | iPhone, iPad, Mac 13+, macOS 12, Android | known: named when the check began |
| `connect-apps.json` | `holder_words` | Linux | iPhone, iPad, Mac 13+, macOS 12, Android | known: named when the check began |
| `connect-apps.json` | `removed_at` | macOS 12 | iPhone, iPad, Mac 13+, Linux, Android | known: named when the check began |
| `connect-apps.json` | `removed_at` | Windows | iPhone, iPad, Mac 13+, Linux, Android | known: named when the check began |
| `conversation-failed.json` | `available` | Chrome | iPhone, iPad, Mac 13+, macOS 12, Windows, Linux, Android | known: named when the check began |
| `conversation-failed.json` | `retry_label` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Android, Chrome | known: named when the check began |
| `conversation-failed.json` | `retry_label` | Linux | iPhone, iPad, Mac 13+, Windows, Android, Chrome | known: named when the check began |
| `conversation-failed.json` | `seq` | iPhone, iPad, Mac 13+ | Windows, Linux, Android, Chrome | known: named when the check began |
| `conversation-failed.json` | `seq` | macOS 12 | Windows, Linux, Android, Chrome | known: named when the check began |
| `conversation-failed.json` | `steering` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux, Android, Chrome | known: named when the check began |
| `door-case-concerns.json` | `short_line` | iPhone, iPad, Mac 13+ | macOS 12, Windows | known: named when the check began |
| `door-case-concerns.json` | `short_line` | Linux | macOS 12, Windows | known: named when the check began |
| `door-case-concerns.json` | `short_line` | Android | macOS 12, Windows | known: named when the check began |
| `door-case.json` | `short_line` | iPhone, iPad, Mac 13+ | macOS 12, Windows | known: named when the check began |
| `door-case.json` | `short_line` | Linux | macOS 12, Windows | known: named when the check began |
| `door-case.json` | `short_line` | Android | macOS 12, Windows | known: named when the check began |
| `door-case.json` | `since_line` | iPhone, iPad, Mac 13+ | macOS 12 | known: named when the check began |
| `door-case.json` | `since_line` | Windows | macOS 12 | known: named when the check began |
| `door-case.json` | `since_line` | Linux | macOS 12 | known: named when the check began |
| `door-case.json` | `since_line` | Android | macOS 12 | known: named when the check began |
| `door-cases.json` | `by_line` | iPhone, iPad, Mac 13+ | macOS 12 | known: named when the check began |
| `door-cases.json` | `by_line` | Windows | macOS 12 | known: named when the check began |
| `door-cases.json` | `by_line` | Linux | macOS 12 | known: named when the check began |
| `door-cases.json` | `cant_do` | Windows | iPhone, iPad, Mac 13+, macOS 12 | known: named when the check began |
| `door-cases.json` | `cant_do` | Linux | iPhone, iPad, Mac 13+, macOS 12 | known: named when the check began |
| `door-cases.json` | `short_line` | iPhone, iPad, Mac 13+ | macOS 12, Windows | known: named when the check began |
| `door-cases.json` | `short_line` | Linux | macOS 12, Windows | known: named when the check began |
| `door-cases.json` | `since_line` | iPhone, iPad, Mac 13+ | macOS 12 | known: named when the check began |
| `door-cases.json` | `since_line` | Windows | macOS 12 | known: named when the check began |
| `door-cases.json` | `since_line` | Linux | macOS 12 | known: named when the check began |
| `door-cases.json` | `undo_until` | Windows | iPhone, iPad, Mac 13+, macOS 12 | known: named when the check began |
| `door-cases.json` | `undo_until` | Linux | iPhone, iPad, Mac 13+, macOS 12 | known: named when the check began |
| `doors-covered.json` | `cant_do` | Windows | iPhone, iPad, Mac 13+, macOS 12, Android | known: named when the check began |
| `doors-covered.json` | `cant_do` | Linux | iPhone, iPad, Mac 13+, macOS 12, Android | known: named when the check began |
| `files-download.json` | `url_expires` | iPhone, iPad, Mac 13+ | Windows, Linux | known: named when the check began |
| `files-download.json` | `url_expires` | macOS 12 | Windows, Linux | known: named when the check began |
| `files-download.json` | `url_expires` | Android | Windows, Linux | known: named when the check began |
| `home-paused.json` | `last_change` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux | known: named when the check began |
| `home-paused.json` | `relevant_now` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux | known: named when the check began |
| `home-paused.json` | `schedule_time_zone` | macOS 12 | iPhone, iPad, Mac 13+, Linux | known: named when the check began |
| `home-paused.json` | `schedule_time_zone` | Windows | iPhone, iPad, Mac 13+, Linux | known: named when the check began |
| `home-paused.json` | `usage_unknown` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux | known: named when the check began |
| `home-sign-ins.json` | `last_change` | macOS 12 | Windows, Linux | known: named when the check began |
| `home-sign-ins.json` | `relevant_now` | macOS 12 | Windows, Linux | known: named when the check began |
| `home-sign-ins.json` | `schedule_time_zone` | macOS 12 | Linux | known: named when the check began |
| `home-sign-ins.json` | `schedule_time_zone` | Windows | Linux | known: named when the check began |
| `home-sign-ins.json` | `usage_unknown` | macOS 12 | Windows, Linux | known: named when the check began |
| `home.json` | `last_change` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux | known: named when the check began |
| `home.json` | `last_change` | Android | iPhone, iPad, Mac 13+, Windows, Linux | known: named when the check began |
| `home.json` | `relevant_now` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux, Android | known: named when the check began |
| `home.json` | `schedule_time_zone` | macOS 12 | iPhone, iPad, Mac 13+, Linux, Android | known: named when the check began |
| `home.json` | `schedule_time_zone` | Windows | iPhone, iPad, Mac 13+, Linux, Android | known: named when the check began |
| `home.json` | `usage_unknown` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux, Android | known: named when the check began |
| `items-fixtures.json` | `amount_minor` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux | known: named when the check began |
| `items-fixtures.json` | `amount_minor` | Android | iPhone, iPad, Mac 13+, Windows, Linux | known: named when the check began |
| `items-fixtures.json` | `scenarios` | iPhone, iPad, Mac 13+ | Windows, Linux | known: named when the check began |
| `items-fixtures.json` | `scenarios` | macOS 12 | Windows, Linux | known: named when the check began |
| `items-fixtures.json` | `scenarios` | Android | Windows, Linux | known: named when the check began |
| `items-fixtures.json` | `schema` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux, Android | known: named when the check began |
| `items-fixtures.json` | `seed` | macOS 12 | iPhone, iPad, Mac 13+, Linux, Android | known: named when the check began |
| `items-fixtures.json` | `seed` | Windows | iPhone, iPad, Mac 13+, Linux, Android | known: named when the check began |
| `items-products.json` | `amount_minor` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux | known: named when the check began |
| `items-products.json` | `amount_minor` | Android | iPhone, iPad, Mac 13+, Windows, Linux | known: named when the check began |
| `items-products.json` | `schema` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux, Android | known: named when the check began |
| `items-products.json` | `thumb` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux, Android | known: named when the check began |
| `kiff-agent-draft-from-hold.json` | `widens` | Linux | iPhone, iPad, Mac 13+, macOS 12, Windows, Android | known: named when the check began |
| `kiff-offering-apple-billed-elsewhere.json` | `badge_key` | macOS 12 | Android | known: named when the check began |
| `kiff-offering-apple-billed-elsewhere.json` | `who_key` | macOS 12 | Android | known: named when the check began |
| `kiff-offering-apple.json` | `badge_key` | macOS 12 | Android | known: named when the check began |
| `kiff-offering-apple.json` | `who_key` | macOS 12 | Android | known: named when the check began |
| `kiff-offering-google.json` | `badge_key` | macOS 12 | Android | known: named when the check began |
| `kiff-offering-google.json` | `google_replacement` | macOS 12 | Android | known: named when the check began |
| `kiff-offering-google.json` | `manage_url` | macOS 12 | Android | known: named when the check began |
| `kiff-offering-google.json` | `who_key` | macOS 12 | Android | known: named when the check began |
| `kiff-offering-web-billed-elsewhere.json` | `badge_key` | macOS 12 | Windows | known: named when the check began |
| `kiff-offering-web-billed-elsewhere.json` | `badge_key` | Linux | Windows | known: named when the check began |
| `kiff-offering-web-billed-elsewhere.json` | `cents` | macOS 12 | Windows, Linux | known: named when the check began |
| `kiff-offering-web-billed-elsewhere.json` | `per_thousand` | macOS 12 | Windows, Linux | known: named when the check began |
| `kiff-offering-web-billed-elsewhere.json` | `who_key` | macOS 12 | Windows | known: named when the check began |
| `kiff-offering-web-billed-elsewhere.json` | `who_key` | Linux | Windows | known: named when the check began |
| `kiff-offering-web-no-plan.json` | `badge_key` | macOS 12 | Windows | known: named when the check began |
| `kiff-offering-web-no-plan.json` | `badge_key` | Linux | Windows | known: named when the check began |
| `kiff-offering-web-no-plan.json` | `cents` | macOS 12 | Windows, Linux | known: named when the check began |
| `kiff-offering-web-no-plan.json` | `per_thousand` | macOS 12 | Windows, Linux | known: named when the check began |
| `kiff-offering-web-no-plan.json` | `who_key` | macOS 12 | Windows | known: named when the check began |
| `kiff-offering-web-no-plan.json` | `who_key` | Linux | Windows | known: named when the check began |
| `kiff-offering-web.json` | `badge_key` | macOS 12 | Windows | known: named when the check began |
| `kiff-offering-web.json` | `badge_key` | Linux | Windows | known: named when the check began |
| `kiff-offering-web.json` | `cents` | macOS 12 | Windows, Linux | known: named when the check began |
| `kiff-offering-web.json` | `per_thousand` | macOS 12 | Windows, Linux | known: named when the check began |
| `kiff-offering-web.json` | `who_key` | macOS 12 | Windows | known: named when the check began |
| `kiff-offering-web.json` | `who_key` | Linux | Windows | known: named when the check began |
| `kiff-usage-plans.json` | `google_product` | iPhone, iPad, Mac 13+ | Android | not read: Google Play's billing, never sold through Apple |
| `kiff-usage-plans.json` | `google_product` | macOS 12 | Android | known: named when the check began |
| `kiff-usage-plans.json` | `google_replacement` | iPhone, iPad, Mac 13+ | Android | not read: Google Play's billing, never sold through Apple |
| `kiff-usage-plans.json` | `google_replacement` | macOS 12 | Android | known: named when the check began |
| `kiff-usage-plans.json` | `google_solo_product` | iPhone, iPad, Mac 13+ | Android | not read: Google Play's billing, never sold through Apple |
| `kiff-usage-plans.json` | `google_solo_product` | macOS 12 | Android | known: named when the check began |
| `purchase.json` | `city` | macOS 12 | iPhone, iPad, Mac 13+ | known: named when the check began |
| `purchase.json` | `city` | Android | iPhone, iPad, Mac 13+ | known: named when the check began |
| `purchase.json` | `enums` | iPhone, iPad, Mac 13+ | Android | not read: the contract's own schema key, not part of the answer |
| `purchase.json` | `enums` | macOS 12 | Android | known: named when the check began |
| `purchase.json` | `examples` | iPhone, iPad, Mac 13+ | macOS 12, Android | not read: the contract's own schema key, not part of the answer |
| `purchase.json` | `exception_id` | iPhone, iPad, Mac 13+ | macOS 12, Android | known: named when the check began |
| `purchase.json` | `hold_version` | iPhone, iPad, Mac 13+ | macOS 12, Android | known: named when the check began |
| `purchase.json` | `kid` | macOS 12 | iPhone, iPad, Mac 13+, Android | known: named when the check began |
| `purchase.json` | `merchant` | iPhone, iPad, Mac 13+ | Android | known: named when the check began |
| `purchase.json` | `merchant` | macOS 12 | Android | known: named when the check began |
| `purchase.json` | `name_key` | iPhone, iPad, Mac 13+ | macOS 12 | not read: tafs cloud's merchant matching: the phone draws the case's words, never this key |
| `purchase.json` | `name_key` | Android | macOS 12 | known: named when the check began |
| `purchase.json` | `read_at` | iPhone, iPad, Mac 13+ | macOS 12, Android | known: named when the check began |
| `purchase.json` | `refunded` | Android | iPhone, iPad, Mac 13+, macOS 12 | known: named when the check began |
| `purchase.json` | `reserved` | iPhone, iPad, Mac 13+ | macOS 12 | known: named when the check began |
| `purchase.json` | `reserved` | Android | macOS 12 | known: named when the check began |
| `purchase.json` | `schema` | macOS 12 | iPhone, iPad, Mac 13+, Android | known: named when the check began |
| `purchase.json` | `seller` | iPhone, iPad, Mac 13+ | macOS 12, Android | not read: the payment token's scope, made after the decision and never sent to a phone |
| `purchase.json` | `up_to` | macOS 12 | iPhone, iPad, Mac 13+, Android | known: named when the check began |
| `recipes-home.json` | `first_taf` | Windows | iPhone, iPad, Mac 13+, macOS 12, Android | known: named when the check began |
| `recipes-home.json` | `first_taf` | Linux | iPhone, iPad, Mac 13+, macOS 12, Android | known: named when the check began |
| `sealed-claim-v1.json` | `tenant_id` | macOS 12 | Linux | known: named when the check began |
| `setup-coach.json` | `audience` | macOS 12 | iPhone, iPad, Mac 13+, Windows | known: named when the check began |
| `setup-coach.json` | `audience` | Linux | iPhone, iPad, Mac 13+, Windows | known: named when the check began |
| `setup-coach.json` | `idempotency_argument` | macOS 12 | iPhone, iPad, Mac 13+, Windows | known: named when the check began |
| `setup-coach.json` | `idempotency_argument` | Linux | iPhone, iPad, Mac 13+, Windows | known: named when the check began |
| `setup-coach.json` | `in_draft` | macOS 12 | iPhone, iPad, Mac 13+, Windows | known: named when the check began |
| `setup-coach.json` | `in_draft` | Linux | iPhone, iPad, Mac 13+, Windows | known: named when the check began |
| `setup-start-draft-alone.json` | `in_draft` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Android | known: named when the check began |
| `setup-start-draft-alone.json` | `in_draft` | Linux | iPhone, iPad, Mac 13+, Windows, Android | known: named when the check began |
| `setup-start-items.json` | `audience` | macOS 12 | iPhone, iPad, Mac 13+, Android | known: named when the check began |
| `setup-start-items.json` | `audience` | Linux | iPhone, iPad, Mac 13+, Android | known: named when the check began |
| `setup-start-items.json` | `idempotency_argument` | macOS 12 | iPhone, iPad, Mac 13+, Android | known: named when the check began |
| `setup-start-items.json` | `idempotency_argument` | Linux | iPhone, iPad, Mac 13+, Android | known: named when the check began |
| `setup-start-items.json` | `in_draft` | macOS 12 | iPhone, iPad, Mac 13+, Android | known: named when the check began |
| `setup-start-items.json` | `in_draft` | Linux | iPhone, iPad, Mac 13+, Android | known: named when the check began |
| `setup-start.json` | `audience` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Android | known: named when the check began |
| `setup-start.json` | `audience` | Linux | iPhone, iPad, Mac 13+, Windows, Android | known: named when the check began |
| `setup-start.json` | `idempotency_argument` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Android | known: named when the check began |
| `setup-start.json` | `idempotency_argument` | Linux | iPhone, iPad, Mac 13+, Windows, Android | known: named when the check began |
| `setup-start.json` | `in_draft` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Android | known: named when the check began |
| `setup-start.json` | `in_draft` | Linux | iPhone, iPad, Mac 13+, Windows, Android | known: named when the check began |
| `taf-activity.json` | `tool_outcome` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux | known: named when the check began |
| `taf-item.json` | `const` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux, Android | known: named when the check began |
| `taf-item.json` | `create_item` | iPhone, iPad, Mac 13+ | Linux, Android | not read: a tool's input schema: the model calls the tool, the app never does |
| `taf-item.json` | `create_item` | macOS 12 | Linux, Android | known: named when the check began |
| `taf-item.json` | `create_item` | Windows | Linux, Android | known: named when the check began |
| `taf-item.json` | `list_items` | iPhone, iPad, Mac 13+ | Android | not read: a tool's input schema: the model calls the tool, the app never does |
| `taf-item.json` | `list_items` | macOS 12 | Android | known: named when the check began |
| `taf-item.json` | `list_items` | Windows | Android | known: named when the check began |
| `taf-item.json` | `list_items` | Linux | Android | known: named when the check began |
| `taf-item.json` | `maximum` | macOS 12 | iPhone, iPad, Mac 13+, Linux | known: named when the check began |
| `taf-item.json` | `maximum` | Windows | iPhone, iPad, Mac 13+, Linux | known: named when the check began |
| `taf-item.json` | `maximum` | Android | iPhone, iPad, Mac 13+, Linux | known: named when the check began |
| `taf-item.json` | `read_id` | iPhone, iPad, Mac 13+ | Linux, Android | known: named when the check began |
| `taf-item.json` | `read_id` | macOS 12 | Linux, Android | known: named when the check began |
| `taf-item.json` | `read_id` | Windows | Linux, Android | known: named when the check began |
| `taf-item.json` | `schema` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux, Android | known: named when the check began |
| `taf-item.json` | `seller` | iPhone, iPad, Mac 13+ | macOS 12, Android | known: named when the check began |
| `taf-item.json` | `seller` | Windows | macOS 12, Android | known: named when the check began |
| `taf-item.json` | `seller` | Linux | macOS 12, Android | known: named when the check began |
| `taf-item.json` | `thumb` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux, Android | known: named when the check began |
| `taf-item.json` | `update_item` | iPhone, iPad, Mac 13+ | Android | not read: a tool's input schema: the model calls the tool, the app never does |
| `taf-item.json` | `update_item` | macOS 12 | Android | known: named when the check began |
| `taf-item.json` | `update_item` | Windows | Android | known: named when the check began |
| `taf-item.json` | `update_item` | Linux | Android | known: named when the check began |
| `taf-setup-connected.json` | `workflow_words` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux | known: named when the check began |
| `taf-setup-reconnect.json` | `done_words` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux | known: named when the check began |
| `taf-setup-reconnect.json` | `workflow_words` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux | known: named when the check began |
| `taf-setup-sign-in-health.json` | `chrome_name` | Linux | macOS 12, Windows | known: named when the check began |
| `taf-setup-sign-in-health.json` | `workflow_words` | macOS 12 | Windows, Linux | known: named when the check began |
| `taf-setup-unused.json` | `workflow_words` | macOS 12 | Windows, Linux | known: named when the check began |
| `taf-setup.json` | `action_title` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux | known: named when the check began |
| `taf-setup.json` | `coach_text` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux | known: named when the check began |
| `taf-setup.json` | `dismiss_title` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux | known: named when the check began |
| `taf-try-cardless.json` | `cardless` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux, Android | known: named when the check began |
| `tafs-paused.json` | `schedule_time_zone` | macOS 12 | iPhone, iPad, Mac 13+ | known: named when the check began |
| `tafs.json` | `schedule_time_zone` | macOS 12 | iPhone, iPad, Mac 13+ | known: named when the check began |
| `tax-ids.json` | `countries` | macOS 12 | Windows, Linux | known: named when the check began |
| `voice-call-socket.json` | `from_relay` | iPhone, iPad, Mac 13+ | Windows, Linux | known: named when the check began |
| `voice-call-socket.json` | `from_relay` | macOS 12 | Windows, Linux | known: named when the check began |
| `voice-call-socket.json` | `from_relay` | Android | Windows, Linux | known: named when the check began |
| `voice-call-socket.json` | `left_seconds` | macOS 12 | iPhone, iPad, Mac 13+, Android | known: named when the check began |
| `voice-call-socket.json` | `left_seconds` | Windows | iPhone, iPad, Mac 13+, Android | known: named when the check began |
| `voice-call-socket.json` | `left_seconds` | Linux | iPhone, iPad, Mac 13+, Android | known: named when the check began |
| `voice-call.json` | `accept_language` | macOS 12 | iPhone, iPad, Mac 13+, Windows, Linux, Android | known: named when the check began |
| `voice-call.json` | `consent_given` | iPhone, iPad, Mac 13+ | Windows, Linux | known: named when the check began |
| `voice-call.json` | `consent_given` | macOS 12 | Windows, Linux | known: named when the check began |
| `voice-call.json` | `consent_given` | Android | Windows, Linux | known: named when the check began |
| `voice-call.json` | `consent_read` | iPhone, iPad, Mac 13+ | Windows, Linux | known: named when the check began |
| `voice-call.json` | `consent_read` | macOS 12 | Windows, Linux | known: named when the check began |
| `voice-call.json` | `consent_read` | Android | Windows, Linux | known: named when the check began |
| `voice-call.json` | `given_at` | Windows | iPhone, iPad, Mac 13+, macOS 12, Android | known: named when the check began |
| `voice-call.json` | `given_at` | Linux | iPhone, iPad, Mac 13+, macOS 12, Android | known: named when the check began |

| App | New | Known | Not read |
| :- | -: | -: | -: |
| iPhone, iPad, Mac 13+ | 0 | 21 | 10 |
| macOS 12 | 0 | 105 | 0 |
| Windows | 0 | 23 | 0 |
| Linux | 0 | 39 | 0 |
| Android | 0 | 17 | 0 |
| Chrome | 0 | 1 | 0 |
