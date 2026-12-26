#!/bin/bash
# Test for website_swap.sh with stand-in docker / nginx / curl / sudo / sed.
# Run: bash .github/scripts/website_swap.test.sh
# Checks, for the 12/23 nginx file shape: (a) at every moment nginx's primary
# or backup is a copy that answers, (b) the four proxy_pass lines move to the
# gg_website upstream with their Host headers kept, (c) every failure path
# stops with a copy still serving, (d) a second run needs no nginx change.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
SCRIPT="$HERE/website_swap.sh"
fail() { echo "FAIL: $*"; exit 1; }

setup() {
  T=$(mktemp -d); export T
  mkdir -p "$T/bin" "$T/gg" "$T/state"
  cat > "$T/site" <<'NGX'
server {
    server_name groundgoat.com;
    location = /.well-known/assetlinks.json {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host www.groundgoat.com;
    }
    location = /.well-known/apple-app-site-association {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host www.groundgoat.com;
    }
}
server {
    server_name www.groundgoat.com;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
    }
}
server {
    server_name sandbox.groundgoat.com;
    location / { proxy_pass http://172.31.40.129:3000; proxy_set_header Host $host; }
}
server {
    listen 80 default_server;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
    }
}
NGX
  echo up > "$T/state/live"          # 3000 answers
  : > "$T/log"
  # sudo: just run it
  printf '#!/bin/bash\nexec "$@"\n' > "$T/bin/sudo"
  # sed -i (GNU form on the server; BSD sed here)
  cat > "$T/bin/sed" <<'EOF'
#!/bin/bash
if [ "$1" = -i ]; then python3 - "$2" "$3" <<'PY'
import sys
expr, path = sys.argv[1], sys.argv[2]
_, old, new, _ = expr.split('#')
s = open(path).read(); open(path, 'w').write(s.replace(old, new))
PY
else exec /usr/bin/sed "$@"; fi
EOF
  # nginx -t: fails when NGINX_BAD is set; records what nginx would route to
  cat > "$T/bin/nginx" <<'EOF'
#!/bin/bash
[ -n "${NGINX_BAD:-}" ] && { echo "nginx: bad config" >&2; exit 1; }
exit 0
EOF
  # systemctl reload nginx: the upstream file becomes live; check (a)
  cat > "$T/bin/systemctl" <<'EOF'
#!/bin/bash
echo "reload" >> "$T/log"
cp "$GG_NGINX_UPSTREAM" "$T/state/live_upstream" 2>/dev/null || rm -f "$T/state/live_upstream"
EOF
  # curl -> 200 when that port's copy is up
  cat > "$T/bin/curl" <<'EOF'
#!/bin/bash
url=${@: -1}; port=$(echo "$url" | sed -E 's#.*:([0-9]+)/.*#\1#')
f=$T/state/live; [ "$port" = 3001 ] && f=$T/state/standby
[ "$(cat "$f" 2>/dev/null)" = up ] && printf 200 || printf 000
EOF
  # docker: compose run (standby), compose up (live recreate), ps/rm/stop/logs
  cat > "$T/bin/docker" <<'EOF'
#!/bin/bash
echo "docker $*" >> "$T/log"
check() { # (a): a copy behind nginx answers
  u=$T/state/live_upstream
  [ -f "$u" ] || { [ "$(cat $T/state/live)" = up ] || echo "GAP: no upstream, 3000 down" >> $T/log; return; }
  p=$(grep -m1 -oE '127.0.0.1:[0-9]+ max_fails' "$u" | grep -oE ':[0-9]+' | tr -d :)
  b=$(grep -oE '127.0.0.1:[0-9]+ backup' "$u" | grep -oE ':[0-9]+' | tr -d :)
  ok=0; for q in $p $b; do f=$T/state/live; [ $q = 3001 ] && f=$T/state/standby; [ "$(cat $f 2>/dev/null)" = up ] && ok=1; done
  [ $ok = 1 ] || echo "GAP: nginx has $p/$b, none up" >> $T/log
}
case "$1 $2" in
  "compose run") [ -n "${STANDBY_DEAD:-}" ] || echo up > $T/state/standby; echo standby > $T/state/standby_exists ;;
  "compose up") echo down > $T/state/live; check; [ -n "${LIVE_DEAD:-}" ] || echo up > $T/state/live; check ;;
  "ps -a") [ -f $T/state/standby_exists ] && echo gg-website-standby; true ;;
  "rm -f"|"stop -t") check_before=1; echo down > $T/state/standby; rm -f $T/state/standby_exists; check ;;
  *) ;;
