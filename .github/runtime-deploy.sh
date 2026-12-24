#!/usr/bin/env bash
# usage: runtime-deploy.sh <region> "<function names>" <stream url> [front url]
#
# Deploys lambda.zip (in the working directory) to each function, then checks it live: the streaming function's own URL
# answers and names this commit ($GITHUB_SHA, `tafs-commit`, src/cloud/commit.ts), and the front URL, when there is one,
# answers an unsigned read 401 and names it too, or names none (a domain in front may drop a header it doesn't know).
# Any failure, part-way or at the read-back, puts the code each function ran before back on every one of them.
# Used for both of the Runtime workflow's deploys, the test stack's and production's, so they deploy the same way.
set -euo pipefail
region=${1:-}; fns=${2:-}; stream=${3:-}; front=${4:-}
if [ -z "$region" ] || [ -z "$fns" ] || [ -z "$stream" ]; then
  echo "::error::runtime-deploy: the region, the functions and the streaming function's URL are each needed: nothing was deployed"
  exit 1
fi
: "${GITHUB_SHA:?runtime-deploy: GITHUB_SHA is the commit the deploy must name}"

# The code each function runs now, kept to put back.
for fn in $fns; do
  curl -sfL "$(aws --region "$region" lambda get-function --function-name "$fn" --query Code.Location --output text)" -o "previous-$fn.zip"
done
deploy() { # deploy new|previous: the new bundle, or the code each function ran before
  for fn in $fns; do
    zip=lambda.zip; [ "$1" = previous ] && zip="previous-$fn.zip"
    # Each step returns on failure itself: called from an `if`, `set -e` doesn't apply inside.
    aws --region "$region" lambda update-function-code --function-name "$fn" --zip-file "fileb://$zip" >/dev/null || return 1
    aws --region "$region" lambda wait function-updated-v2 --function-name "$fn" || return 1
  done
}
# A route's status, tried 3 times over 20 s for a cold start: it passes when it's the one wanted.
answers() { # answers <url> <test on $status>
  for _ in 1 2 3; do
    status=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$1" || true)
    if eval "$2"; then echo "$1 answered $status"; return 0; fi
    sleep "${RUNTIME_DEPLOY_RETRY_S:-5}"
  done
  echo "::error::$1 answered $status after the deploy"; return 1
}
# The commit a URL names: the function's own URL must name it; the domain in front may drop a header it doesn't know,
# so there a missing one only warns, and another commit fails.
names_commit() { # names_commit <url> must|may
  got=$(curl -s -o /dev/null -D - --max-time 20 "$1" | tr -d '\r' | awk -F': ' 'tolower($1)=="tafs-commit"{print $2}')
  if [ "$got" = "${GITHUB_SHA:0:12}" ]; then echo "$1 names tafs-commit $got"; return 0; fi
  if [ -z "$got" ] && [ "$2" = may ]; then echo "::warning::$1 named no tafs-commit"; return 0; fi
  echo "::error::$1 named tafs-commit '${got}', not ${GITHUB_SHA:0:12}"; return 1
}
# Live as it should be: an unsigned read is refused (401) by tafs cloud; the streaming function, which serves only its
# streams, answers a 4xx. Either way it loaded and answered: a 5xx, or nothing, means it didn't.
live() {
  answers "$stream/v1/recipes" '[ "$status" -ge 400 ] && [ "$status" -lt 500 ]' && names_commit "$stream/v1/recipes" must || return 1
  if [ -n "$front" ]; then
    answers "$front/v1/recipes" '[ "$status" = 401 ]' && names_commit "$front/v1/recipes" may || return 1
  fi
}

# A deploy that fails part-way (one function updated, the other not) puts the previous code back on all of them.
if ! deploy new; then
  echo "::error::the deploy failed part-way: putting the previous code back"
  deploy previous
  exit 1
fi
if live; then
  exit 0
fi
echo "::error::the new code didn't answer as it should: putting the previous code back"
deploy previous
if [ -n "$front" ]; then answers "$front/v1/recipes" '[ "$status" = 401 ]' || true; fi
exit 1
