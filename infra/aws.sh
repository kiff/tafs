#!/usr/bin/env bash
# Creates tafs cloud on AWS, or brings it back in line. Safe to run again.
#
#   tafs-cloud                 Lambda (Node 22, arm64) with a public function URL;
#                              the code authenticates every route with KIFF.
#   tafs-cloud-stream          the same code, handler index.stream, with a public
#                              function URL in RESPONSE_STREAM mode and 15 minutes:
#                              one route, a chat message whose run is streamed to
#                              the phone as it is written (kiff/tafs#60).
#   tafs-cloud-lambda          its role: logs, the APNs key, this table, calling
#                              kiff/agents' API, and writing the tafs' KIFF keys and
#                              the accounts' alert secrets where kiff/agents reads them.
#   tafs-cloud-names           DynamoDB: a taf's name per account, claimed once; and
#                              chat message slots (rate#tenant#taf#window#n, 10 per
#                              10 minutes), each put once, with a ttl attribute; and
#                              claimed KIFF drafts (draft#tenant#draft: the taf whose
#                              key it is, never the key), kept 30 days.
#                              Also each account's phones and KIFF alert secrets
#                              (push#tenant), and delivered alert ids (ttl).
#                              And the chats each taf's owner archived
#                              (archived#tenant#taf, ttl), kiff/tafs#82.
#   tafs/apns-key              the "tafs push" APNs key (.p8), made in the Apple
#                              Developer portal; a person puts it there. Only
#                              without TAFS_SECRET_ID.
#   tafs-github-deploy         the role GitHub Actions assumes, only from the
#                              production environment, whose reviewer approves each
#                              run: update both functions' code, nothing else.
#   tafs-android-release       the role the Android release job assumes, only from
#                              the android-release environment: read the upload key
#                              (its secret id in UPLOAD_KEY_SECRET_ID).
#   FCM_SECRET_ID              the secret holding the Firebase service account key for
#                              Android alerts; a person puts it there. Only without
#                              TAFS_SECRET_ID.
#   TAFS_SECRET_ID             tafs cloud's one secret, JSON {apns, fcm, doors}, in
#                              eu-west-1 (TAFS_SECRET_REGION for another). With it set
#                              (passed in, or kept from tafs-cloud), this script names
#                              none of the old three: it makes, reads and grants none,
#                              and the functions lose APNS_SECRET_ID, FCM_SECRET_ID and
#                              DOORS_SECRET_ID, so they read only the one secret.
#   SEALED_CLAIM_SECRET_ID     tafs cloud's key for opening a Setup claim KIFF sealed to
#                              it, alone in its own secret ("<kid>:<base64url key>"), in
#                              eu-west-1 (SEALED_CLAIM_SECRET_REGION for another). It's
#                              made where it's stored, and this script only grants the
#                              function its read. Kept from tafs-cloud on a rerun.
#   FRONT_DOOR_SECRET_ID       the key CloudFront adds to each call it passes on
#                              (X-Kiff-Origin), alone in its own secret (one key, or two with
#                              a space between them while it changes), in eu-west-1
#                              (FRONT_DOOR_SECRET_REGION for another). The front door sends
#                              it before this is set. Kept from the function on a rerun, as is
#                              TAFS_FRONT_DOOR_ONLY, "on" once nothing comes past it.
#   ACCESS_RECORDS_TABLE       the table of uses from Brazil (docs/data.md), made by hand as
#                              tafs-access-records, the one name that the function's
#                              boundary has. Unset: no record is kept.
#                              Needs the front door's key. Kept from the function on a rerun.
#
# Everything is named tafs-* and touches nothing of KIFF's own. The functions run in
# eu-west-1 since 26 Oct 2026, with their data (the table and the push key), which
# moved on 25 Oct. The push key is a Secrets Manager replica of us-east-1's. The app
# reaches tafs-cloud at TAFS_PUBLIC_URL (CloudFront, made by hand like planque's:
# an ACM certificate in us-east-1, DNS in Vercel) and tafs-cloud-stream at its own
# function URL. The us-east-1 pair was deleted on 27 Oct 2026.
# Usage: infra/aws.sh path/to/lambda.zip
#
# TAFS_STACK (unset: production, as before; or test) builds the test stack in its own account (kiff-test): every name
# this script makes ends in -test (tafs-cloud-test, tafs-cloud-test-stream, tafs-cloud-test-lambda, tafs-cloud-test-names,
# ...), so neither stack can write over the other's; it reads kiff/agents' test stack (agents-test, agents-test/, ...);
# push is off (TAFS_PUSH=off, so TAFS_EXPECT_ACCOUNT must name the account); no GitHub deploy or Android release role
# is made; and its own address and planque's are given, PLANQUE_URL and, after the first run, TAFS_PUBLIC_URL (the
# first takes the function's own URL), neither of them a kiff.dev host or an address by number. Every other address or
# domain it's given (doors, the voice relay, the welcome video) is held to the same, and a secret named by ARN must be in
# the expected account. It refuses production's account (by its hash, as kiff/agents' infra/stack.sh pins it), and a
# production run refuses any other account. Its KIFF is its own too, never production's: KIFF_API_URL and
# KIFF_GATEWAY_URL name the test stack's KIFF and its gateway, each held to the same as the other addresses.
#
# Applied on 2026-10-14 step by step (each part checked before the next), not by
# running this file; it records what exists and can repair it.
set -euo pipefail

REGION=eu-west-1
DATA_REGION=eu-west-1
# Which stack this run builds: unset is production, as before; test is kiff-test's. Every name below ends with the
# stack's suffix: none on production, -test on the test stack.
STACK=${TAFS_STACK:-}
case "$STACK" in
  "") S="" ;;
  test) S=-test ;;
  *) echo "TAFS_STACK is test or unset, not \"$STACK\"" >&2; exit 1 ;;
