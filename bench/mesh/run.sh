#!/usr/bin/env bash
# Runs the Prime Health benchmark: the same nine agents on AI App Server and
# on the usual stack (stack/), one after the other on this machine, with the
# same model server, checks and load. Needs Docker and bash (Linux, macOS, or
# Git Bash on Windows).
#
#   bash bench/mesh/run.sh                 # everything; results in bench/mesh/results/TIMESTAMP/
#   bash bench/mesh/run.sh aiapp stack     # just these: aiapp, stack, stack-off
#
#   LEVELS=1,8,32   concurrent clients in the load test (default)
#   DURATION=30     seconds per level
#   AIAPP_IMAGE=... the server image to test (default: built from this repo as aiapp-server:bench)
#   REDIS_FSYNC=always  the stack's Redis syncs every write, as AI App Server does (default: everysec)
#   AIAPP_KV_SYNC=1s    AI App Server syncs its log once a second, as Redis does by default (default: always)
#   MODEL=azure     a real model: AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_API_KEY, AZURE_DEPLOYMENT in the environment
#
# stack-off runs the stack without the controls meshlib adds (permissions,
# limits, untrusted-input marks, kill switch): the stack out of the box.
set -euo pipefail
cd "$(dirname "$0")"
export MSYS_NO_PATHCONV=1
host() { (cd "$1" && (pwd -W 2>/dev/null || pwd)); }
HERE=$(host .); ROOT=$(host ../..)
RUNS=${*:-aiapp stack stack-off}
LEVELS=${LEVELS:-1,8,32}; DURATION=${DURATION:-30}
OUT=results/$(date +%Y%m%d-%H%M%S); mkdir -p "$OUT" .work; OUTH=$(host "$OUT")
NET=aiapp-bench
PY=python:3.12-slim
log() { echo "[$(date +%H:%M:%S)] $*"; }
elapsed() { awk -v a="$1" -v b="$(date +%s.%N)" 'BEGIN { printf "%.1f", b - a }'; }

