#!/usr/bin/env bash
# Says which settings of a stack's two functions aren't as infra/settings.tsv has them, beside the other stack's as this
# computer last read it. It reads the functions and changes nothing on them, writes names and never a value, and never
# fails the run that calls it. Run it once for each stack from one computer that reaches both: a run of infra/aws.sh on a
# machine that's thrown away has no other stack to compare with, and says only which settings the file doesn't have.
#
# Usage: [TAFS_STACK=test] infra/settings.sh
# Config: TAFS_SETTINGS_DIR ($HOME/.tafs-settings), where what's compared is kept
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
case "${TAFS_STACK:-}" in
  "") S="" STACK=production ;;
  test) S=-test STACK=test ;;
  *) echo "TAFS_STACK is test or unset, not \"$TAFS_STACK\"" >&2; exit 0 ;;
esac
for fn in tafs-cloud tafs-cloud-stream; do
  name=tafs-cloud$S${fn#tafs-cloud}
  echo "settings of $name:" >&2
  aws --region eu-west-1 lambda get-function-configuration --function-name "$name" --query Environment.Variables --output json |
    python3 "$HERE/settings_alike.py" "$HERE/settings.tsv" "${TAFS_SETTINGS_DIR:-$HOME/.tafs-settings}/$fn" "$STACK" >&2 ||
    echo "settings: they couldn't be compared" >&2
done
exit 0
