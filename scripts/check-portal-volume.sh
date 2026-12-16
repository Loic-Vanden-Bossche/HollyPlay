#!/bin/sh
# A local-path claim can share a larger filesystem. Report both constraints.
set -eu
used=$(du -sk /var/lib/postgresql | awk 'NR==1 {print $1}')
free=$(df -Pk /var/lib/postgresql | awk 'NR==2 {print $4}')
test -n "$used" && test -n "$free" || exit 2
budget=${PORTAL_BUDGET_KIB:-1048576}
printf '{"event":"portal_volume","usedKiB":%d,"budgetKiB":%d,"freeKiB":%d}\n' "$used" "$budget" "$free"
test "$((used * 100))" -lt "$((budget * 80))" && test "$free" -ge 102400
