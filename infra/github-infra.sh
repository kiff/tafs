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
#   infra/github-infra.sh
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
READS=$(live_reads tafs-cloud-lambda tafs-cloud-access)
UPLOAD_KEY=$(live_reads tafs-android-release read-upload-key | jq -r 'if length == 1 then .[0] else error("the release role reads \(length) secrets, not one") end')
DESCRIBES=$(jq -c --arg k "$UPLOAD_KEY" '. + [$k] | unique' <<<"$READS")
echo "the function's role reads $(jq length <<<"$READS") secrets; the release role reads the upload key" >&2

# Each boundary: made, or given a new default version when it differs (the oldest goes
# when IAM's five are kept).
boundary() {
  local name=$1 doc=$2 arn="arn:aws:iam::$ACCOUNT:policy/$1"
  if current=$(aws iam get-policy --policy-arn "$arn" --query Policy.DefaultVersionId 2>/dev/null); then
    live=$(aws iam get-policy-version --policy-arn "$arn" --version-id "$current" --query PolicyVersion.Document --output json)
    if [ "$(jq -S -c . <<<"$live")" != "$(jq -S -c . <<<"$doc")" ]; then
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
  # Each role carries its own, from now on.
}
boundary tafs-lambda-boundary "$(tafs_lambda_boundary "$REGION" "$ACCOUNT" "$READS")"
boundary tafs-deploy-boundary "$(tafs_deploy_boundary "$REGION" "$ACCOUNT")"
boundary tafs-release-boundary "$(tafs_release_boundary "$REGION" "$ACCOUNT" "$UPLOAD_KEY")"
# Every action a role's live policies allow, inline and attached (the function's role has AWS's basic execution role).
live_actions() {
  local r=$1 p v
  {
    for p in $(aws iam list-role-policies --role-name "$r" --query 'PolicyNames[]'); do
      aws iam get-role-policy --role-name "$r" --policy-name "$p" --query PolicyDocument --output json
    done
    for p in $(aws iam list-attached-role-policies --role-name "$r" --query 'AttachedPolicies[].PolicyArn'); do
      v=$(aws iam get-policy --policy-arn "$p" --query Policy.DefaultVersionId)
      aws iam get-policy-version --policy-arn "$p" --version-id "$v" --query PolicyVersion.Document --output json
    done
  } | jq -s -r '[.[].Statement[] | select(.Effect == "Allow") | (.Action | if type == "array" then .[] else . end)] | unique[]'
}
# A boundary that would take away an action the role uses today breaks it at once: refused, with what's missing.
for pair in tafs-cloud-lambda:tafs-lambda-boundary tafs-github-deploy:tafs-deploy-boundary tafs-android-release:tafs-release-boundary; do
  r=${pair%%:*} b="arn:aws:iam::$ACCOUNT:policy/${pair#*:}"
  v=$(aws iam get-policy --policy-arn "$b" --query Policy.DefaultVersionId)
  covered=$(aws iam get-policy-version --policy-arn "$b" --version-id "$v" --query PolicyVersion.Document --output json |
    jq -r '[.Statement[] | select(.Effect == "Allow") | (.Action | if type == "array" then .[] else . end)] | unique[]')
  missing=$(comm -23 <(live_actions "$r" | sort -u) <(sort -u <<<"$covered"))
  if [ -n "$missing" ]; then
    echo "role $r uses actions ${pair#*:} doesn't allow, so it isn't put on: $(tr '\n' ' ' <<<"$missing")" >&2
    exit 1
  fi
done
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
