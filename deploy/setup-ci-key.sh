#!/usr/bin/env bash
# Run ONCE from your Mac:  bash deploy/setup-ci-key.sh
# Adds a CI-only SSH key to root on the VPS (pinned to the deploy script, no
# shell/forwarding/pty) and stores it in the repo's GitHub Actions secrets.
# The private key exists only in a temp dir and is deleted on exit.
set -euo pipefail
REPO=rishaimishra/medical_pos
HOST=187.127.135.123
HOST_FP=SHA256:KVup64SQ62O7mPfWxSfOgDdtnFUbMojsemzWpdoBs38   # checked against the server 2026-11-27

K=$(mktemp -d); trap 'rm -rf "$K"' EXIT
ssh-keyscan -t ed25519 "$HOST" >"$K/known_hosts" 2>/dev/null
[ "$(ssh-keygen -lf "$K/known_hosts" | awk '{print $2}')" = "$HOST_FP" ] || { echo "host key mismatch, aborting" >&2; exit 1; }
ssh-keygen -q -t ed25519 -N '' -C medical-pos-ci -f "$K/ci"

printf 'command="/usr/local/bin/medical-pos-deploy",restrict %s\n' "$(cat "$K/ci.pub")" |
  ssh hostinger-vps 'set -e; f=/root/.ssh/authorized_keys; mkdir -p /root/backups
    cp -p $f /root/backups/authorized_keys.bak-$(date +%Y%m%d-%H%M%S)
    [ -z "$(tail -c1 $f)" ] || echo >> $f; cat >> $f'

echo "restriction check - the next line should say: rejected command"
ssh -F /dev/null -i "$K/ci" -o IdentitiesOnly=yes -o IdentityAgent=none \
    -o UserKnownHostsFile="$K/known_hosts" -o BatchMode=yes "root@$HOST" id || true

gh secret set VPS_SSH_KEY     -R "$REPO" <"$K/ci"
gh secret set VPS_KNOWN_HOSTS -R "$REPO" <"$K/known_hosts"
gh secret set VPS_HOST        -R "$REPO" -b "$HOST"
echo "done. now re-run the failed deploy job:  gh run rerun 46033050531 --failed -R $REPO"
