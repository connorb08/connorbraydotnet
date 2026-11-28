#!/usr/bin/env bash

set -euo pipefail

for command in curl jq; do
  command -v "$command" > /dev/null || {
    printf 'Vault AWS credentials require %s.\n' "$command" >&2
    exit 1
  }
done

requested_at="$(date +%s)"
response="$(curl --fail --silent --show-error --connect-timeout 2 --max-time 30 \
  http://127.0.0.1:8100/v1/aws/sts/admin)"

jq --exit-status --argjson requested_at "$requested_at" '
  def nonempty_string: type == "string" and length > 0;
  if (.data.access_key | nonempty_string)
    and (.data.secret_key | nonempty_string)
    and (.data.security_token | nonempty_string)
    and (.lease_duration | type == "number" and . > 0)
  then {
    Version: 1,
    AccessKeyId: .data.access_key,
    SecretAccessKey: .data.secret_key,
    SessionToken: .data.security_token,
    Expiration: (($requested_at + .lease_duration) | strftime("%Y-%m-%dT%H:%M:%SZ"))
  }
  else error("Vault returned invalid AWS STS credentials")
  end
' <<< "$response"
