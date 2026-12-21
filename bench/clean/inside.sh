#!/usr/bin/env bash
# Runs in the dev container (run.sh starts it): one server, an app whose
# people table cleans Febrl's fields, and the driver per dataset.
set -u
PY=/opt/venv/bin/python
$PY -m pip -q install recordlinkage==0.16 >/dev/null 2>&1 || { echo "pip install recordlinkage failed"; exit 1; }
cd /src && go build -buildvcs=false -o /usr/local/bin/aiapp ./core/cmd/aiapp || exit 1
export AIAPP_PYTHON=$PY HOME=/tmp/home; mkdir -p $HOME/.aiapp
for ds in ${DATASETS:-febrl3 febrl4}; do
  rm -rf $HOME/.aiapp/data /tmp/people; mkdir -p /tmp/people
  aiapp serve --python-sdk /src/sdk/python 2>>/tmp/serve.log & S=$!
  for i in $(seq 1 100); do curl -s 127.0.0.1:8080/healthz >/dev/null && [ -S "$HOME/.aiapp/admin.sock" ] && break; sleep 0.1; done
  cp /bench/ai-app.yaml /bench/handlers.py /tmp/people/
  [ -n "${SAME:-}" ] && printf '        same: %s\n        review: %s\n' "$SAME" "$REVIEW" >> /tmp/people/ai-app.yaml
  (cd /tmp/people && aiapp deploy >/dev/null) || { echo deploy failed; exit 1; }
  $PY /bench/driver.py $ds /out/${SAME:+tuned-} || exit 1
  kill $S; wait $S 2>/dev/null
done