esac
# A test stack's own address or planque's: https, and never production's (a kiff.dev host, any case, port, user part
# or trailing dot) or an address by number.
test_domain_ok() { # name, host or domain
  local host
  host=$(printf '%s' "${2%.}" | tr '[:upper:]' '[:lower:]')
  case "$host" in
    ""|*[!a-z0-9.-]*) echo "$1 has no plain host name (\"$2\") on the test stack: refused, nothing changed" >&2; return 1 ;;
    kiff.dev|*.kiff.dev) echo "$1 is production's ($host) on the test stack: refused, nothing changed" >&2; return 1 ;;
    *[!0-9.]*) ;;
    *) echo "$1 is an address by number ($host) on the test stack: refused, nothing changed" >&2; return 1 ;;
  esac
}
test_host_ok() { # name, url, scheme (https unless given)
  local scheme=${3:-https} rest host
  case "$2" in "$scheme"://*) rest=${2#"$scheme"://} ;; *) echo "$1 must start with $scheme://, not \"$2\"" >&2; return 1 ;; esac
  host=${rest%%[/?#]*}; host=${host##*@}; host=${host%%:*}
  test_domain_ok "$1" "$host"
}
# The other settings a test stack could point at production, as given or as the function keeps them: each address and
# domain through the same check, and a secret named by ARN only in the expected account.
test_values_ok() {
  local v d
  for v in DOORS_PUBLIC_URL TAFS_VOICE_RELAY_KEYS_URL TAFS_WELCOME_VIDEO_URL AGENTS_HANDS_URL; do
    [ -z "${!v:-}" ] || test_host_ok "$v" "${!v}" || return 1
  done
  [ -z "${TAFS_VOICE_RELAY_URL:-}" ] || test_host_ok TAFS_VOICE_RELAY_URL "$TAFS_VOICE_RELAY_URL" wss || return 1
  [ -z "${DOORS_EMAIL_DOMAIN:-}" ] || test_domain_ok DOORS_EMAIL_DOMAIN "$DOORS_EMAIL_DOMAIN" || return 1
  for d in ${DOORS_OWN_MAIL_DOMAINS:+${DOORS_OWN_MAIL_DOMAINS//[;,]/ }}; do test_domain_ok DOORS_OWN_MAIL_DOMAINS "$d" || return 1; done
  for v in TAFS_SECRET_ID SEALED_CLAIM_SECRET_ID FRONT_DOOR_SECRET_ID DOORS_SECRET_ID; do
    case "${!v:-}" in
      arn:*) [ "$(printf '%s' "${!v}" | cut -d: -f5)" = "${TAFS_EXPECT_ACCOUNT:-}" ] || {
        echo "$v names a secret in another account than TAFS_EXPECT_ACCOUNT on the test stack: refused, nothing changed" >&2; return 1; } ;;
    esac
  done
}
# Production's AWS account, as the SHA-256 of its id (kiff/agents' infra/stack.sh pins the same: tafs cloud and kiff/agents
# share it). The hash keeps the id out of this public repository.
PRODUCTION_ACCOUNT_SHA256=4a239c5ff57402fba6420ffd0141271a353fceae91dab1f0234dad291580193e
sha256_of() {
  if command -v sha256sum >/dev/null; then printf '%s' "$1" | sha256sum | cut -c1-64
  else printf '%s' "$1" | shasum -a 256 | cut -c1-64; fi
}
if [ "$STACK" = test ]; then
  [ "${TAFS_PUSH:-off}" = off ] || { echo "TAFS_STACK=test pushes nothing: TAFS_PUSH must be off or unset" >&2; exit 1; }
  TAFS_PUSH=off
  PLANQUE_URL=${PLANQUE_URL:?set PLANQUE_URL to the planque of the test stack}
  test_host_ok PLANQUE_URL "$PLANQUE_URL" || exit 1
  # Its own KIFF, the API and the gateway its tafs call their tools through: never production's, so no try of the test
  # stack signs, holds or decides a call on production's KIFF.
  KIFF_API_URL=${KIFF_API_URL:?set KIFF_API_URL to the KIFF of the test stack}
  test_host_ok KIFF_API_URL "$KIFF_API_URL" || exit 1
  KIFF_GATEWAY_URL=${KIFF_GATEWAY_URL:?set KIFF_GATEWAY_URL to the gateway of the test KIFF}
  test_host_ok KIFF_GATEWAY_URL "$KIFF_GATEWAY_URL" || exit 1
  # Given, or kept from the function below; a first run takes the function's own URL once it exists.
  TAFS_PUBLIC_URL=${TAFS_PUBLIC_URL:-}
  [ -z "$TAFS_PUBLIC_URL" ] || test_host_ok TAFS_PUBLIC_URL "$TAFS_PUBLIC_URL" || exit 1
  test_values_ok || exit 1
else
  TAFS_PUBLIC_URL=https://cloud.tafs.kiff.dev
fi
FN=tafs-cloud$S
APNS_SECRET=tafs/apns-key
# The "tafs push" key (Sandbox & Production, team scoped), and the app it pushes to.
# Its id and the Apple team come from the environment: this repository is public.
# On a rerun (the Infra workflow's), each is kept from the function when it isn't given.
# TAFS_PUSH=off: a stack with no phone pushes (the test stack, kiff-test): no APNs key, id or team, no FCM, nothing granted
# for them. Unset is on, production's behaviour. Off is refused below unless TAFS_EXPECT_ACCOUNT names the account this
# runs in, and wherever tafs cloud already pushes, so a stray variable can't take push from production.
PUSH=${TAFS_PUSH:-on}
case "$PUSH" in on|off) ;; *) echo "TAFS_PUSH is on or off, not \"$PUSH\"" >&2; exit 1 ;; esac
for v in APNS_KEY_ID APNS_TEAM_ID; do
  [ "$PUSH" = off ] && { printf -v "$v" '%s' ""; continue; }
  if [ -z "${!v:-}" ]; then
    kept=$(command aws --region "$REGION" lambda get-function-configuration --function-name "$FN" --query "Environment.Variables.$v" --output text 2>/dev/null || true)
    [ "$kept" = None ] && kept=""
    printf -v "$v" '%s' "$kept"
  fi
done
if [ "$PUSH" = on ]; then
  APNS_KEY_ID=${APNS_KEY_ID:?set APNS_KEY_ID to the tafs push key id}
  APNS_TEAM_ID=${APNS_TEAM_ID:?set APNS_TEAM_ID to the Apple team id}
fi
APNS_TOPIC=bot.tafs.app
LAMBDA_ROLE=tafs-cloud$S-lambda
TABLE=tafs-cloud$S-names
DEPLOY_ROLE=tafs-github-deploy
# GitHub sends kiff/tafs's immutable subject (owner and repo by id), so a
# renamed or recreated repo can't take over the role.
# gh api repos/kiff/tafs/actions/oidc/customization/sub -> sub_claim_prefix
REPO_SUB=repo:kiff@2176846/tafs@1418264001
ZIP=${1:?usage: infra/aws.sh lambda.zip}
aws() { command aws --region "$REGION" "$@"; }
data() { command aws --region "$DATA_REGION" "$@"; }
# A permission on a function, added only when it's missing: the Infra workflow may never add one, so a missing one is a
# person's run, and says so.
has_permission() {
  aws lambda get-policy --function-name "$1" --query Policy --output text 2>/dev/null | jq -e --arg s "$2" 'any(.Statement[]; .Sid == $s)' >/dev/null
}
needs_person() { echo "$1 is missing: run infra/aws.sh as a person to add it (the Infra workflow can't)" >&2; exit 1; }
# A role's boundary (infra/github-infra.sh), when a person has made it: every role made from then on carries its own.
boundary_args() { local arn="arn:aws:iam::$ACCOUNT:policy/$1"; aws iam get-policy --policy-arn "$arn" >/dev/null 2>&1 && echo "--permissions-boundary $arn"; }
# A role's trust, written only when it differs: the Infra workflow may never change a trust, so an unchanged one is left
# alone, and a changed one is a person's run.
set_trust() {
  local have
  have=$(aws iam get-role --role-name "$1" --query Role.AssumeRolePolicyDocument --output json)
  [ "$(jq -S -c . <<<"$have")" = "$(jq -S -c . <<<"$2")" ] && return
  echo "$1's trust changes from $(jq -c '[.Statement[].Condition]' <<<"$have") to $(jq -c '[.Statement[].Condition]' <<<"$2")"
  aws iam update-assume-role-policy --role-name "$1" --policy-document "$2"
}

# Whether a role's boundary has each thing a policy is about to grant it. A role does only what both allow, so a grant the
# boundary doesn't have leaves a setting on that nothing can use, and says so nowhere. What's missing is said by its name
# alone, with no account, since the workflow's log is public. It reads what the boundary allows, by one statement at a time,
# and neither a Deny nor a condition in it: whoever adds a Deny there reads it here too.
within_boundary() {
  local boundary version missing
  boundary=$(aws iam get-role --role-name "$1" --query Role.PermissionsBoundary.PermissionsBoundaryArn --output text)
  [ "$boundary" = None ] && return
  version=$(aws iam get-policy --policy-arn "$boundary" --query Policy.DefaultVersionId --output text)
  missing=$(aws iam get-policy-version --policy-arn "$boundary" --version-id "$version" --query PolicyVersion.Document --output json |
    jq -r --argjson policy "$2" 'def grants: [.Statement[] | select(.Effect == "Allow") | {a: ([.Action] | flatten[]), r: ([.Resource] | flatten[])}];
      def covers($asked): . as $has | $asked | test("^" + ($has | split("*") | map(gsub("(?<c>[^A-Za-z0-9])"; "[" + .c + "]")) | join(".*")) + "$");
      grants as $most | $policy | grants[] | . as $g | select(any($most[]; (.a | covers($g.a)) and (.r | covers($g.r))) | not)
      | "\(.a) \(.r | sub("^arn:([^:]*:){4}"; ""))"')
  [ -z "$missing" ] && return
  echo "$1's boundary, ${boundary##*/}, doesn't have: $(paste -sd, - <<<"$missing" | sed 's/,/, /g'). A person adds that first: nothing of the role or the functions changed" >&2
  exit 1
}

ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
# Production's account builds production alone, and the test stack never builds there: by the account's hash, before
# any change.
if [ "$STACK" = test ]; then
  [ "$(sha256_of "$ACCOUNT")" != "$PRODUCTION_ACCOUNT_SHA256" ] || {
    echo "TAFS_STACK=test: these credentials are production's account: refused, nothing changed" >&2; exit 1; }
else
  [ "$(sha256_of "$ACCOUNT")" = "$PRODUCTION_ACCOUNT_SHA256" ] || {
    echo "production's run (no TAFS_STACK) in another account than production's: refused, nothing changed" >&2; exit 1; }
fi
if [ "$PUSH" = off ]; then
  [ -n "${TAFS_EXPECT_ACCOUNT:-}" ] && [ "$TAFS_EXPECT_ACCOUNT" = "$ACCOUNT" ] || {
    echo "TAFS_PUSH=off runs only where TAFS_EXPECT_ACCOUNT names this account: refused, nothing changed" >&2; exit 1; }
  pushing=$(aws lambda get-function-configuration --function-name "$FN" --query Environment.Variables.APNS_KEY_ID --output text 2>/dev/null || true)
  case "$pushing" in ""|None) ;; *) echo "TAFS_PUSH=off: $FN here already pushes (it has an APNs key): refused, nothing changed" >&2; exit 1 ;; esac
