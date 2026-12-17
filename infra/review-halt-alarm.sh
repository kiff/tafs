#!/usr/bin/env bash
# The ops desk's alarm on a store review account left halted (runtime/src/cloud/haltwatch.ts): tafs cloud's tick logs
# `review_account_halted` once a tick while a review account, or one of its tafs, has been halted an hour or more, and
# `review_halt_unread` when it can't read one. Each line becomes a count in CloudWatch (a metric filter on the function's
# log group), and an alarm on each publishes to the ops alert topic at one or more in an hour, and again when it's back
# to none. Run by a person with the account's own credentials, once; a rerun puts the same filters and alarms back.
# Not part of infra/aws.sh: the Infra workflow's role has no CloudWatch or SNS reach, and only a person widens it.
#
# The function logs as text (a timestamp and a request id before each line), so the filters match the event's name as an
# exact term, which only haltwatch.ts logs, not a JSON field.
#
#   infra/review-halt-alarm.sh             puts the filters and alarms
#   infra/review-halt-alarm.sh --dry-run   says what it would put, and calls nothing
set -euo pipefail
cd "$(dirname "$0")"
FN=$(sed -n 's/^FN=//p' aws.sh)
LOG_GROUP="/aws/lambda/$FN"
NAMESPACE=tafs-cloud
TOPIC_NAME=${TAFS_ALERT_TOPIC:-kiff-alerts}
DRY=false
[ "${1:-}" = "--dry-run" ] && DRY=true

# event name, metric name, alarm name: one row each.
ALARMS=(
  "review_account_halted ReviewAccountHalted tafs-cloud-review-account-halted"
  "review_halt_unread ReviewHaltUnread tafs-cloud-review-halt-unread"
)

if $DRY; then
  for row in "${ALARMS[@]}"; do
    read -r event metric alarm <<<"$row"
    echo "filter $metric on $LOG_GROUP: \"$event\"; alarm $alarm: $NAMESPACE/$metric, Sum over 3600s >= 1, to $TOPIC_NAME"
  done
  exit 0
fi

# The topic by its name; its ARN (which carries the account) is never printed.
TOPIC=$(aws sns list-topics --query "Topics[?ends_with(TopicArn, ':$TOPIC_NAME')].TopicArn | [0]" --output text)
if [ -z "$TOPIC" ] || [ "$TOPIC" = None ]; then echo "no SNS topic named $TOPIC_NAME in this region" >&2; exit 1; fi

for row in "${ALARMS[@]}"; do
  read -r event metric alarm <<<"$row"
  aws logs put-metric-filter --log-group-name "$LOG_GROUP" --filter-name "$metric" --filter-pattern "\"$event\"" \
    --metric-transformations "metricName=$metric,metricNamespace=$NAMESPACE,metricValue=1"
  # No lines in an hour is no halt: missing data never alarms. The OK action closes the alert once the halt is lifted.
  aws cloudwatch put-metric-alarm --alarm-name "$alarm" --namespace "$NAMESPACE" --metric-name "$metric" \
    --statistic Sum --period 3600 --evaluation-periods 1 --threshold 1 --comparison-operator GreaterThanOrEqualToThreshold \
    --treat-missing-data notBreaching --alarm-actions "$TOPIC" --ok-actions "$TOPIC"
  echo "put $metric on $LOG_GROUP and $alarm, to $TOPIC_NAME"
done
