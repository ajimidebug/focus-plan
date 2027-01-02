#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
die() { echo "$*" >&2; exit 1; }
[[ -f proxy-runtime/public-ip && -f proxy-runtime/tls.conf && -f proxy-runtime/offline-images && -f .env ]] || die "Existing offline HTTPS deployment required"
ip="$(cat proxy-runtime/public-ip)"
python3 - "$ip" <<'PY'
import ipaddress,sys
ip=ipaddress.IPv4Address(sys.argv[1])
assert ip.is_global and str(ip)==sys.argv[1]
PY
export FOCUS_SYNC_PREVIEW_ORIGIN="https://$ip"
base() { docker compose -p focus-plan-sync -f compose.https.yaml "$@"; }
preview() { docker compose -p focus-plan-sync -f compose.https.yaml -f compose.preview.yaml "$@"; }
exec 9>proxy-runtime/.deploy.lock
flock -n 9 || die "Another deployment or renewal is running"
tls=proxy-runtime/tls.conf
original=proxy-runtime/.tls.before-client-preview
marker=proxy-runtime/client-preview-active
get() {
  curl --noproxy '*' --connect-to "$ip:443:127.0.0.1:443" --connect-timeout 10 --max-time 20 -fsS "https://$ip$1"
}
health() {
  local i
  for i in 1 2 3 4 5; do
    if get /healthz; then echo; return 0; fi
    sleep 2
  done
  return 1
}
mount_ok() {
  local target="$1" id
  id="$(base ps -q sync)"
  [[ -n "$id" ]] || return 1
  docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$id" | grep -Fxq "focus-plan-sync_$target"
}
restore_base() {
  cp "$original" "$tls"
  base up -d --no-build --pull never sync proxy && base exec -T proxy nginx -t && health && mount_ok data
}
case "${1:-}" in
  enable)
    [[ ! -e "$marker" && ! -e "$original" ]] || die "Preview already active or needs recovery"
    [[ -f client-preview-assets/index.html && -f client-preview-assets/version.json ]] || die "Extract the verified preview bundle first"
    grep -Fq '<meta name="focus-sync-preview" content="1">' client-preview-assets/index.html || die "Not an isolated preview build"
    mount_ok data || die "Unexpected original data volume"
    # Independent disposable credential: a cached preview page must never have
    # the production credential after the original data volume is restored.
    if [[ ! -e proxy-runtime/.preview-token ]]; then
        python3 -c 'import secrets; print(secrets.token_urlsafe(32))' > proxy-runtime/.preview-token
    fi
    chmod 600 proxy-runtime/.preview-token
    FOCUS_SYNC_PREVIEW_TOKEN="$(cat proxy-runtime/.preview-token)"
    [[ "$FOCUS_SYNC_PREVIEW_TOKEN" =~ ^[A-Za-z0-9_-]{32,256}$ ]] || die "Invalid preview token"
    export FOCUS_SYNC_PREVIEW_TOKEN
    python3 - <<'PYTOKEN'
import os
with open(".env") as f:
    for line in f:
        if line.startswith("FOCUS_SYNC_TOKEN="):
            assert line.strip().split("=",1)[1] != os.environ["FOCUS_SYNC_PREVIEW_TOKEN"], "Preview credential must be distinct"
            break
    else:
        raise SystemExit("Missing original credential")
PYTOKEN
    preview config --format json | python3 -c 'import json,sys; c=json.load(sys.stdin); s=c["services"]["sync"]; data=[v for v in s["volumes"] if v["target"]=="/data"]; assert len(data)==1 and data[0]["source"]=="preview-data"; assert s["environment"]["FOCUS_SYNC_ORIGINS"]==sys.argv[1]; assert s["environment"]["FOCUS_SYNC_TOKEN"]==__import__("os").environ["FOCUS_SYNC_PREVIEW_TOKEN"]; assert len([v for v in c["services"]["proxy"]["volumes"] if v["target"]=="/usr/share/nginx/html/client-test"])==1' "$FOCUS_SYNC_PREVIEW_ORIGIN"
    cp "$tls" "$original"
    python3 - "$original" "$tls" <<'PY'
import sys,os
src,dst=sys.argv[1:]
with open(src) as f: s=f.read()
needle="    location / {\n        return 404;\n    }"
assert s.count(needle)==1 and "/client-test/" not in s, "Unexpected TLS configuration"
route="""    location = /client-test {
        return 302 /client-test/;
    }
    location ^~ /client-test/ {
        root /usr/share/nginx/html;
        index index.html;
        try_files $uri $uri/ =404;
        add_header Cache-Control "no-store";
    }
"""
with open(dst+".preview-new","w") as f: f.write(s.replace(needle,route+needle))
os.replace(dst+".preview-new",dst)
PY
    if preview up -d --no-build --pull never sync proxy && preview exec -T proxy nginx -t && health && mount_ok preview-data && get /client-test/ | grep -F 'focus-sync-preview' >/dev/null; then
      printf 'active\n' > "$marker"
      echo "Preview active; original cloud volume untouched"
    else
      echo "Preview failed; restoring original deployment" >&2
      if restore_base; then rm -f "$original"; else echo "Restore failed; original TLS backup retained" >&2; fi
      exit 1
    fi
    ;;
  disable)
    [[ -f "$original" ]] || die "Missing original configuration backup"
    restore_base || die "Base restoration failed; retained backup for retry"
    rm -f "$marker" "$original"
    echo "Preview disabled; original volume restored, test volume retained"
    ;;
  *) die "Usage: client-preview.sh enable|disable" ;;
esac
