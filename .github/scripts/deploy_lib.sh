# Shared helpers for the deploy / build workflows (owner 2026-12-22: a release
# must never fail on a passing network blip, and must never touch a server
# when it is already known to be doomed). Every workflow step that needs them
# runs `. .github/scripts/deploy_lib.sh` first.
#
# Rules kept here:
#   * Only steps that are safe to repeat are retried (logins, pulls, checks,
#     AWS calls). The blue/green start / switch / finish commands run ONCE over
#     an SSH connection that is already open, so a blip cannot make them run
#     twice.
#   * Secrets never go on a command line: the registry token reaches the
#     servers on stdin of the remote shell.
#   * The same file is used by the sandbox rehearsal and the production
#     deploy, so the sandbox run exercises the same code.

set -o pipefail

# AWS CLI: its own retry loop for throttling / 5xx / connection errors.
export AWS_RETRY_MODE=adaptive AWS_MAX_ATTEMPTS=8 AWS_DEFAULT_REGION=${AWS_DEFAULT_REGION:-us-east-1}

ECR_REGISTRY=137982683164.dkr.ecr.us-east-1.amazonaws.com
SSH_GATE_SG=sg-007dd60b54833d70b
APP1_PUBLIC=100.63.171.136

# retry <tries> <first-wait-seconds> <label> <command...>
# Waits double after each failure (capped at 60 s). The label is printed
# instead of the command so nothing secret can reach the log.
retry() {
  # Names are prefixed so a retried function cannot clobber them (bash
  # variables are dynamically scoped).
  local _r_tries=$1 _r_wait=$2 _r_label=$3 _r_n=1 _r_rc
  shift 3
  while true; do
    "$@" && return 0
    _r_rc=$?
    if [ "$_r_n" -ge "$_r_tries" ]; then
      echo "::error::$_r_label failed $_r_tries times (last exit $_r_rc)" >&2
      return "$_r_rc"
    fi
    echo "$_r_label: attempt $_r_n/$_r_tries failed (exit $_r_rc), retrying in ${_r_wait}s" >&2
    sleep "$_r_wait"
    _r_n=$((_r_n + 1)); _r_wait=$((_r_wait * 2)); [ "$_r_wait" -gt 60 ] && _r_wait=60
  done
}

# --- registry logins on the runner --------------------------------------
_ecr_login_once() { aws ecr get-login-password | docker login --username AWS --password-stdin "$ECR_REGISTRY" >/dev/null; }
ecr_login() { retry 5 5 "ECR login" _ecr_login_once; }

_ghcr_login_once() { printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u "$GHCR_USER" --password-stdin >/dev/null; }
ghcr_login() { retry 5 5 "GHCR login" _ghcr_login_once; }

# image_digest <ref> -> prints the registry's index digest for that tag.
_image_digest_once() { docker buildx imagetools inspect "$1" --format '{{printf "%s" .Manifest.Digest}}'; }
image_digest() { retry 5 5 "look up $1" _image_digest_once "$1"; }