fi
OIDC_ARN=arn:aws:iam::$ACCOUNT:oidc-provider/token.actions.githubusercontent.com
echo "account $ACCOUNT"

# GitHub's OIDC provider, so Actions can assume a role without stored keys.
if ! aws iam get-open-id-connect-provider --open-id-connect-provider-arn "$OIDC_ARN" >/dev/null 2>&1; then
  aws iam create-open-id-connect-provider --url https://token.actions.githubusercontent.com \
    --client-id-list sts.amazonaws.com >/dev/null
  echo "created the GitHub OIDC provider"
fi

# tafs cloud's one secret (runtime/src/cloud/appsecret.ts), kept from tafs-cloud on a rerun like the settings below.
# With it set, the old per-key secrets are neither made, read nor granted.
TAFS_SECRET_ENV=""
for v in TAFS_SECRET_ID TAFS_SECRET_REGION; do
  if [ -z "${!v:-}" ]; then
    kept=$(aws lambda get-function-configuration --function-name "$FN" --query "Environment.Variables.$v" --output text 2>/dev/null || true)
    [ "$kept" = None ] && kept=""
    printf -v "$v" '%s' "$kept"
  fi
  [ -n "${!v}" ] && TAFS_SECRET_ENV="$TAFS_SECRET_ENV,$v=${!v}"
done

# The sealed claim's key, in its own secret (runtime/src/cloud/sealed_claim.ts), kept from tafs-cloud on a rerun the same way.
SEALED_CLAIM_ENV=""
for v in SEALED_CLAIM_SECRET_ID SEALED_CLAIM_SECRET_REGION; do
  if [ -z "${!v:-}" ]; then
    kept=$(aws lambda get-function-configuration --function-name "$FN" --query "Environment.Variables.$v" --output text 2>/dev/null || true)
    [ "$kept" = None ] && kept=""
    printf -v "$v" '%s' "$kept"
  fi
  [ -n "${!v}" ] && SEALED_CLAIM_ENV="$SEALED_CLAIM_ENV,$v=${!v}"
done

# The front door's key, in its own secret (runtime/src/cloud/front-door.ts), kept from the live function on a rerun the same way.
FRONT_DOOR_ENV=""
# ACCESS_RECORDS_TABLE goes with it: the record of a use from Brazil (runtime/src/cloud/access-record.ts) rests on the door's word.
for v in FRONT_DOOR_SECRET_ID FRONT_DOOR_SECRET_REGION ACCESS_RECORDS_TABLE; do
  if [ -z "${!v:-}" ]; then
    kept=$(aws lambda get-function-configuration --function-name "$FN" --query "Environment.Variables.$v" --output text 2>/dev/null || true)
    [ "$kept" = None ] && kept=""
    printf -v "$v" '%s' "$kept"
  fi
  [ -n "${!v}" ] && FRONT_DOOR_ENV="$FRONT_DOOR_ENV,$v=${!v}"
