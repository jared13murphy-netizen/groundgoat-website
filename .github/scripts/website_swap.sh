# Zero-downtime website swap on gg-app-1 — sent to the server by
# deploy-aws.yml as `on app1 "$(cat .github/scripts/website_swap.sh)"`.
#
# Why (owner 12/21: "we can never be down"; proof 12/23): every production
# website deploy on 12/23 — 9 of 9 (01:19, 02:34, 05:12, 07:14, 08:48, 14:28,
# 16:34, 17:24, 19:27 UTC) — gave visitors HTTP 502s (23 in all) at the second
# `docker compose up -d website` replaced the container. nginx sent
# www.groundgoat.com to 127.0.0.1:3000 only, and for about a second nothing
# answered there ("connect() failed (111)", "recv() failed (104)",
# "upstream prematurely closed connection" in /var/log/nginx/error.log).
#
# How (the same idea as the backend's blue/green, which gave 0 errors):
#   1. nginx reaches the website through `upstream gg_website` (one-time,
#      idempotent change of the four `proxy_pass http://127.0.0.1:3000;`
#      lines; `nginx -t` before every reload, the old file put back on any
#      failure).
#   2. A standby copy of the NEW image starts on 127.0.0.1:3001 and must
#      answer 200 before anything else changes.
#   3. nginx is pointed at the standby (graceful reload: requests already on
#      the old container finish), then the old container drains.
#   4. The real website container is recreated on 3000 and must answer 200.
#   5. nginx is pointed back at 3000 (standby kept as backup while it drains),
#      then the standby stops.
# At every step at least one healthy copy is behind nginx. If a step fails
# the deploy stops with the site still served (old container, or standby).
#
# Paths, service and Host can be overridden: for the stand-in test
# (.github/scripts/website_swap.test.sh) and for the sandbox proof run
# described in the pull request.
GG_DIR=${GG_DIR:-/opt/gg}
SITE=${GG_NGINX_SITE:-/etc/nginx/sites-enabled/gg}
UPSTREAM_CONF=${GG_NGINX_UPSTREAM:-/etc/nginx/conf.d/gg-upstream-gg_website.conf}
SERVICE=${GG_WEB_SERVICE:-website}           # compose service of the website
HOST_HDR=${GG_WEB_HOST:-www.groundgoat.com}  # Host the health check sends
STANDBY=${GG_WEB_STANDBY:-gg-website-standby}
LIVE_PORT=3000
STANDBY_PORT=3001
UP_FLAGS=${GG_SWAP_UP_FLAGS:---no-build}  # proof runs add --force-recreate
WAIT_S=${GG_SWAP_WAIT_S:-120}
DRAIN_S=${GG_SWAP_DRAIN_S:-10}

cd "$GG_DIR"

answers() { # port -> 0 when the website answers 200 on it
  [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -H "Host: $HOST_HDR" "http://127.0.0.1:$1/")" = 200 ]
}
wait_answers() { # port seconds
  local i
  for i in $(seq 1 "$2"); do answers "$1" && return 0; sleep 1; done
  return 1
}
write_upstream() { # primary backup
  printf 'upstream gg_website {\n    server 127.0.0.1:%s max_fails=1 fail_timeout=2s;\n    server 127.0.0.1:%s backup;\n}\n' "$1" "$2" \
    | sudo tee "$UPSTREAM_CONF.new" >/dev/null
  sudo mv "$UPSTREAM_CONF.new" "$UPSTREAM_CONF"
}
reload_nginx() {
  sudo nginx -t >/dev/null 2>&1 || { sudo nginx -t || true; return 1; }
  sudo systemctl reload nginx
}
in_place_restart() { # the old way, only when the safe way cannot be set up
  echo "::warning::website swap: $1 — restarting in place (old behaviour)"
  sudo docker compose up -d $UP_FLAGS "$SERVICE"
}

# ── 1. nginx -> upstream gg_website (once) ───────────────────────────────
OLD_PASS='proxy_pass http://127.0.0.1:3000;'
NEW_PASS='proxy_pass http://gg_website;'
if sudo grep -qF "$OLD_PASS" "$SITE"; then
  # Every website proxy_pass must set its own Host header: through a named
  # upstream nginx would otherwise send "Host: gg_website".
  if sudo grep -nF -A2 -B2 "$OLD_PASS" "$SITE" | awk -v want="$OLD_PASS" '
      index($0, want) { n++ } /proxy_set_header Host / { h++ } END { exit !(n > 0 && h >= n) }'; then
    sudo cp -p "$SITE" "$SITE.bak-website-swap"
    write_upstream "$LIVE_PORT" "$STANDBY_PORT"
    sudo sed -i "s#$OLD_PASS#$NEW_PASS#" "$SITE"
    if ! reload_nginx; then
      sudo cp -p "$SITE.bak-website-swap" "$SITE"
      sudo rm -f "$UPSTREAM_CONF"
      reload_nginx || true
      in_place_restart "nginx would not take the gg_website upstream (restored)"
      exit 0
    fi
    echo "nginx: website now behind upstream gg_website"
  else
    in_place_restart "a website proxy_pass has no Host header next to it"
    exit 0
  fi
fi
if ! sudo grep -qF "$NEW_PASS" "$SITE" || [ ! -f "$UPSTREAM_CONF" ]; then
  in_place_restart "nginx is not set up for the gg_website upstream"
  exit 0
fi

# ── 2. standby copy of the new image on 3001 ────────────────────────────
# A standby left by an earlier run that stopped half-way may be the copy
# visitors are on: move them back to 3000 first (only if 3000 answers).
if sudo docker ps -a --format '{{.Names}}' | grep -qx "$STANDBY"; then
  if answers "$LIVE_PORT"; then
    write_upstream "$LIVE_PORT" "$STANDBY_PORT"
    reload_nginx
    sleep "$DRAIN_S"
  else
    echo "::error::an earlier standby is still the only copy answering; not touching it"
    exit 1
  fi
fi
sudo docker rm -f "$STANDBY" >/dev/null 2>&1 || true
sudo docker compose run -d --no-deps --name "$STANDBY" -p "127.0.0.1:$STANDBY_PORT:3000" "$SERVICE" >/dev/null
if ! wait_answers "$STANDBY_PORT" "$WAIT_S"; then
  sudo docker logs --tail 30 "$STANDBY" 2>&1 | grep -v '://' || true
  sudo docker rm -f "$STANDBY" >/dev/null 2>&1 || true
  echo "::error::the new website image never answered on the standby port; nothing was changed, the old website is still serving"
  exit 1
fi
echo "standby (new image) answers on $STANDBY_PORT"

# ── 3. traffic to the standby; the old container drains ─────────────────
write_upstream "$STANDBY_PORT" "$LIVE_PORT"
reload_nginx
sleep "$DRAIN_S"

# ── 4. the real website container, new image, on 3000 ───────────────────
sudo docker compose up -d $UP_FLAGS "$SERVICE"
if ! wait_answers "$LIVE_PORT" "$WAIT_S"; then
  echo "::error::the recreated website never answered on $LIVE_PORT; visitors stay on the standby (new image) until this is fixed"
  exit 1
fi

# ── 5. traffic back to 3000; the standby drains and stops ───────────────
write_upstream "$LIVE_PORT" "$STANDBY_PORT"
reload_nginx
sleep "$DRAIN_S"
sudo docker stop -t 20 "$STANDBY" >/dev/null 2>&1 || true
sudo docker rm -f "$STANDBY" >/dev/null 2>&1 || true
echo "website swapped with no gap (standby $STANDBY_PORT -> live $LIVE_PORT)"
