# Website release with no gap (owner: "we can never be down"). Until 12/30 the
# deploy ran `docker compose up -d` on the one website container: it was
# stopped before its replacement was answering, and nginx returned 502 for
# about 12 seconds on every release.
#
# Now two colours, switched like the API (switch_upstream.sh on gg-app-1):
#   blue  = the compose service as it is            (port 3000, project <p>)
#   green = the same service, one port over         (port 3001, project <p>-green)
# The colour NOT serving is started and checked, nginx is reloaded onto it,
# and only when nothing is left talking to the old one is it removed. If the
# new one never answers, the old one keeps serving and the run fails.
# Which colour serves is read from the nginx upstream file, never guessed.
#
# Pages opened before a release still ask for the old build's /_next/static
# files, so every build's files from the last 7 days are kept in
# <compose dir>/web-static-history and copied into the new container before it
# starts (next start only serves files that are there when it boots).
#
# Source after deploy_lib.sh (uses `on`). Needs the image already pulled.

# _web_nginx <upstream> <host>
# One time only: point gg-app-1's website blocks at a named upstream instead of
# host:3000 (same target, graceful reload). Prints ACTIVE_PORT=<port>.
_web_nginx() {
  local name=$1 host=$2
  on app1 "
F=/etc/nginx/sites-enabled/gg
U=/etc/nginx/conf.d/gg-upstream-$name.conf
if sudo grep -qF 'proxy_pass http://$host:3000;' \$F; then
  B=/opt/gg/nginx-gg.bak-web-$name-\$(date +%s)
  sudo cp -p \$F \$B
  printf 'upstream $name {\n    server $host:3000;\n    keepalive 32;\n}\n' | sudo tee \$U >/dev/null
  sudo sed -i 's#proxy_pass http://$host:3000;#proxy_pass http://$name;#g' \$F
  if ! sudo nginx -t >/dev/null 2>&1; then
    sudo cp -p \$B \$F; sudo rm -f \$U
    echo 'nginx config test failed; put the old config back' >&2; exit 1
  fi
  sudo systemctl reload nginx
fi
sudo grep -qF 'proxy_pass http://$name;' \$F || { echo 'nginx does not send the website to upstream $name - stop' >&2; exit 1; }
port=\$(sed -nE 's/^ *server [0-9.]+:(300[01]);.*/\1/p' \$U)
test -n \"\$port\"
echo ACTIVE_PORT=\$port
"
}

