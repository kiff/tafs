#!/usr/bin/env bash
# The role the Infra workflow (.github/workflows/infra.yml) runs infra/aws.sh with,
# in place of a person's long-lived key. Run once by a person allowed to change IAM,
# and again only when a boundary must change; after that, infra/aws.sh runs only
# through the workflow.
#
# Trusted only from kiff/tafs's GitHub environment "infra", whose reviewers press each
# run. Each role infra/aws.sh writes gets its own permissions boundary
# (infra/github-infra-policy.sh), the most that role may ever do: no more than its own
# policy today. The function's boundary reads exactly the secrets its live policy
# reads, and the release role's exactly the upload key it reads, both taken from those
# live policies here, never guessed. The Infra role may write a role only while it
# carries its own boundary, never its own role, a role's trust, a boundary, or GitHub's
# OIDC provider.
#
# A secret the function is to read from now on is named here first, since infra/aws.sh
# grants nothing its boundary doesn't have. It's looked up before anything is written,
# and only a secret that exists is taken. The sealed claim's key, which infra/aws.sh
# grants when SEALED_CLAIM_SECRET_ID is set, is kept by that same setting.
#
# Nothing a live boundary holds is taken away unless it's named in DROP: a statement by
# its Sid, a secret the function reads by its name. A run that would take one away
# otherwise changes nothing, and says what.
#
#   [DROP="NAME ..."] infra/github-infra.sh [SECRET ...]     a name in eu-west-1, or a whole ARN
set -euo pipefail

REGION=eu-west-1
REPO=kiff/tafs
INFRA_ROLE=tafs-github-infra
AWS_BIN=$(type -P aws)
aws() { "$AWS_BIN" --region "$REGION" --output text "$@"; }
# shellcheck source=infra/github-infra-policy.sh
. "$(dirname "$0")/github-infra-policy.sh"

ACCOUNT=$(aws sts get-caller-identity --query Account)
OIDC="arn:aws:iam::$ACCOUNT:oidc-provider/token.actions.githubusercontent.com"
# GitHub's immutable subject (owner and repository by id), as for the deploy role.
SUB=$(gh api "repos/$REPO/actions/oidc/customization/sub" --jq .sub_claim_prefix)

# What the live policies read today: the function's secrets, and the upload key.
live_reads() {
  aws iam get-role-policy --role-name "$1" --policy-name "$2" --query PolicyDocument --output json |
    jq -c '[.Statement[] | select(.Effect == "Allow") | select((.Action | if type == "array" then . else [.] end) | index("secretsmanager:GetSecretValue"))
      | (.Resource | if type == "array" then .[] else . end)] | unique'
}
# secret_arn SECRET: the whole ARN of one that exists, looked up in its own region.
secret_arn() {
  local region=$REGION
  case $1 in arn:*) region=$(cut -d: -f4 <<<"$1") ;; esac
  "$AWS_BIN" --region "$region" --output text secretsmanager describe-secret --secret-id "$1" --query ARN 2>/dev/null ||
    { echo "no secret $(sed 's/.*:secret://' <<<"$1") in ${region:-no region}: nothing was changed" >&2; return 1; }
}
READS=$(live_reads tafs-cloud-lambda tafs-cloud-access)
for name in ${SEALED_CLAIM_SECRET_ID:+"$SEALED_CLAIM_SECRET_ID"} "$@"; do
  found=$(secret_arn "$name")
  READS=$(jq -c --arg s "$found" '. + [$s] | unique' <<<"$READS")
done
UPLOAD_KEY=$(live_reads tafs-android-release read-upload-key | jq -r 'if length == 1 then .[0] else error("the release role reads \(length) secrets, not one") end')
DESCRIBES=$(jq -c --arg k "$UPLOAD_KEY" '. + [$k] | unique' <<<"$READS")
echo "the function's role may read $(jq length <<<"$READS") secrets; the release role reads the upload key" >&2

# The most each role may do, written below.
LAMBDA_BOUNDARY=$(tafs_lambda_boundary "$REGION" "$ACCOUNT" "$READS")
DEPLOY_BOUNDARY=$(tafs_deploy_boundary "$REGION" "$ACCOUNT")
RELEASE_BOUNDARY=$(tafs_release_boundary "$REGION" "$ACCOUNT" "$UPLOAD_KEY")

