#!/usr/bin/env bash
# Upgrade only the installed sync image from its local running image.
# Keep original credentials, production volume, reverse proxy and TLS intact.
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
die(){ echo "$*" >&2; exit 1; }
[[ -f .env && -f proxy-runtime/offline-images && -f proxy-runtime/public-ip && -f proxy-runtime/tls.conf && ! -e proxy-runtime/client-preview-active && ! -e proxy-runtime/.tls.before-client-preview ]] || die "Existing production offline HTTPS service required; stop preview first"
exec 9>proxy-runtime/.deploy.lock
flock -n 9 || die "Deployment or renewal in progress"
dc(){ docker compose -p focus-plan-sync -f compose.https.yaml "$@"; }
ip="$(cat proxy-runtime/public-ip)"
python3 - "$ip" <<'PY'
import ipaddress,sys
ip=ipaddress.IPv4Address(sys.argv[1])
assert ip.is_global and str(ip)==sys.argv[1]
PY
tag=focus-plan-sync-sync:latest
running="$(dc ps -q sync)"
[[ -n "$running" ]] || die "No running production sync container"
[[ "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$running")" == focus-plan-sync_data ]] || die "Unexpected data mount"
old="$(docker inspect --format '{{.Image}}' "$running")"
[[ "$(docker image inspect --format '{{.Id}}' "$tag")" == "$old" ]] || die "Running image and local tag differ"
original_env="$(sha256sum .env)"
read_workspace(){
  docker exec "$1" python -c 'import os,json,urllib.request; req=urllib.request.Request("http://127.0.0.1:8787/v1/state",headers={"Authorization":"Bearer "+os.environ["FOCUS_SYNC_TOKEN"]}); x=json.load(urllib.request.urlopen(req,timeout=5)); assert x["protocol"]==1; print(x["workspace"])'
}
public_health(){
  curl --noproxy '*' --connect-to "$ip:443:127.0.0.1:443" --connect-timeout 4 --max-time 8 -fsS "https://$ip/healthz"
}
ready(){
  local attempt current
  for attempt in $(seq 1 15); do
    current="$(dc ps -q sync)"
    if [[ -n "$current" ]] && [[ "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$current")" == focus-plan-sync_data ]] &&
       [[ "$(read_workspace "$current" 2>/dev/null)" == "$workspace" ]] &&
       public_health 2>/dev/null | python3 -c 'import json,sys; x=json.load(sys.stdin); assert x.get("ok") is True and x.get("pausedSessions") is True and x.get("legacyRestArchive") is True' 2>/dev/null; then
      return 0
    fi
    sleep 3
  done
  return 1
}
workspace="$(read_workspace "$running")"
[[ "$workspace" =~ ^[a-f0-9]{32}$ ]] || die "Cannot verify original workspace with original credential"
if public_health | python3 -c 'import json,sys; x=json.load(sys.stdin); assert x.get("ok") is True and x.get("pausedSessions") is True and x.get("legacyRestArchive") is True' 2>/dev/null; then
  echo "Paused-session and legacy-rest support already active; original credential and workspace verified"
  exit 0
fi
stamp="$(date -u +%Y%m%dT%H%M%SZ)-$$"
backup_tag="focus-plan-sync-sync:rollback-$stamp"
candidate="focus-plan-sync-sync:paused-$stamp"
docker tag "$old" "$backup_tag"
context="$(mktemp -d)"
trap 'rm -rf "$context"' EXIT
install -m 644 server.py schema.json "$context/"
printf 'FROM %s\nCOPY --chown=10001:10001 server.py schema.json /app/\n' "$backup_tag" > "$context/Dockerfile"
# The source image is already local; use the local classic image builder.
# No package installation, external network access or registry pulls.
DOCKER_BUILDKIT=0 docker build --network=none --pull=false -t "$candidate" "$context"
docker run --rm --network none --entrypoint python "$candidate" -c 'import json,server; x={"format":1,"photos":{},"data":{"version":1,"settings":{},"days":{},"ledger":[],"memoRest":{"version":1,"intervals":[{"id":"old","startedAt":1}]},"memoSchedule":{"sessions":[{"status":"paused","chunks":[{"start":1,"end":2}]}]}}}; server.validate_snapshot(json.dumps(x).encode()); x["data"]["memoSchedule"]["sessions"][0]["status"]="running"; exec("try:\n server.validate_snapshot(json.dumps(x).encode())\nexcept ValueError: pass\nelse: raise AssertionError(\"running accepted\")")'
# SQLite's online backup avoids copying a live WAL database as ordinary files.
# Keep it inside the existing protected production data volume.
docker exec -i "$running" python - "$stamp" <<'PY'
import os,sqlite3,sys
from pathlib import Path
os.umask(0o077)
source=Path(os.environ.get("FOCUS_SYNC_DB","/data/sync.sqlite3")).resolve()
assert source.parent==Path("/data") and source.is_file()
target=source.parent/("before-paused-"+sys.argv[1]+".sqlite3")
assert not target.exists()
with sqlite3.connect(source.as_uri()+"?mode=ro",uri=True) as db, sqlite3.connect(target) as backup:
    db.backup(backup)
    assert backup.execute("PRAGMA quick_check").fetchone()[0]=="ok"
print("Production database backup verified; stored in existing data volume")
PY
[[ "$(sha256sum .env)" == "$original_env" ]] || die "Credentials/configuration changed during preparation"
docker tag "$candidate" "$tag"
if dc up -d --no-build --pull never --no-deps --force-recreate sync && ready &&
   [[ "$(sha256sum .env)" == "$original_env" ]]; then
  echo "Sync compatibility upgrade successful (paused sessions and legacy rest); existing token, workspace, volume and TLS preserved"
else
  echo "Upgrade verification failed; restoring original image" >&2
  docker tag "$backup_tag" "$tag"
  if dc up -d --no-build --pull never --no-deps --force-recreate sync; then
    echo "Original image restored; database and local backup retained" >&2
  else
    echo "Automatic rollback failed; original image tag and database retained" >&2
  fi
  exit 1
fi
