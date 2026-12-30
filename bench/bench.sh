#!/bin/sh
# Measures the gateways named as arguments (files in targets/) and writes one JSON and one table:
#   bench/bench.sh intersection bifrost-2.10.0 blood-example
# "intersection" is built from this checkout. BENCH_RELEASE is the out/release folder of `mise run release try`:
# the console and the documentation live in the program's memory, so the published ones have to be there.
# More options for the harness go into GWBENCH_FLAGS; see gwbench -h in BENCH_WORK.
set -eu
cd "$(dirname "$0")"
[ $# -gt 0 ] || set -- intersection bifrost-2.10.0
ulimit -n 65536
# On a local disk, also when the checkout is on a network one: SQLite would be measured over the network.
BENCH_WORK=${BENCH_WORK:-$HOME/.cache/intersection-bench}
mkdir -p "$BENCH_WORK/bin" "$BENCH_WORK/datasheet" results
BENCH_APP='' BENCH_IMAGE=''
export BENCH_WORK BENCH_APP BENCH_IMAGE

case "$(uname -s)/$(uname -m)" in
  Darwin/arm64) platform=darwin/arm64 ;;
  Linux/x86_64) platform=linux/amd64 ;;
  Linux/aarch64) platform=linux/arm64 ;;
  *) echo "bench: no Bifrost build is known for $(uname -s)/$(uname -m)" >&2; exit 1 ;;
esac
fetch() {
  [ -s "$1" ] || { curl -fsSL -o "$1.part" "$2" && mv "$1.part" "$1"; }
}

list=""
for name in "$@"; do
  case "$name" in
    bifrost-*)
      bin="$BENCH_WORK/bin/bifrost-v${name#bifrost-}"
      # The file the vendor's npx launcher downloads.
      fetch "$bin" "https://downloads.getmaxim.ai/bifrost/v${name#bifrost-}/$platform/bifrost-http"
      chmod +x "$bin"
      # Bifrost loads these on start. The fake provider serves copies, so its start does not measure our network.
      fetch "$BENCH_WORK"/datasheet/pricing.json https://getbifrost.ai/datasheet
      fetch "$BENCH_WORK"/datasheet/model-parameters.json https://getbifrost.ai/datasheet/model-parameters
      fetch "$BENCH_WORK"/datasheet/mcp-library.json https://getbifrost.ai/mcp-library
      ;;
    blood-example)
      [ -x "$BENCH_WORK/bin/gw-bin" ] || { echo "bench: build examples/llm-gateway of Blood into $BENCH_WORK/bin/gw-bin" >&2; exit 1; }
      ;;
    intersection)
      release=$(cd "${BENCH_RELEASE:-../out/release}" 2>/dev/null && pwd) || { echo "bench: no release found. Run mise run release try, or set BENCH_RELEASE to its out/release" >&2; exit 1; }
      BENCH_APP=$release/app
      BENCH_IMAGE=$(ls -t "$release"/*/intersection-*-image.tar | head -1)
      (cd .. && mise run build)
      cp ../out/ix "$BENCH_WORK/bin/ix"
      ;;
  esac
  list="$list,targets/$name.json"
done
go build -o "$BENCH_WORK/gwbench" .
[ "$(uname -s)" = Linux ] || awake="caffeinate -i"
exec ${awake:-} "$BENCH_WORK/gwbench" -targets "${list#,}" -out "results/$(date +%Y%m%d-%H%M%S)" ${GWBENCH_FLAGS:-}
