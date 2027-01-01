#!/usr/bin/env bash
# Requires explicit authorization to install or renew on the target host.
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
dc() { docker compose -p focus-plan-sync -f compose.https.yaml "$@"; }
offline() { [[ "${FOCUS_SYNC_OFFLINE:-0}" == 1 || -f proxy-runtime/offline-images ]]; }
certbot() {
    if offline; then dc run --rm --no-deps --pull never certbot "$@"
    else dc run --rm --no-deps certbot "$@"; fi
}
die() { echo "$*" >&2; exit 1; }
validate_ip() {
    python3 - "$1" <<'PY'
import ipaddress, sys
ip = ipaddress.IPv4Address(sys.argv[1])
if not ip.is_global or str(ip) != sys.argv[1]:
    raise SystemExit("A canonical public IPv4 address is required")
PY
}
health() {
    local attempt
    for attempt in 1 2 3 4 5; do
        if curl --noproxy '*' --connect-to "$ip:443:127.0.0.1:443" --connect-timeout 10 --max-time 30 -fsS "https://$ip/healthz"; then
            echo
            return 0
        fi
        sleep 2
    done
    die "Trusted HTTPS health check failed"
}
mkdir -p proxy-runtime
exec 9>proxy-runtime/.deploy.lock
flock -n 9 || die "Another deployment or renewal is running"
case "${1:-}" in
  install)
    ip="${2:?Usage: deploy-ip.sh install PUBLIC_IPV4 [ACME_EMAIL]}"
    validate_ip "$ip"
    email="${3:-}"
    if [[ -f proxy-runtime/public-ip ]]; then
        [[ "$(cat proxy-runtime/public-ip)" == "$ip" ]] || die "Existing deployment uses a different IP; do not replace its certificate or data."
    else
        printf '%s\n' "$ip" > proxy-runtime/public-ip
    fi
    if [[ ! -e .env ]]; then
        # Never echo credentials; retain the token when the stack is restarted.
        python3 - <<'PY' > .env
import secrets
print("FOCUS_SYNC_TOKEN=" + secrets.token_urlsafe(32))
print("FOCUS_SYNC_ORIGINS=https://ajimidebug.github.io")
PY
    fi
    chmod 600 .env
    cp proxy/http.conf proxy-runtime/http.conf
    dc config --quiet
    if offline; then
        # A verified offline bundle includes the built sync image; do not contact a registry.
        for image in nginx:1.28-alpine certbot/certbot:v5.4.0 focus-plan-sync-sync:latest; do
            docker image inspect "$image" >/dev/null || die "Missing offline image: $image"
        done
        printf '1\n' > proxy-runtime/offline-images
        dc up -d --no-build --pull never sync proxy
    else
        dc up -d --build sync proxy
    fi
    # Stage first, with isolated temporary ACME state. Do not store a staging
    # certificate in the production renewal directory or configure nginx for it.
    if ! dc exec -T proxy test -s "/etc/letsencrypt/live/$ip/fullchain.pem"; then
        contact=(--register-unsafely-without-email)
        if [[ -n "$email" ]]; then contact=(--email "$email"); fi
        common=(certonly --non-interactive --agree-tos "${contact[@]}" --preferred-profile shortlived --webroot --webroot-path /var/www/acme --ip-address "$ip" --cert-name "$ip")
        certbot "${common[@]}" --staging --config-dir /tmp/focus-acme-staging --work-dir /tmp/focus-acme-work --logs-dir /tmp/focus-acme-logs
        certbot "${common[@]}" --keep-until-expiring
    fi
    tls=proxy-runtime/tls.conf
    if [[ -f "$tls" ]]; then cp "$tls" proxy-runtime/.tls.previous; fi
    sed "s/@@IP@@/$ip/g" proxy/tls.conf.template > proxy-runtime/.tls.new
    mv proxy-runtime/.tls.new "$tls"
    if ! dc exec -T proxy nginx -t; then
        if [[ -f proxy-runtime/.tls.previous ]]; then
            mv proxy-runtime/.tls.previous "$tls"
        else
            rm -f "$tls"
        fi
        die "TLS configuration failed; previous nginx configuration restored"
    fi
    dc exec -T proxy nginx -s reload
    rm -f proxy-runtime/.tls.previous
    health
    ;;
  renew)
    [[ -f proxy-runtime/public-ip && -f proxy-runtime/tls.conf ]] || die "No configured HTTPS deployment"
    ip="$(cat proxy-runtime/public-ip)"
    validate_ip "$ip"
    # Certbot uses the stored IP identifier, webroot and shortlived profile.
    certbot renew --non-interactive
    dc exec -T proxy nginx -t
    dc exec -T proxy nginx -s reload
    health
    ;;
  *)
    die "Usage: deploy-ip.sh install PUBLIC_IPV4 [ACME_EMAIL] | renew"
    ;;
esac