done

APNS_READ=""
APNS_ENV=""
if [ -z "$TAFS_SECRET_ID" ] && [ "$PUSH" = on ]; then
  # The APNs key, as a placeholder until a person puts the .p8 in it.
  if ! APNS_SECRET_ARN=$(aws secretsmanager describe-secret --secret-id "$APNS_SECRET" --query ARN --output text 2>/dev/null); then
    APNS_SECRET_ARN=$(aws secretsmanager create-secret --name "$APNS_SECRET" --description "tafs push: APNs key $APNS_KEY_ID" \
      --secret-string unset --tags Key=project,Value=tafs --query ARN --output text)
    echo "created secret $APNS_SECRET"
  fi

  # The push key, replicated to DATA_REGION, where the functions read it.
  aws secretsmanager replicate-secret-to-regions --secret-id "$APNS_SECRET" \
    --add-replica-regions Region="$DATA_REGION" >/dev/null 2>&1 || true
  APNS_SECRET_ARN=$(data secretsmanager describe-secret --secret-id "$APNS_SECRET" --query ARN --output text)
  APNS_READ="
    {\"Effect\": \"Allow\", \"Action\": \"secretsmanager:GetSecretValue\", \"Resource\": [\"$APNS_SECRET_ARN\"]},"
  APNS_ENV=",APNS_SECRET_ID=$APNS_SECRET"
fi

# Taf names, claimed with a conditional write so two requests can't both start one.
if ! data dynamodb describe-table --table-name "$TABLE" >/dev/null 2>&1; then
  data dynamodb create-table --table-name "$TABLE" --billing-mode PAY_PER_REQUEST \
    --attribute-definitions AttributeName=id,AttributeType=S --key-schema AttributeName=id,KeyType=HASH \
    --deletion-protection-enabled --tags Key=project,Value=tafs >/dev/null
  data dynamodb wait table-exists --table-name "$TABLE"
  echo "created table $TABLE in $DATA_REGION"
fi
# Old chat message slots expire on their own; the table can be restored to any point.
data dynamodb update-time-to-live --table-name "$TABLE" \
  --time-to-live-specification Enabled=true,AttributeName=ttl >/dev/null 2>&1 || true
data dynamodb update-continuous-backups --table-name "$TABLE" \
  --point-in-time-recovery-specification PointInTimeRecoveryEnabled=true >/dev/null
TABLE_ARN=$(data dynamodb describe-table --table-name "$TABLE" --query Table.TableArn --output text)

# The function's role.
if ! aws iam get-role --role-name "$LAMBDA_ROLE" >/dev/null 2>&1; then
  # shellcheck disable=SC2046
  aws iam create-role --role-name "$LAMBDA_ROLE" $(boundary_args tafs-lambda-boundary) --tags Key=project,Value=tafs --assume-role-policy-document '{
    "Version": "2012-10-17",
    "Statement": [{"Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]
  }' >/dev/null
  echo "created role $LAMBDA_ROLE"
fi
# Attached once: the Infra workflow may attach this one policy to this one role, and nothing else.
BASIC=arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
if ! aws iam list-attached-role-policies --role-name "$LAMBDA_ROLE" --query "AttachedPolicies[?PolicyArn=='$BASIC'].PolicyArn" --output text | grep -q .; then
  aws iam attach-role-policy --role-name "$LAMBDA_ROLE" --policy-arn "$BASIC"
fi
# kiff/agents (kiff/agents infra/aws.sh), where every taf runs: its API, called
# with this role, and the region's secrets it reads the tafs' KIFF keys and the
# accounts' alert secrets from. tafs cloud writes those and never reads them.
AGENTS_REGION=eu-west-1
AGENTS_FN_ARN=arn:aws:lambda:$AGENTS_REGION:$ACCOUNT:function:agents$S
AGENTS_SECRETS=arn:aws:secretsmanager:$AGENTS_REGION:$ACCOUNT:secret
# The doors (docs/doors.md), off unless a deployment sets them up: each setting
# as passed in, or else the one tafs-cloud already has, so a rerun never turns
# a door off. Names only here; the values live on the function.
DOORS_ENV=""
for v in DOORS_PUBLIC_URL DOORS_EMAIL_DOMAIN DOORS_OWN_MAIL_DOMAINS DOORS_SECRET_ID DOORS_SECRETS_PREFIX DOORS_WHATSAPP_REGION; do
  # With the one secret set, the doors' keys are in it: their old secret isn't named.
  if [ "$v" = DOORS_SECRET_ID ] && [ -n "$TAFS_SECRET_ID" ]; then DOORS_SECRET_ID=""; continue; fi
  if [ -z "${!v:-}" ]; then
    kept=$(aws lambda get-function-configuration --function-name "$FN" --query "Environment.Variables.$v" --output text 2>/dev/null || true)
    [ "$kept" = None ] && kept=""
    printf -v "$v" '%s' "$kept"
  fi
  [ -n "${!v}" ] && DOORS_ENV="$DOORS_ENV,$v=${!v}"
done
# The doors' secret, in kiff/agents' region where tafs cloud's secrets client
# reads: tafs cloud may read it, nothing more.
DOORS_READ=""
if [ -n "$DOORS_SECRET_ID" ]; then
  DOORS_SECRET_ARN=$(command aws --region "$AGENTS_REGION" secretsmanager describe-secret --secret-id "$DOORS_SECRET_ID" --query ARN --output text)
  DOORS_READ=",
    {\"Effect\": \"Allow\", \"Action\": \"secretsmanager:GetSecretValue\", \"Resource\": [\"$DOORS_SECRET_ARN\"]}"
fi
# Alerts to Android phones through FCM, off unless a deployment sets them up:
# the Firebase project and the secret holding its service account key, kept
# from tafs-cloud on a rerun like the doors' settings.
FCM_ENV=""
for v in FCM_PROJECT_ID FCM_SECRET_ID; do
  # No Firebase at all with push off: no project, no secret named.
  [ "$PUSH" = off ] && { printf -v "$v" '%s' ""; continue; }
  # With the one secret set, the Firebase key is in it: its old secret isn't named.
  if [ "$v" = FCM_SECRET_ID ] && [ -n "$TAFS_SECRET_ID" ]; then FCM_SECRET_ID=""; continue; fi
  if [ -z "${!v:-}" ]; then
    kept=$(aws lambda get-function-configuration --function-name "$FN" --query "Environment.Variables.$v" --output text 2>/dev/null || true)
    [ "$kept" = None ] && kept=""
    printf -v "$v" '%s' "$kept"
  fi
  [ -n "${!v}" ] && FCM_ENV="$FCM_ENV,$v=${!v}"
done
# tafs cloud's feature flags (TAFS_PHONE_TENANTS (accounts joined with "+", or on), TAFS_PHONE_ONE_APPROVAL (accounts joined with "+", or on), TAFS_PHONE_LIVE (the same): each "on" or unset; and TAFS_WELCOME_VIDEO_URL, the welcome video's https
# address, or unset; and voice
# calls: TAFS_VOICE, "on" or unset, TAFS_VOICE_TENANTS, the accounts it's on for, separated by ";", TAFS_VOICE_KINDS, the kinds of account it's on for
# (personal, company), separated by ";", TAFS_VOICE_REVIEW, the store review accounts that never get Talk (tenant ids,
# ";" between them; needed once TAFS_VOICE_TENANTS is unset), TAFS_VOICE_TURNS, "on" or unset (a call's turns written in the chat), TAFS_VOICE_MIN_BUILDS, each
# platform's lowest app build Talk is offered on ("ios:4400;windows:1.2.14", ";" between them), TAFS_VOICE_TURN_BUILDS,
# the same for the builds that read the voice's own turns in a chat, TAFS_VOICE_RELAY_URL,
# the relay's wss address, and the relay's Entra identity, TAFS_VOICE_RELAY_ISSUERS (";"), TAFS_VOICE_RELAY_AUDIENCE,
# TAFS_VOICE_RELAY_OBJECT_ID and TAFS_VOICE_RELAY_KEYS_URL, settings and never secrets, and the state lines in a taf's chat, TAFS_CHAT_STATE_LINES, with TAFS_CHAT_STATE_LINES_TENANTS (";" between tenant ids) for some accounts only, and the owner's own door message going to their run at work, TAFS_DOOR_STEER, with TAFS_DOOR_STEER_TENANTS the same way,
# "on" or unset), and the test accounts, TAFS_TEST_TENANTS (";" between tenant ids), which a halt's log line names as
# test rather than a customer's (haltwatch.ts), kept
# from tafs-cloud on a rerun like the doors' settings, so a rerun never turns one off. runtime/test checks every
# TAFS_ flag the code reads is named here, and that every one named here is read.
FLAGS_ENV=""
for v in TAFS_TEST_TENANTS TAFS_PHONE_TENANTS TAFS_PHONE_ONE_APPROVAL TAFS_PHONE_LIVE TAFS_WELCOME_VIDEO_URL TAFS_VOICE TAFS_VOICE_TENANTS TAFS_VOICE_KINDS TAFS_VOICE_REVIEW TAFS_VOICE_TURNS TAFS_VOICE_MIN_BUILDS TAFS_VOICE_TURN_BUILDS TAFS_VOICE_RELAY_URL TAFS_VOICE_RELAY_ISSUERS TAFS_VOICE_RELAY_AUDIENCE TAFS_VOICE_RELAY_OBJECT_ID TAFS_VOICE_RELAY_KEYS_URL TAFS_CHAT_STATE_LINES TAFS_CHAT_STATE_LINES_TENANTS TAFS_DOOR_STEER TAFS_DOOR_STEER_TENANTS TAFS_FRONT_DOOR_ONLY; do
  if [ -z "${!v:-}" ]; then
    kept=$(aws lambda get-function-configuration --function-name "$FN" --query "Environment.Variables.$v" --output text 2>/dev/null || true)
    [ "$kept" = None ] && kept=""
    printf -v "$v" '%s' "$kept"
  fi
  [ -n "${!v}" ] && FLAGS_ENV="$FLAGS_ENV,$v=${!v}"
done
# The Lambda's environment goes as AWS's shorthand, where a "," or "=" in a value would split it: the welcome video's
# address is a plain https one, such as https://kiff.dev/tafs/video, with no query.
case "${TAFS_WELCOME_VIDEO_URL:-}" in
  *,*|*=*) echo "TAFS_WELCOME_VIDEO_URL can't hold \",\" or \"=\": give a plain https address, with no query" >&2; exit 1 ;;
esac
case "${DOORS_OWN_MAIL_DOMAINS:-}" in
  *,*|*=*) echo "DOORS_OWN_MAIL_DOMAINS can't hold \",\" or \"=\": separate the domains with \";\"" >&2; exit 1 ;;
esac
case "${TAFS_PHONE_TENANTS:-}" in
  *,*|*=*) echo "TAFS_PHONE_TENANTS can't hold \",\" or \"=\": separate the accounts with \"+\"" >&2; exit 1 ;;