esac
exit 0
EOF
  printf '#!/bin/bash\nexit 0\n' > "$T/bin/sleep"
  chmod +x "$T/bin/"*
  export PATH="$T/bin:$PATH" GG_DIR="$T/gg" GG_NGINX_SITE="$T/site" GG_NGINX_UPSTREAM="$T/upstream.conf" \
         GG_SWAP_WAIT_S=3 GG_SWAP_DRAIN_S=0
}
run() { bash -c "set -euo pipefail; $(cat "$SCRIPT")" > "$T/out" 2>&1; echo $? > "$T/rc"; }

# 1. first run on today's nginx file: migrates, swaps, never a gap
setup; run
[ "$(cat $T/rc)" = 0 ] || { cat $T/out; fail "first run exit $(cat $T/rc)"; }
grep -q GAP "$T/log" && { cat "$T/log"; fail "a moment with nothing answering"; }
[ "$(grep -c 'proxy_pass http://gg_website;' $T/site)" = 4 ] || fail "4 website proxy_pass lines not moved"
grep -q 'proxy_pass http://127.0.0.1:3000;' $T/site && fail "an old proxy_pass is left"
grep -q 'proxy_pass http://172.31.40.129:3000;' $T/site || fail "the sandbox line was touched"
[ "$(grep -c 'proxy_set_header Host' $T/site)" = 5 ] || fail "Host headers changed"
grep -q 'server 127.0.0.1:3000 max_fails=1 fail_timeout=2s;' $T/upstream.conf || fail "upstream not back on 3000"
grep -q 'server 127.0.0.1:3001 backup;' $T/upstream.conf || fail "standby not the backup"
[ "$(cat $T/state/live)" = up ] && [ "$(cat $T/state/standby 2>/dev/null)" != up ] || fail "end state wrong"
[ "$(grep -c reload $T/log)" = 3 ] || fail "expected 3 graceful reloads, got $(grep -c reload $T/log)"
# standby answered BEFORE traffic moved to it, and the live copy was replaced only after
awk '/compose run/{r=NR} /compose up/{u=NR} END{exit !(r && u && r<u)}' $T/log || fail "order wrong"

# 2. second run: nginx already set up, no file change, still no gap
cp $T/site $T/site.after1; : > $T/log; run
[ "$(cat $T/rc)" = 0 ] || { cat $T/out; fail "second run exit"; }
cmp -s $T/site $T/site.after1 || fail "second run changed the nginx site file"
grep -q GAP "$T/log" && fail "gap on second run"

# 3. nginx refuses the new config: file put back, old in-place restart, exit 0
setup; NGINX_BAD=1 run
grep -q 'proxy_pass http://127.0.0.1:3000;' $T/site || fail "site not restored"
[ -f $T/upstream.conf ] && fail "upstream file left behind"
grep -q 'restarting in place' $T/out || fail "no warning on fallback"
# the old in-place restart is exactly the 12/23 gap — the checker sees it
grep -q 'GAP: no upstream, 3000 down' $T/log || fail "gap checker did not see the old in-place gap"

# 4. new image never answers on the standby: nothing changed, exit 1, old site serving
setup; STANDBY_DEAD=1 run
[ "$(cat $T/rc)" = 1 ] || fail "standby failure must stop the deploy"
grep -q 'compose up' $T/log && fail "live container touched after a failed standby"
[ "$(cat $T/state/live)" = up ] || fail "old site not serving"

# 5. recreated website never answers: exit 1, visitors on the standby (no gap)
setup; LIVE_DEAD=1 run
[ "$(cat $T/rc)" = 1 ] || fail "live failure must stop the deploy"
grep -q GAP "$T/log" && { cat $T/log; fail "gap when the new live copy failed"; }
grep -q 'server 127.0.0.1:3001 max_fails' $T/upstream.conf || fail "visitors not left on the standby"

# 6. a proxy_pass without a Host header next to it: never migrated
setup; python3 - "$T/site" <<'PY'
import sys; p=sys.argv[1]; s=open(p).read()
s=s.replace("        proxy_pass http://127.0.0.1:3000;\n        proxy_set_header Host $host;\n    }\n}\n", "        proxy_pass http://127.0.0.1:3000;\n    }\n}\n", 1)
open(p,'w').write(s)
PY
run
grep -q 'gg_website' $T/site && fail "migrated a block without a Host header"
grep -q 'restarting in place' $T/out || fail "no fallback warning"

echo "website_swap tests passed"