# --- SSH door for this runner --------------------------------------------
_runner_ip_once() {
  local ip
  ip=$(curl -fsS --max-time 10 https://checkip.amazonaws.com | tr -d '[:space:]') || return 1
  [[ "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || return 1
  printf '%s' "$ip"
}
_sg_open_once() {
  local out
  out=$(aws ec2 authorize-security-group-ingress --group-id "$SSH_GATE_SG" \
    --ip-permissions "IpProtocol=tcp,FromPort=22,ToPort=22,IpRanges=[{CidrIp=$RUNNER_IP/32,Description=github-actions-run-${GITHUB_RUN_ID}}]" 2>&1) && return 0
  grep -q 'InvalidPermission.Duplicate' <<<"$out" && return 0
  echo "$out" >&2; return 1
}
# open_ssh_door: allow this runner's IP on port 22 of gg-app-1 (the jump host).
open_ssh_door() {
  RUNNER_IP=$(retry 5 3 "find runner IP" _runner_ip_once) || return 1
  echo "RUNNER_IP=$RUNNER_IP" >> "$GITHUB_ENV"
  retry 5 5 "open SSH for runner" _sg_open_once
}
_sg_close_once() {
  local out
  out=$(aws ec2 revoke-security-group-ingress --group-id "$SSH_GATE_SG" --protocol tcp --port 22 --cidr "$RUNNER_IP/32" 2>&1) && return 0
  grep -q 'InvalidPermission.NotFound' <<<"$out" && return 0
  echo "$out" >&2; return 1
}
close_ssh_door() {
  [ -n "${RUNNER_IP:-}" ] || return 0
  retry 4 5 "close SSH for runner" _sg_close_once || true
}

# --- SSH ---------------------------------------------------------------------
# Aliases: app1 (gg-app-1, public, also the jump host), app2 (gg-app-2),
# admin (gg-admin-1), sandbox (gg-sandbox-1). One multiplexed connection per
# host is opened once and reused by every later command and step.
ssh_setup() {
  mkdir -p ~/.ssh && chmod 700 ~/.ssh
  printf '%s\n' "$GG_DEPLOY_KEY" > ~/.ssh/id_ed25519 && chmod 600 ~/.ssh/id_ed25519
  cat > ~/.ssh/config <<EOF
Host app1
  HostName $APP1_PUBLIC
Host app2
  HostName 172.31.19.77
  ProxyJump app1
  StrictHostKeyChecking accept-new
Host admin
  HostName 172.31.43.252
  ProxyJump app1
  StrictHostKeyChecking accept-new
Host sandbox
  HostName 172.31.40.129
  ProxyJump app1
  StrictHostKeyChecking accept-new
Host *
  User ubuntu
  IdentityFile ~/.ssh/id_ed25519
  BatchMode yes
  ConnectTimeout 20
  ServerAliveInterval 15
  ServerAliveCountMax 8
  ControlMaster auto
  ControlPath ~/.ssh/cm-%C
  ControlPersist 60m
EOF
  chmod 600 ~/.ssh/config
  # The SSH door can take a few seconds to apply: scan until the host answers.
  retry 8 5 "read gg-app-1 host key" _keyscan_once
}
_keyscan_once() {
  ssh-keyscan -T 5 -H "$APP1_PUBLIC" > ~/.ssh/known_hosts.new 2>/dev/null && [ -s ~/.ssh/known_hosts.new ] \
    && cat ~/.ssh/known_hosts.new >> ~/.ssh/known_hosts
}
# ssh_connect <alias...>: open the shared connection to each host (retried).
ssh_connect() {
  local h
  for h in "$@"; do retry 6 5 "connect to $h" ssh "$h" true || return 1; done
}

# on <alias> <script>: run a bash script on a server (script text goes on
# stdin, so a token inside it never shows in a process list or the log).
on() {
  local host=$1; shift
  ssh "$host" 'bash -s' <<<"set -euo pipefail
$*"
}

# Registry login on a server (prefix for remote scripts).
remote_ghcr_login() {
  printf "printf '%%s' '%s' | sudo docker login ghcr.io -u '%s' --password-stdin >/dev/null 2>/tmp/ghcr_login.err || { echo registry sign-in failed on \$(hostname): \$(tail -n 1 /tmp/ghcr_login.err) -- disk: \$(df -h / | tail -n 1); exit 1; }\n" "$GHCR_TOKEN" "$GHCR_USER"
}

# --- run several labelled jobs at once ------------------------------------
# parallel <label> <function-or-command> [<label> <command> ...]
# Each job's output is printed as one block when everything has finished;
# fails if any job failed, naming which.
parallel() {
  local _p_dir _p_labels=() _p_pids=() _p_i _p_st _p_rc=0
  _p_dir=$(mktemp -d)
  while [ "$#" -gt 1 ]; do
    _p_labels+=("$1")
    ( set -o pipefail; eval "$2" ) > "$_p_dir/${#_p_labels[@]}.log" 2>&1 &
    _p_pids+=($!)
    shift 2
  done
  for _p_i in "${!_p_pids[@]}"; do
    if wait "${_p_pids[$_p_i]}"; then _p_st=ok; else _p_st=FAILED; _p_rc=1; fi
    echo "::group::${_p_labels[$_p_i]} - $_p_st"
    cat "$_p_dir/$((_p_i + 1)).log"
    echo "::endgroup::"
    [ "$_p_st" = ok ] || echo "::error::${_p_labels[$_p_i]} failed"
  done
  rm -rf "$_p_dir"
  return "$_p_rc"
}

# --- server checks and steps ------------------------------------------------
# preflight <alias> <compose_dir> <deploy_script> <min_free_gb> <active_container_prefix> [<nginx upstream check script>]
# Read-only. Fails with the reason if this server cannot take a deploy now.
preflight() {
  local host=$1 dir=$2 script=$3 min_gb=$4 prefix=$5
  on "$host" "
cd '$dir'
command -v docker >/dev/null || { echo 'docker is not installed'; exit 1; }
sudo docker info >/dev/null 2>&1 || { echo 'docker is not running'; exit 1; }
[ -x '$script' ] || { echo 'deploy script $script is missing'; exit 1; }
free=\$(df -BG --output=avail / | tail -1 | tr -dc 0-9)
[ \"\$free\" -ge $min_gb ] || { echo \"only \${free} GB free on / (need $min_gb GB)\"; exit 1; }
sudo docker compose --profile green config -q || { echo 'compose file does not parse'; exit 1; }
active=\$(cat ACTIVE 2>/dev/null || echo blue)
sudo docker ps --format '{{.Names}}' | grep -qx '${prefix}'\"\$active\"'-1' || { echo \"the serving colour (\$active) is not running\"; exit 1; }
[ ! -f ACTIVE.next ] || echo 'note: ACTIVE.next left by an earlier run (harmless: start rewrites it)'
echo \"ok: \$(hostname) serving=\$active free=\${free}GB\"
"
}

# upstream_matches <upstream_name> <expected host-part> <compose_dir_on_target> <target alias>
# Read-only. nginx on gg-app-1 must send traffic to the colour the target's
# ACTIVE file names; otherwise the next start would recreate the colour that
# is serving users.
upstream_matches() {
  local name=$1 hostpart=$2 dir=$3 target=$4 active port
  active=$(on "$target" "cat '$dir/ACTIVE' 2>/dev/null || echo blue") || return 1
  [ "$active" = blue ] && port=8000 || port=8001
  on app1 "grep -Eq '^ *server ${hostpart}:${port}( |;)' /etc/nginx/conf.d/gg-upstream-${name}.conf" \
    || { echo "nginx upstream $name does not point at $hostpart:$port ($active) - stop, fix by hand first"; return 1; }
  echo "ok: nginx $name -> $hostpart:$port ($active)"
}

# pull_on <alias> <compose_dir> <expected_digest> <image_repo> <services...>
# Pull (retried) and prove the server now holds exactly the image we built.
# <image_repo> is the repository without a tag (e.g. ghcr.io/o/ground-goat-backend);
# every image the named services use from that repository - whatever tag the
# server's compose file gives it - must resolve to <expected_digest>.
# Nothing is restarted.
_pull_once() {
  local host=$1 dir=$2 digest=$3 repo=$4; shift 4
  on "$host" "
$(remote_ghcr_login)
cd '$dir'
sudo docker compose --profile green pull -q $*
imgs=\$(sudo docker compose --profile green config --images $* | grep -F '$repo:' | sort -u)
[ -n \"\$imgs\" ] || { echo 'none of these services use $repo'; exit 1; }
for img in \$imgs; do
  sudo docker image inspect \"\$img\" --format '{{join .RepoDigests \" \"}}' | grep -q '@$digest' \\
    || { echo \"\$img on this server is not the image this run built\"; exit 1; }
done
echo \"pulled \$(hostname): \$(echo \$imgs) = $digest\"
"
}
pull_on() { retry 4 10 "pull on $1" _pull_once "$@"; }