esac
case "${TAFS_PHONE_ONE_APPROVAL:-}" in
  *,*|*=*) echo "TAFS_PHONE_ONE_APPROVAL can't hold \",\" or \"=\": separate the accounts with \"+\"" >&2; exit 1 ;;
esac
case "${TAFS_PHONE_LIVE:-}" in
  *,*|*=*) echo "TAFS_PHONE_LIVE can't hold \",\" or \"=\": separate the accounts with \"+\"" >&2; exit 1 ;;
esac
# What a test stack's function keeps is held to the same as what's given (a value set there by hand included).
# What the code reads beside them, kept the same way: a run writes the functions' whole environment, so one that isn't named
# in this script would be gone after it.
KEPT_ENV=""
for v in AGENTS_HANDS_URL APNS_MAC_TOPIC KIFF_API_URL KIFF_GATEWAY_URL; do
  if [ -z "${!v:-}" ]; then
    kept=$(aws lambda get-function-configuration --function-name "$FN" --query "Environment.Variables.$v" --output text 2>/dev/null || true)
    [ "$kept" = None ] && kept=""
    printf -v "$v" '%s' "$kept"
  fi
  [ -n "${!v}" ] && KEPT_ENV="$KEPT_ENV,$v=${!v}"
done
if [ "$STACK" = test ]; then test_values_ok || exit 1; fi
# tafs cloud may read its one secret, nothing more.
TAFS_SECRET_READ=""
if [ -n "$TAFS_SECRET_ID" ]; then
  TAFS_SECRET_ARN=$(command aws --region "${TAFS_SECRET_REGION:-$AGENTS_REGION}" secretsmanager describe-secret --secret-id "$TAFS_SECRET_ID" --query ARN --output text)
  TAFS_SECRET_READ=",
    {\"Effect\": \"Allow\", \"Action\": \"secretsmanager:GetSecretValue\", \"Resource\": [\"$TAFS_SECRET_ARN\"]}"
fi
# tafs cloud may read the sealed claim's key, that secret only.
SEALED_CLAIM_READ=""
if [ -n "$SEALED_CLAIM_SECRET_ID" ]; then
  SEALED_CLAIM_ARN=$(command aws --region "${SEALED_CLAIM_SECRET_REGION:-$AGENTS_REGION}" secretsmanager describe-secret --secret-id "$SEALED_CLAIM_SECRET_ID" --query ARN --output text)
  SEALED_CLAIM_READ=",
    {\"Effect\": \"Allow\", \"Action\": \"secretsmanager:GetSecretValue\", \"Resource\": [\"$SEALED_CLAIM_ARN\"]}"
fi
# tafs cloud may read the front door's key, that secret only.
FRONT_DOOR_READ=""
if [ -n "$FRONT_DOOR_SECRET_ID" ]; then
  FRONT_DOOR_ARN=$(command aws --region "${FRONT_DOOR_SECRET_REGION:-$AGENTS_REGION}" secretsmanager describe-secret --secret-id "$FRONT_DOOR_SECRET_ID" --query ARN --output text)
  FRONT_DOOR_READ=",
    {\"Effect\": \"Allow\", \"Action\": \"secretsmanager:GetSecretValue\", \"Resource\": [\"$FRONT_DOOR_ARN\"]}"
fi
# The record of a use from Brazil: put, and nothing else, and never with what stood there as its answer. No read, no change, no removal.
ACCESS_RECORDS_PUT=""
if [ -n "$ACCESS_RECORDS_TABLE" ]; then
  ACCESS_RECORDS_ARN=$(data dynamodb describe-table --table-name "$ACCESS_RECORDS_TABLE" --query Table.TableArn --output text)
  ACCESS_RECORDS_PUT=",
    {\"Effect\": \"Allow\", \"Action\": \"dynamodb:PutItem\", \"Resource\": \"$ACCESS_RECORDS_ARN\",
     \"Condition\": {\"StringEqualsIfExists\": {\"dynamodb:ReturnValues\": \"NONE\"}}}"
fi
# tafs cloud may read that one secret, nothing more.
FCM_READ=""
if [ -n "$FCM_SECRET_ID" ]; then
  FCM_SECRET_ARN=$(aws secretsmanager describe-secret --secret-id "$FCM_SECRET_ID" --query ARN --output text)
  FCM_READ=",
    {\"Effect\": \"Allow\", \"Action\": \"secretsmanager:GetSecretValue\", \"Resource\": [\"$FCM_SECRET_ARN\"]}"
fi
# The function invoking itself, for "Download my data"'s job (runtime/src/cloud/data-export-job.ts): its own ARN only.
# And assuming the phone door's claim role, kiff-phone-claim, alone (docs/doors.md): its boundary allows that one too.
LAMBDA_POLICY="{
  \"Version\": \"2012-10-17\",
  \"Statement\": [$APNS_READ
    {\"Effect\": \"Allow\", \"Action\": [\"dynamodb:GetItem\", \"dynamodb:PutItem\", \"dynamodb:UpdateItem\", \"dynamodb:DeleteItem\", \"dynamodb:Scan\"], \"Resource\": \"$TABLE_ARN\"},
    {\"Effect\": \"Allow\", \"Action\": \"lambda:InvokeFunctionUrl\", \"Resource\": \"$AGENTS_FN_ARN\",
     \"Condition\": {\"StringEquals\": {\"lambda:FunctionUrlAuthType\": \"AWS_IAM\"}}},
    {\"Effect\": \"Allow\", \"Action\": \"lambda:InvokeFunction\", \"Resource\": \"$AGENTS_FN_ARN\",
     \"Condition\": {\"Bool\": {\"lambda:InvokedViaFunctionUrl\": \"true\"}}},
    {\"Effect\": \"Allow\", \"Action\": \"lambda:InvokeFunction\", \"Resource\": \"arn:aws:lambda:$REGION:$ACCOUNT:function:$FN\"},
    {\"Effect\": \"Allow\", \"Action\": [\"secretsmanager:CreateSecret\", \"secretsmanager:PutSecretValue\", \"secretsmanager:DeleteSecret\", \"secretsmanager:DescribeSecret\"],
     \"Resource\": [\"$AGENTS_SECRETS:agents$S/*\", \"$AGENTS_SECRETS:agents$S-accounts/*\"]}$DOORS_READ$FCM_READ$TAFS_SECRET_READ$SEALED_CLAIM_READ$FRONT_DOOR_READ$ACCESS_RECORDS_PUT,
    {\"Effect\": \"Allow\", \"Action\": \"sts:AssumeRole\", \"Resource\": \"arn:aws:iam::$ACCOUNT:role/kiff-phone-claim\"}
  ]
}"
within_boundary "$LAMBDA_ROLE" "$LAMBDA_POLICY"
aws iam put-role-policy --role-name "$LAMBDA_ROLE" --policy-name tafs-cloud-access --policy-document "$LAMBDA_POLICY"
LAMBDA_ROLE_ARN=$(aws iam get-role --role-name "$LAMBDA_ROLE" --query Role.Arn --output text)

# The function.
AGENTS_URL=$(command aws --region "$AGENTS_REGION" lambda get-function-url-config --function-name "agents$S" --query FunctionUrl --output text)
AGENTS_ALERTS_URL=$(command aws --region "$AGENTS_REGION" lambda get-function-url-config --function-name "agents$S-kiffalerts" --query FunctionUrl --output text)kiff/alerts
# The test stack's own: kiff/agents' test secrets (agents-test/, agents-test-accounts/) and its planque, which Coach's
# definition names (setupdef.ts). Production names none of them, as before.
STACK_ENV=""
if [ "$STACK" = test ]; then
  [ -n "$TAFS_PUBLIC_URL" ] || TAFS_PUBLIC_URL=$(aws lambda get-function-configuration --function-name "$FN" --query Environment.Variables.TAFS_PUBLIC_URL --output text 2>/dev/null || true)
  [ "$TAFS_PUBLIC_URL" = None ] && TAFS_PUBLIC_URL=""
  [ -z "$TAFS_PUBLIC_URL" ] || test_host_ok TAFS_PUBLIC_URL "$TAFS_PUBLIC_URL" || exit 1
  STACK_ENV=",AGENTS_SECRETS_PREFIX=agents$S/,KIFF_ACCOUNTS_PREFIX=agents$S-accounts/,PLANQUE_URL=$PLANQUE_URL"
fi
# The push settings, only with push on: a stack with TAFS_PUSH=off has none.
PUSH_ENV=""
[ "$PUSH" = on ] && PUSH_ENV=",APNS_KEY_ID=$APNS_KEY_ID,APNS_TEAM_ID=$APNS_TEAM_ID,APNS_TOPIC=$APNS_TOPIC"
ENV="Variables={DATA_REGION=$DATA_REGION,AGENTS_URL=$AGENTS_URL,AGENTS_ALERTS_URL=$AGENTS_ALERTS_URL,AGENTS_REGION=$AGENTS_REGION,NAMES_TABLE=$TABLE$APNS_ENV$PUSH_ENV$STACK_ENV,TAFS_PUBLIC_URL=$TAFS_PUBLIC_URL,NODE_OPTIONS=--enable-source-maps$DOORS_ENV$FCM_ENV$TAFS_SECRET_ENV$SEALED_CLAIM_ENV$FRONT_DOOR_ENV$KEPT_ENV$FLAGS_ENV}"
if ! aws lambda get-function --function-name "$FN" >/dev/null 2>&1; then
  for i in 1 2 3 4 5 6; do  # a new role takes a few seconds to be assumable
    if aws lambda create-function --function-name "$FN" --runtime nodejs22.x --architectures arm64 \
      --handler index.handler --role "$LAMBDA_ROLE_ARN" --zip-file "fileb://$ZIP" \
      --memory-size 512 --timeout 60 --environment "$ENV" --tags project=tafs >/dev/null 2>&1; then
      echo "created function $FN"; break
    fi
    [ "$i" = 6 ] && { echo "could not create $FN" >&2; exit 1; }
    sleep 10
  done
  aws lambda wait function-active-v2 --function-name "$FN"
else
  aws lambda update-function-configuration --function-name "$FN" --memory-size 512 --timeout 60 \
    --environment "$ENV" >/dev/null
  aws lambda wait function-updated-v2 --function-name "$FN"
  aws lambda update-function-code --function-name "$FN" --zip-file "fileb://$ZIP" >/dev/null
  aws lambda wait function-updated-v2 --function-name "$FN"
  echo "updated function $FN"
fi
aws logs create-log-group --log-group-name "/aws/lambda/$FN" 2>/dev/null || true
aws logs put-retention-policy --log-group-name "/aws/lambda/$FN" --retention-in-days 30

# Its public URL. Every route but /v1/jobs checks the caller with KIFF.
if ! URL=$(aws lambda get-function-url-config --function-name "$FN" --query FunctionUrl --output text 2>/dev/null); then
  URL=$(aws lambda create-function-url-config --function-name "$FN" --auth-type NONE --query FunctionUrl --output text)
  echo "created the function URL"
fi
has_permission "$FN" public-url || aws lambda add-permission --function-name "$FN" --statement-id public-url --action lambda:InvokeFunctionUrl \
  --principal '*' --function-url-auth-type NONE >/dev/null || needs_person "$FN's public-url permission"
# Since 2025 a public URL also needs lambda:InvokeFunction, limited to calls made
# through the URL. AWS CLI 2.31 has no --invoked-via-function-url; on an older
# CLI, add it with the SDK's AddPermission and InvokedViaFunctionUrl: true.
has_permission "$FN" public-url-invoke || aws lambda add-permission --function-name "$FN" --statement-id public-url-invoke --action lambda:InvokeFunction \
  --principal '*' --invoked-via-function-url >/dev/null \
  || needs_person "$FN's URL-only InvokeFunction permission (see the comment above)"
# A test stack's first run: its address is its own function URL, now that it exists (the streaming function, made
# below, takes it from the same environment).
if [ "$STACK" = test ] && [ -z "$TAFS_PUBLIC_URL" ]; then
  TAFS_PUBLIC_URL=${URL%/}
  test_host_ok TAFS_PUBLIC_URL "$TAFS_PUBLIC_URL" || exit 1
  ENV=${ENV/TAFS_PUBLIC_URL=,/TAFS_PUBLIC_URL=$TAFS_PUBLIC_URL,}
  aws lambda update-function-configuration --function-name "$FN" --environment "$ENV" >/dev/null
  aws lambda wait function-updated-v2 --function-name "$FN"
  echo "set TAFS_PUBLIC_URL to $FN's own URL"
fi

# The streaming function (kiff/tafs#60): the same code and role, one route
# (POST /v1/tafs/{id}/messages/stream), and a URL that streams. A run can take
# minutes, so it has 15; every other route stays on tafs-cloud's 60 seconds.
SFN=tafs-cloud$S-stream
# The apps call it at its own address, with no front door before it, so it isn't asked for the front door's key: each of its
# calls would be said to have come past the door.
STREAM_ENV=${ENV/"$FRONT_DOOR_ENV"/}
if ! aws lambda get-function --function-name "$SFN" >/dev/null 2>&1; then
  aws lambda create-function --function-name "$SFN" --runtime nodejs22.x --architectures arm64 \
    --handler index.stream --role "$LAMBDA_ROLE_ARN" --zip-file "fileb://$ZIP" \
    --memory-size 512 --timeout 900 --environment "$STREAM_ENV" --tags project=tafs >/dev/null
  aws lambda wait function-active-v2 --function-name "$SFN"
  echo "created function $SFN"
else
  aws lambda update-function-configuration --function-name "$SFN" --handler index.stream --memory-size 512 --timeout 900 \
    --environment "$STREAM_ENV" >/dev/null
  aws lambda wait function-updated-v2 --function-name "$SFN"
  aws lambda update-function-code --function-name "$SFN" --zip-file "fileb://$ZIP" >/dev/null
  aws lambda wait function-updated-v2 --function-name "$SFN"
  echo "updated function $SFN"
fi

# Which settings aren't as infra/settings.tsv has them. It changes nothing, and the run goes on whatever it says.
bash "$(dirname "$0")/settings.sh"
aws logs create-log-group --log-group-name "/aws/lambda/$SFN" 2>/dev/null || true
aws logs put-retention-policy --log-group-name "/aws/lambda/$SFN" --retention-in-days 30
if ! STREAM_URL=$(aws lambda get-function-url-config --function-name "$SFN" --query FunctionUrl --output text 2>/dev/null); then
  STREAM_URL=$(aws lambda create-function-url-config --function-name "$SFN" --auth-type NONE --invoke-mode RESPONSE_STREAM \
    --query FunctionUrl --output text)
  echo "created the streaming function URL"
fi
has_permission "$SFN" public-url || aws lambda add-permission --function-name "$SFN" --statement-id public-url --action lambda:InvokeFunctionUrl \
  --principal '*' --function-url-auth-type NONE >/dev/null || needs_person "$SFN's public-url permission"
has_permission "$SFN" public-url-invoke || aws lambda add-permission --function-name "$SFN" --statement-id public-url-invoke --action lambda:InvokeFunction \
  --principal '*' --invoked-via-function-url >/dev/null \
  || needs_person "$SFN's URL-only InvokeFunction permission (see above)"

FN_ARN=$(aws lambda get-function --function-name "$FN" --query Configuration.FunctionArn --output text)
SFN_ARN=$(aws lambda get-function --function-name "$SFN" --query Configuration.FunctionArn --output text)
# The test stack has no GitHub deploy or Android release role: its own CI role is made with the account, and trusts only
# the protected "test" environment.
if [ "$STACK" != test ]; then
# The deploy role: it updates both functions' code, and nothing else. It is
# trusted only from the production GitHub environment, whose required reviewer
# approves each deploy before it starts: never from the main branch, which any
# job there could use with nobody's approval. The definitions upgrade has a role
# and an environment of its own.
TRUST="{
  \"Version\": \"2012-10-17\",
  \"Statement\": [{
    \"Effect\": \"Allow\",
    \"Principal\": {\"Federated\": \"$OIDC_ARN\"},
    \"Action\": \"sts:AssumeRoleWithWebIdentity\",
    \"Condition\": {
      \"StringEquals\": {
        \"token.actions.githubusercontent.com:aud\": \"sts.amazonaws.com\",
        \"token.actions.githubusercontent.com:sub\": \"$REPO_SUB:environment:production\"
      }
    }
  }]
}"
if ! aws iam get-role --role-name "$DEPLOY_ROLE" >/dev/null 2>&1; then
  # shellcheck disable=SC2046
  aws iam create-role --role-name "$DEPLOY_ROLE" $(boundary_args tafs-deploy-boundary) --tags Key=project,Value=tafs --assume-role-policy-document "$TRUST" >/dev/null
  echo "created role $DEPLOY_ROLE"
else
  set_trust "$DEPLOY_ROLE" "$TRUST"
fi
aws iam put-role-policy --role-name "$DEPLOY_ROLE" --policy-name deploy-tafs-cloud --policy-document "{
  \"Version\": \"2012-10-17\",
  \"Statement\": [
    {\"Effect\": \"Allow\", \"Action\": [\"lambda:UpdateFunctionCode\", \"lambda:GetFunction\", \"lambda:GetFunctionConfiguration\"], \"Resource\": [\"$FN_ARN\", \"$SFN_ARN\"]}
  ]
}"

# The Android release role: the release job in android.yml signs the app bundle
# with the upload key, and may read that key and nothing else. It is trusted only
# from the android-release GitHub environment, which admits only main and has no
# reviewer: a release run goes to Play's internal track, the team's own. The key
# and the environment are made by hand.
RELEASE_ROLE=tafs-android-release
# On a rerun, the upload key the release role reads now, when none is given.
if [ -z "${UPLOAD_KEY_SECRET_ID:-}" ]; then
  UPLOAD_KEY_SECRET_ID=$(aws iam get-role-policy --role-name "$RELEASE_ROLE" --policy-name read-upload-key --query 'PolicyDocument.Statement[0].Resource' --output text 2>/dev/null || true)
fi
UPLOAD_KEY_SECRET_ID=${UPLOAD_KEY_SECRET_ID:?set UPLOAD_KEY_SECRET_ID to the secret id of the upload key}
UPLOAD_KEY_ARN=$(aws secretsmanager describe-secret --secret-id "$UPLOAD_KEY_SECRET_ID" --query ARN --output text)
RELEASE_TRUST="{
  \"Version\": \"2012-10-17\",
  \"Statement\": [{
    \"Effect\": \"Allow\",
    \"Principal\": {\"Federated\": \"$OIDC_ARN\"},
    \"Action\": \"sts:AssumeRoleWithWebIdentity\",
    \"Condition\": {
      \"StringEquals\": {
        \"token.actions.githubusercontent.com:aud\": \"sts.amazonaws.com\",
        \"token.actions.githubusercontent.com:sub\": \"$REPO_SUB:environment:android-release\"
      }
    }
  }]
}"
if ! aws iam get-role --role-name "$RELEASE_ROLE" >/dev/null 2>&1; then
  # shellcheck disable=SC2046
  aws iam create-role --role-name "$RELEASE_ROLE" $(boundary_args tafs-release-boundary) --assume-role-policy-document "$RELEASE_TRUST" >/dev/null
  echo "created role $RELEASE_ROLE"