# _web_start <target> <dir> <project> <service> <bind> <public host> <old port> <new port>
# Starts the idle colour and proves it answers. Touches nothing that serves.
_web_start() {
  local target=$1 dir=$2 project=$3 svc=$4 bind=$5 public=$6 old=$7 new=$8
  local oldp=$project newp=$project
  [ "$old" = 3001 ] && oldp=$project-green
  [ "$new" = 3001 ] && newp=$project-green
  on "$target" "
cd '$dir'
printf '%s\n' 'services:' '  $svc:' '    ports: !override' '      - \"${bind}3001:3000\"' \
  'networks:' '  default:' '    name: ${project}_default' '    external: true' > web-green.override.yml
C='sudo docker compose -p $newp -f docker-compose.yml'
[ $new = 3001 ] && C=\"\$C -f web-green.override.yml\"
ids() { sudo docker ps \$1 -q --filter label=com.docker.compose.project=\$2 --filter label=com.docker.compose.service=$svc; }

# a leftover from an earlier run (nginx does not point at it)
left=\$(ids -a $newp); [ -z \"\$left\" ] || sudo docker rm -f \$left >/dev/null
[ -z \"\$(ss -Hltn 'sport = :$new')\" ] || { echo 'something else is listening on port $new' >&2; exit 1; }

\$C up --no-start --no-deps --no-build --force-recreate $svc
nc=\$(ids -a $newp); test -n \"\$nc\"

# old builds' static files
H='$dir/web-static-history'
sudo mkdir -p \$H
snap() { # <image id>: keep a copy of that build's own static files
  local k=\${1#sha256:} t
  if ! sudo test -d \$H/\$k; then
    t=\$(sudo docker create \$1)
    sudo rm -rf \$H/.tmp
    sudo docker cp \$t:/app/.next/static \$H/.tmp
    sudo docker rm \$t >/dev/null
    sudo mv \$H/.tmp \$H/\$k
  fi
  sudo touch \$H/\$k   # = last time it was live
}
ni=\$(sudo docker inspect -f '{{.Image}}' \$nc); ni_k=\${ni#sha256:}
oc=\$(ids '' $oldp | head -n 1)
[ -z \"\$oc\" ] || snap \$(sudo docker inspect -f '{{.Image}}' \$oc)
snap \$ni
sudo find \$H -mindepth 1 -maxdepth 1 -type d -mtime +7 -exec rm -rf {} +
S=\$(mktemp -d)
for d in \$(sudo find \$H -mindepth 1 -maxdepth 1 -type d ! -name \$ni_k ! -name .tmp); do sudo cp -a \$d/. \$S/; done
(cd / && sudo find \$H/\$ni_k -type f -printf '%P\n') | while IFS= read -r f; do sudo rm -f \"\$S/\$f\"; done
carried=\$(sudo find \$S -type f | wc -l)
old_file=\$(sudo find \$S -type f -name '*.js' -printf '%P\n' | sed -n 1p)
sudo docker cp \$S/. \$nc:/app/.next/static/
sudo rm -rf \$S

sudo docker start \$nc >/dev/null
# -g: carried file names may hold [ ] (Next route folders); curl must not read them as ranges
get() { curl -gfsS --max-time 20 -H 'Host: $public' \"http://127.0.0.1:$new\$1\"; }
ok=0
for i in \$(seq 1 60); do
  sleep 2
  page=\$(get / 2>/dev/null) || continue
  js=\$(grep -oE '/_next/static/chunks/[A-Za-z0-9_./-]+\.js' <<<\"\$page\" | sed -n 1p) || continue
  get \"\$js\" >/dev/null 2>&1 || continue
  [ -z \"\$old_file\" ] || get \"/_next/static/\$old_file\" >/dev/null 2>&1 || continue
  ok=1; break
done
if [ \$ok != 1 ]; then
  echo 'the new website never answered; the old one keeps serving' >&2
  sudo docker logs --tail 30 \$nc >&2 || true
  sudo docker rm -f \$nc >/dev/null
  exit 1
fi
echo \"new website ready on port $new (\$carried older static files carried)\"
"
}

# _web_switch <upstream> <host> <public host> <old port> <new port>
_web_switch() {
  local name=$1 host=$2 public=$3 old=$4 new=$5
  on app1 "
curl -fsS --max-time 20 -o /dev/null -H 'Host: $public' http://$host:$new/ || { echo 'gg-app-1 cannot reach the new website' >&2; exit 1; }
back() {
  printf 'upstream $name {\n    server $host:$old;\n    keepalive 32;\n}\n' | sudo tee /etc/nginx/conf.d/gg-upstream-$name.conf >/dev/null
  sudo nginx -t >/dev/null 2>&1 && sudo systemctl reload nginx
}
sudo /opt/gg/switch_upstream.sh $name $host:$new || { back; exit 1; }
sleep 3
for i in 1 2 3 4 5; do
  curl -fsS --max-time 20 -o /dev/null --resolve $public:443:127.0.0.1 https://$public/ \
    || { echo 'the site failed after the switch; switching back' >&2; back; exit 1; }
done
"
}

# _web_retire <target> <project> <service> <host> <old port>
# Waits for requests still running on the old colour, then removes it.
_web_retire() {
  local target=$1 project=$2 svc=$3 host=$4 old=$5 oldp=$2
  [ "$old" = 3001 ] && oldp=$project-green
  on app1 "
sleep 5
for i in \$(seq 1 60); do
  n=\$(ss -Htn state established 'dst $host:$old' | wc -l)
  [ \$n = 0 ] && break
  sleep 2
done
echo \"requests still open on the old website: \$n\"
"
  on "$target" "
c=\$(sudo docker ps -aq --filter label=com.docker.compose.project=$oldp --filter label=com.docker.compose.service=$svc)
if [ -n \"\$c\" ]; then sudo docker stop -t 30 \$c >/dev/null; sudo docker rm \$c >/dev/null; fi
"
}

# web_deploy <target alias> <compose dir> <project> <service> <port bind prefix> <upstream> <host as gg-app-1 sees it> <public host>
web_deploy() {
  local target=$1 dir=$2 project=$3 svc=$4 bind=$5 name=$6 host=$7 public=$8
  local out old new
  out=$(_web_nginx "$name" "$host") || return 1
  old=$(sed -n 's/^ACTIVE_PORT=//p' <<<"$out")
  case "$old" in 3000) new=3001 ;; 3001) new=3000 ;; *) echo "::error::cannot tell which website is serving"; return 1 ;; esac
  echo "serving port $old, releasing on port $new"
  _web_start "$target" "$dir" "$project" "$svc" "$bind" "$public" "$old" "$new" || return 1
  _web_switch "$name" "$host" "$public" "$old" "$new" || return 1   # the new one stays up, unused; the next run removes it
  _web_retire "$target" "$project" "$svc" "$host" "$old" || return 1
  echo "ok: $public is on port $new"
}