docker network create $NET >/dev/null 2>&1 || true
cleanup() {
  docker rm -f aiapp-bench-model aiapp-bench-server >/dev/null 2>&1 || true
  MESH_TOKENS=x docker compose -f stack/docker-compose.yml -p aiapp-bench-stack down -v >/dev/null 2>&1 || true
  docker volume rm aiapp-bench-data >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup

# The model both builds use (see model.py).
model_env=()
if [ "${MODEL:-scripted}" = azure ]; then
  model_env=(-e AZURE_OPENAI_ENDPOINT -e AZURE_OPENAI_API_KEY -e AZURE_DEPLOYMENT)
fi
docker run -d --name aiapp-bench-model --network $NET "${model_env[@]}" \
  -v "$ROOT/apps/prime-health:/prime:ro" -v "$HERE:/bench:ro" $PY python /bench/model.py >/dev/null
model_get() { docker run --rm --network $NET $PY python -c "import urllib.request as u; print(u.urlopen('http://aiapp-bench-model:9100/stats').read().decode())"; }
model_reset() { docker run --rm --network $NET $PY python -c "import urllib.request as u; u.urlopen(u.Request('http://aiapp-bench-model:9100/stats/reset', data=b'{}', method='POST'))"; }

driver() { # name, extra docker args..., -- driver args
  docker run --rm --network $NET -v "$HERE:/bench:ro" -v "$OUTH:/out" "$@"
}

# Samples memory and CPU of the containers whose names start with $1, every 2 seconds, until stopped.
sample() {
  while :; do
    docker stats --no-stream --format '{{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}' | grep "^$1" | sed "s/^/$(date +%s)\t/" >> "$2" || true
    sleep 2
  done
}

wait_ready() { # url list, from inside the network
  docker run --rm --network $NET $PY python -c "
import sys, time, urllib.request as u
urls = sys.argv[1:]
for _ in range(600):
    try:
        if all(u.urlopen(x, timeout=2).status < 500 for x in urls): sys.exit(0)
    except Exception: pass
    time.sleep(0.5)
sys.exit(1)" "$@"
}

run_aiapp() {
  local image=${AIAPP_IMAGE:-aiapp-server:bench}
  if [ -z "${AIAPP_IMAGE:-}" ]; then log "building $image from this repo"; docker build -q -t "$image" "$ROOT" >/dev/null; fi
  rm -rf .work/apps && mkdir -p .work/apps
  for a in prime-core prior-auth fulfillment claims quality privacy supply-chain coordinator customer-care; do
    cp -r "../../apps/prime-health/$a" .work/apps/
    printf '\nrate_limit: 1000000   # the benchmark: no per-key limit\n' >> ".work/apps/$a/ai-app.yaml"
  done
  printf 'deployments:\n  bench: { provider: openai-compatible, model: prime-chat, endpoint: "http://aiapp-bench-model:9100/v1" }\nmodels:\n  prime-chat: { targets: [bench] }\n' > .work/gateway.yaml
  docker volume create aiapp-bench-data >/dev/null
  docker run --rm -v aiapp-bench-data:/data -v "$HERE/.work:/w:ro" --user 0 --entrypoint sh "$image" -c 'cp /w/gateway.yaml /data/gateway.yaml && chown -R 10001 /data'
  log "starting AI App Server"
  local t0; t0=$(date +%s.%N)
  docker run -d --name aiapp-bench-server --network $NET -e AIAPP_KV_SYNC="${AIAPP_KV_SYNC:-always}" -v aiapp-bench-data:/data -v "$HERE/.work/apps:/apps:ro" "$image" >/dev/null
  for i in $(seq 1 600); do
    n=$(docker exec aiapp-bench-server aiapp agents 2>/dev/null | grep -c " active" || true)
    [ "$n" -ge 9 ] && break; sleep 0.5
  done
  echo "{\"startup_seconds\": $(elapsed "$t0")}" > "$OUT/aiapp-startup.json"
  log "nine agents up; creating keys"
  key() { docker exec aiapp-bench-server aiapp key create "$1" --name "$2" "${@:3}" | grep -o 'aiapp_[A-Za-z0-9_-]*' | head -1; }
  cat > "$OUT/keys-aiapp.json" <<JSON
{"member": "$(key customer-care member:M-10234 --role member)", "member_M-10577": "$(key customer-care member:M-10577 --role member)", "staff": "$(key customer-care staff --role staff)",
 "quality_staff": "$(key quality staff --role staff)", "claims_staff": "$(key claims staff --role staff)",
 "core_staff": "$(key prime-core staff --role staff)", "supply_staff": "$(key supply-chain staff --role staff)",
 "ops_staff": "$(key coordinator staff --role staff)",
 "nurse_reviewer": "$(key prime-core nurse --role approver --role nurse-reviewer)",
 "fulfillment_lead": "$(key prime-core fulfillment-lead --role approver --role fulfillment-lead)",
 "claims_supervisor": "$(key prime-core claims-supervisor --role approver --role claims-supervisor)",
 "quality_lead": "$(key prime-core quality-lead --role approver --role quality-lead)",
 "privacy_officer": "$(key prime-core privacy-officer --role approver --role privacy-officer)",
 "supply_director": "$(key prime-core supply-director --role approver --role supply-chain-director)",
 "operations_director": "$(key prime-core operations-director --role approver --role operations-director)"}
JSON
  docker stats --no-stream --format '{{.Name}}\t{{.MemUsage}}' | grep '^aiapp-bench-server' > "$OUT/aiapp-idle.txt" || true
  model_reset
  log "checks"
  driver -v aiapp-bench-data:/aiapp-data $PY python /bench/driver.py --target aiapp --keys /out/keys-aiapp.json --out /out/aiapp.json --checks | tee "$OUT/aiapp-checks.log" | grep -E "^FAIL|^passed" || true
  model_get > "$OUT/aiapp-model-checks.json"
  model_reset
  log "load: $LEVELS clients, ${DURATION}s each"
  sample aiapp-bench-server "$OUT/aiapp-stats.tsv" & local sp=$!
  driver -v aiapp-bench-data:/aiapp-data $PY python /bench/driver.py --target aiapp --keys /out/keys-aiapp.json --out /out/aiapp.json --load --levels "$LEVELS" --seconds "$DURATION"
  kill $sp 2>/dev/null || true
  model_get > "$OUT/aiapp-model-load.json"
  docker image inspect "$image" --format '{{.Size}}' > "$OUT/aiapp-image-bytes.txt"
  docker logs aiapp-bench-server 2>&1 | grep -E '"level":"ERROR"|panic' | head -20 > "$OUT/aiapp-errors.log" || true
  docker rm -f aiapp-bench-server >/dev/null
  docker volume rm aiapp-bench-data >/dev/null
}

run_stack() { # on|off
  local controls=$1 name=stack; [ "$controls" = off ] && name=stack-off
  local tokens; tokens=$(docker run --rm $PY python -c 'import json,secrets; print(json.dumps({a: secrets.token_hex(16) for a in ["prime-core","customer-care","fulfillment","prior-auth","claims","quality","supply-chain","privacy","coordinator"]}))')
  export MESH_TOKENS=$tokens CONTROLS=$controls
  local dc="docker compose -f stack/docker-compose.yml -p aiapp-bench-stack"
  log "building the stack's agent image"; docker build -q -t aiapp-bench-agent stack >/dev/null
  log "starting the stack (controls $controls)"
  local t0; t0=$(date +%s.%N)
  $dc up -d >/dev/null 2>&1
  local urls=(); for a in prime-core customer-care fulfillment prior-auth claims quality supply-chain privacy coordinator; do urls+=("http://gateway:8080/apps/$a/_health"); done
  wait_ready "${urls[@]}" http://litellm:4000/health/liveliness http://opa:8181/health
  # Kafka is ready when a producer connects; the agents retry until then.
  for i in $(seq 1 120); do docker exec aiapp-bench-stack-kafka-1 /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --list >/dev/null 2>&1 && break; sleep 1; done
  echo "{\"startup_seconds\": $(elapsed "$t0")}" > "$OUT/$name-startup.json"
  sleep 5  # consumers join their groups
  $dc run --rm --no-deps prime-core python setup_keys.py 2>/dev/null | tail -1 > "$OUT/keys-$name.json"
  docker stats --no-stream --format '{{.Name}}\t{{.MemUsage}}' | grep '^aiapp-bench-stack' > "$OUT/$name-idle.txt" || true
  model_reset
  log "checks"
  driver $PY python /bench/driver.py --target stack --keys "/out/keys-$name.json" --out "/out/$name.json" --checks | tee "$OUT/$name-checks.log" | grep -E "^FAIL|^passed" || true
  model_get > "$OUT/$name-model-checks.json"
  if [ "$controls" = on ]; then
    model_reset
    log "load: $LEVELS clients, ${DURATION}s each"
    sample aiapp-bench-stack "$OUT/$name-stats.tsv" & local sp=$!
    driver $PY python /bench/driver.py --target stack --keys "/out/keys-$name.json" --out "/out/$name.json" --load --levels "$LEVELS" --seconds "$DURATION"
    kill $sp 2>/dev/null || true
    model_get > "$OUT/$name-model-load.json"
    docker image inspect aiapp-bench-agent apache/kafka:3.9.1 redis:7.4-alpine openpolicyagent/opa:1.10.1 litellm/litellm:main-stable nginx:1.29-alpine \
      --format '{{index .RepoTags 0}} {{.Size}}' > "$OUT/stack-images.txt"
    docker run --rm aiapp-bench-agent pip freeze > "$OUT/stack-pip-freeze.txt"
  fi
  $dc logs --no-color 2>&1 | grep -E "Traceback|ERROR" | head -40 > "$OUT/$name-errors.log" || true
  $dc down -v >/dev/null 2>&1
}

for r in $RUNS; do
  case $r in
    aiapp) run_aiapp ;;
    stack) run_stack on ;;
    stack-off) run_stack off ;;
    *) echo "unknown run: $r"; exit 2 ;;
  esac
done
docker run --rm -v "$HERE:/bench:ro" -v "$ROOT/apps:/apps:ro" -v "$OUTH:/out" $PY python /bench/loc.py /apps/prime-health /bench/stack > "$OUT/loc.json"
docker run --rm -v "$HERE:/bench:ro" -v "$OUTH:/out" $PY python /bench/report.py /out "$(basename "$OUT")" > "$OUT/report.md" || true
log "results in $OUT"
cat "$OUT/report.md" 2>/dev/null | head -80 || true