else
  set_trust "$RELEASE_ROLE" "$RELEASE_TRUST"
fi
aws iam put-role-policy --role-name "$RELEASE_ROLE" --policy-name read-upload-key --policy-document "{
  \"Version\": \"2012-10-17\",
  \"Statement\": [
    {\"Effect\": \"Allow\", \"Action\": \"secretsmanager:GetSecretValue\",
     \"Resource\": \"$UPLOAD_KEY_ARN\"}
  ]
}"
fi

# The tick: every 5 minutes, EventBridge invokes tafs-cloud directly, once per
# group of sweeps ({"sweep":"tick-1"} to "tick-5", runtime/src/cloud/tick.ts
# GROUPS), so each group has its own timeout and an accepted account deletion
# cut short (the phone gone, planque or KIFF down) is finished without the
# phone. A URL request can't take that shape, as for the upgrade. The one
# target that ran every sweep ({"sweep":"deletions"}) is removed, or a rerun
# would run each sweep twice.
aws events put-rule --name "tafs-cloud$S-deletions" --schedule-expression "rate(5 minutes)" --state ENABLED >/dev/null
RULE_ARN=$(aws events describe-rule --name "tafs-cloud$S-deletions" --query Arn --output text)
has_permission "$FN" deletions-sweep || aws lambda add-permission --function-name "$FN" --statement-id deletions-sweep --action lambda:InvokeFunction \
  --principal events.amazonaws.com --source-arn "$RULE_ARN" >/dev/null || needs_person "the tick's permission on $FN"