# The secrets a boundary's document lets a role read, by name, without the account.
reads_of() {
  jq -r '[.Statement[]? | select(.Sid == "TheSecretsItReadsToday") | (.Resource | if type == "array" then .[] else . end) | sub("^.*:secret:"; "")] | unique[]'
}
# Which secrets the function's boundary gains and loses, said before it's written. A secret it loses is one the live
# policy doesn't read and nobody named here.
say_the_change() {
  local before after line
  before=$(reads_of <<<"$1") after=$(reads_of <<<"$2")
  while read -r line; do echo "  the function's boundary gains $line" >&2; done < <(comm -13 <(sort -u <<<"$before") <(sort -u <<<"$after") | sed '/^$/d')
  while read -r line; do echo "  the function's boundary loses $line (DROP lets it go)" >&2; done < <(comm -23 <(sort -u <<<"$before") <(sort -u <<<"$after") | sed '/^$/d')
}

# A boundary as it stands, or nothing for one that doesn't exist yet. A read that fails any other way stops the run:
# what wasn't read never counts as nothing to take away.
live_boundary() {
  local arn="arn:aws:iam::$ACCOUNT:policy/$1" v
  if ! v=$(aws iam get-policy --policy-arn "$arn" --query Policy.DefaultVersionId 2>&1); then
    case $v in *NoSuchEntity*) return 0 ;; esac
    echo "couldn't read the boundary $1, so nothing was changed" >&2
    return 1
  fi
  aws iam get-policy-version --policy-arn "$arn" --version-id "$v" --query PolicyVersion.Document --output json ||
    { echo "couldn't read the boundary $1, so nothing was changed" >&2; return 1; }
}
# What a new boundary would take away from the live one: each statement it doesn't hold as it stands (by its Sid), and
# each secret the function would no longer read (by its name).
taken_away() {
  [ -n "$1" ] || return 0
  jq -r --argjson new "$2" '.Statement[] | select(.Sid != "TheSecretsItReadsToday") | . as $s
    | select(any($new.Statement[]; del(.Sid) == ($s | del(.Sid))) | not) | ($s.Sid // ($s | del(.Sid) | tojson))' <<<"$1"
  comm -23 <(reads_of <<<"$1" | sort -u) <(reads_of <<<"$2" | sort -u) | sed '/^$/d'
}

# Each boundary: made, or given a new default version when it differs (the oldest goes
# when IAM's five are kept).
boundary() {
  local name=$1 doc=$2 arn="arn:aws:iam::$ACCOUNT:policy/$1"
  if current=$(aws iam get-policy --policy-arn "$arn" --query Policy.DefaultVersionId 2>/dev/null); then
    live=$(aws iam get-policy-version --policy-arn "$arn" --version-id "$current" --query PolicyVersion.Document --output json)
    if [ "$(jq -S -c . <<<"$live")" != "$(jq -S -c . <<<"$doc")" ]; then
      if [ "$name" = tafs-lambda-boundary ]; then say_the_change "$live" "$doc"; fi
      if [ "$(aws iam list-policy-versions --policy-arn "$arn" --query 'length(Versions)')" -ge 5 ]; then
        aws iam delete-policy-version --policy-arn "$arn" \
          --version-id "$(aws iam list-policy-versions --policy-arn "$arn" --query 'sort_by(Versions[?!IsDefaultVersion], &CreateDate)[0].VersionId')"
      fi
      aws iam create-policy-version --policy-arn "$arn" --policy-document "$doc" --set-as-default >/dev/null
      echo "updated the boundary $name" >&2
    fi
  else
    aws iam create-policy --policy-name "$name" --policy-document "$doc" \
      --description "The most this tafs role may do (infra/github-infra-policy.sh)" >/dev/null
    echo "created the boundary $name" >&2
  fi
}
# Every action a role's live policies allow, inline and attached (the function's role has AWS's basic execution role).
# What can't be read stops the script: it never counts as a role that uses nothing.
live_actions() {
  local r=$1 p v inline attached
  inline=$(aws iam list-role-policies --role-name "$r" --query 'PolicyNames[]') || return 1
  attached=$(aws iam list-attached-role-policies --role-name "$r" --query 'AttachedPolicies[].PolicyArn') || return 1
  {
    for p in $inline; do
      aws iam get-role-policy --role-name "$r" --policy-name "$p" --query PolicyDocument --output json || exit 1
    done
    for p in $attached; do
      v=$(aws iam get-policy --policy-arn "$p" --query Policy.DefaultVersionId) || exit 1
      aws iam get-policy-version --policy-arn "$p" --version-id "$v" --query PolicyVersion.Document --output json || exit 1
    done
  } | jq -s -r '[.[].Statement[] | select(.Effect == "Allow") | (.Action | if type == "array" then .[] else . end)] | unique[]'
}
# A boundary that would take away an action the role uses today breaks it at once: refused before anything is written,
# with what's missing.
for pair in tafs-cloud-lambda:tafs-lambda-boundary tafs-github-deploy:tafs-deploy-boundary tafs-android-release:tafs-release-boundary; do
  r=${pair%%:*}
  case ${pair#*:} in
    tafs-lambda-boundary) doc=$LAMBDA_BOUNDARY ;;
    tafs-deploy-boundary) doc=$DEPLOY_BOUNDARY ;;
    tafs-release-boundary) doc=$RELEASE_BOUNDARY ;;
  esac
  live=$(live_actions "$r")
  covered=$(jq -r '[.Statement[] | select(.Effect == "Allow") | (.Action | if type == "array" then .[] else . end)] | unique[]' <<<"$doc")
  missing=$(comm -23 <(sort -u <<<"$live") <(sort -u <<<"$covered"))
  if [ -n "$missing" ]; then
    echo "role $r uses actions ${pair#*:} wouldn't allow, so nothing was changed: $(tr '\n' ' ' <<<"$missing")" >&2
    exit 1
  fi
  standing=$(live_boundary "${pair#*:}")
  lost=$(taken_away "$standing" "$doc" | grep -vxF -f <(tr ', ' '\n\n' <<<"${DROP:-}" | sed '/^$/d') || true)
  if [ -n "$lost" ]; then
    echo "${pair#*:} would take away what it holds today, so nothing was changed: $(tr '\n' ' ' <<<"$lost")(name a secret to keep it, or put it in DROP to let it go)" >&2
    exit 1
  fi
