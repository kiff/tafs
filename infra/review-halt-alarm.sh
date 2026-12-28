#!/usr/bin/env bash
# The ops desk's alarms on what tafs cloud logs by name. A store review account left halted
# (runtime/src/cloud/haltwatch.ts): tafs cloud's tick logs `review_account_halted` once a tick while a review account, or
# one of its tafs, has been halted an hour or more, and `review_halt_unread` when it can't read one. A turn of Coach's that
# tafs cloud begins by itself and that was refused (runtime/src/cloud/handler.ts): `coach_turn_refused`, never for an
# account's own wait (credits, a halt). The record of a use from Brazil (runtime/src/cloud/access-record.ts and
# front-door.ts), which its law asks for: `access_record_failed`, a use that wasn't kept, and `front_door_left_out`, a call
# that the front door passed on without saying where it came from. Each line becomes a count in CloudWatch (a metric filter on the function's
# log group), and an alarm on each publishes to the ops alert topic at one or more in an hour, and again when it's back
# to none. Run by a person with the account's own credentials, once; a rerun puts the same filters and alarms back.
# Not part of infra/aws.sh: the Infra workflow's role has no CloudWatch or SNS reach, and only a person widens it.
#
# The function logs as text (a timestamp and a request id before each line), so the filters match the event's name as an
# exact term, which only its own sweep or turn logs, not a JSON field.
#
#   infra/review-halt-alarm.sh             puts the filters and alarms
#   infra/review-halt-alarm.sh --dry-run   says what it would put, and calls nothing
set -euo pipefail
cd "$(dirname "$0")"
# Production's own name: aws.sh's $S is the test stack's ending, and empty there.
FN=$(sed -n 's/^FN=\([a-z-]*\).*/\1/p' aws.sh)
LOG_GROUP="/aws/lambda/$FN"
NAMESPACE=tafs-cloud
TOPIC_NAME=${TAFS_ALERT_TOPIC:-kiff-alerts}
DRY=false
[ "${1:-}" = "--dry-run" ] && DRY=true

# event name, metric name, alarm name: one row each.
ALARMS=(
  "review_account_halted ReviewAccountHalted tafs-cloud-review-account-halted"
  "review_halt_unread ReviewHaltUnread tafs-cloud-review-halt-unread"
  "coach_turn_refused CoachTurnRefused tafs-cloud-coach-turn-refused"
  "access_record_failed AccessRecordFailed tafs-cloud-access-record-failed"
  "front_door_left_out FrontDoorLeftOut tafs-cloud-front-door-left-out"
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
  # No lines in an hour is no fault: missing data never alarms. The OK action closes the alert once an hour has none.
  aws cloudwatch put-metric-alarm --alarm-name "$alarm" --namespace "$NAMESPACE" --metric-name "$metric" \
    --statistic Sum --period 3600 --evaluation-periods 1 --threshold 1 --comparison-operator GreaterThanOrEqualToThreshold \
    --treat-missing-data notBreaching --alarm-actions "$TOPIC" --ok-actions "$TOPIC"
  echo "put $metric on $LOG_GROUP and $alarm, to $TOPIC_NAME"
done