TICK_TARGETS=""
for g in tick-1 tick-2 tick-3 tick-4 tick-5; do
  TICK_TARGETS="$TICK_TARGETS${TICK_TARGETS:+,}{\"Id\":\"tafs-cloud-$g\",\"Arn\":\"$FN_ARN\",\"Input\":\"{\\\"sweep\\\":\\\"$g\\\"}\"}"
done
aws events put-targets --rule "tafs-cloud$S-deletions" --targets "[$TICK_TARGETS]" >/dev/null
if [ -n "$(aws events list-targets-by-rule --rule "tafs-cloud$S-deletions" --query "Targets[?Id=='tafs-cloud'].Id" --output text)" ]; then
  aws events remove-targets --rule "tafs-cloud$S-deletions" --ids tafs-cloud >/dev/null
fi

# The consent sweep, once, now: a taf whose runs have no one's consent to AI use has its schedules switched off
# before any fires, rather than at the 5-minute sweep (runtime/src/cloud/consent.ts). Cheap to repeat.
aws lambda invoke --function-name "$FN" --cli-binary-format raw-in-base64-out --payload '{"sweep":"consent"}' /dev/null >/dev/null
echo "swept consent"

[ "$STACK" = test ] || echo "deploy role $(aws iam get-role --role-name "$DEPLOY_ROLE" --query Role.Arn --output text)"
echo "url $URL"
echo "stream url $STREAM_URL"