done
boundary tafs-lambda-boundary "$LAMBDA_BOUNDARY"
boundary tafs-deploy-boundary "$DEPLOY_BOUNDARY"
boundary tafs-release-boundary "$RELEASE_BOUNDARY"
# Each role carries its own, from now on.
for pair in tafs-cloud-lambda:tafs-lambda-boundary tafs-github-deploy:tafs-deploy-boundary tafs-android-release:tafs-release-boundary; do
  r=${pair%%:*} b="arn:aws:iam::$ACCOUNT:policy/${pair#*:}"
  if [ "$(aws iam get-role --role-name "$r" --query Role.PermissionsBoundary.PermissionsBoundaryArn)" != "$b" ]; then
    aws iam put-role-permissions-boundary --role-name "$r" --permissions-boundary "$b"
    echo "role $r: boundary ${pair#*:}" >&2
  fi
done

TRUST=$(cat <<EOF
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Federated":"$OIDC"},"Action":"sts:AssumeRoleWithWebIdentity",
 "Condition":{"StringEquals":{"token.actions.githubusercontent.com:aud":"sts.amazonaws.com","token.actions.githubusercontent.com:sub":"$SUB:environment:infra"}}}]}
EOF
)
if aws iam get-role --role-name "$INFRA_ROLE" >/dev/null 2>&1; then
  aws iam update-assume-role-policy --role-name "$INFRA_ROLE" --policy-document "$TRUST"
else
  aws iam create-role --role-name "$INFRA_ROLE" --assume-role-policy-document "$TRUST" --max-session-duration 3600 --tags Key=project,Value=tafs >/dev/null
  echo "created role $INFRA_ROLE" >&2
fi
aws iam put-role-policy --role-name "$INFRA_ROLE" --policy-name infra-tafs --policy-document "$(infra_role_policy "$REGION" "$ACCOUNT" "$DESCRIBES")"
echo "infra role: set it as the infra environment's secret AWS_INFRA_ROLE:" >&2
echo "  aws iam get-role --role-name $INFRA_ROLE --query Role.Arn --output text | gh secret set AWS_INFRA_ROLE --repo $REPO --env infra" >&2
