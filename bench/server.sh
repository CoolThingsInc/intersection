#!/bin/sh
# Measures on a quiet Linux server instead of this computer, with the published build for Linux:
#   bench/server.sh HOST [flags of gwbench]
# HOST is a name for ssh with sqlite3, and PostgreSQL for LiteLLM, where sudo asks no password. Everything there lives in
# one folder and runs as a user without rights who reaches no other computer. The folder is removed at the end, unless
# BENCH_KEEP=1.
# BENCH_TARGETS names the gateways. BENCH_RELEASE is the out/release folder of `mise run release`.
set -eu
[ $# -gt 0 ] || { sed -n '2,8s/^# \{0,1\}//p' "$0" >&2; exit 2; }
host=$1; shift
cd "$(dirname "$0")"
release=$(cd "${BENCH_RELEASE:-../out/release}" && pwd)
targets=${BENCH_TARGETS:-intersection bifrost-2.10.0 litellm-1.116.0}
# Not named after the host: the results are published, and with them the command that made them.
out=$(date +%Y-%m-%d)-server
case $(ssh "$host" uname -m) in
  x86_64) arch=amd64 bun=x64 ;;
  aarch64) arch=arm64 bun=aarch64 ;;
  *) echo "server.sh: $host has another processor" >&2; exit 1 ;;
esac
# Without it the measurement would end halfway, where it looks into the logs of the gateways.
ssh "$host" 'command -v sqlite3 > /dev/null' || { echo "server.sh: $host has no sqlite3" >&2; exit 1; }

work=$(mktemp -d)
trap 'rm -rf "$work" "$work.tar.gz"' EXIT
mkdir -p "$work/bin" "$work/results" "$work/datasheet"
GOOS=linux GOARCH=$arch CGO_ENABLED=0 go build -o "$work/gwbench" .
build=$(ls -t "$release"/*/intersection-*-linux-$arch.tar.gz | head -1)
tar xzf "$build" -C "$work"
mv "$work"/intersection-*/bin/* "$work/bin/"
mv "$work"/intersection-*/app "$work/app"
rm -rf "$work"/intersection-*
cp "$(dirname "$build")"/intersection-*-image.tar "$work/image.tar"
cp -R targets setup.ts "$work/"

unit=gwbench
home=/var/lib/$unit
ssh "$host" "if systemctl is-active -q $unit; then echo 'server.sh: a measurement is already running there' >&2; exit 1; fi
  sudo -n rm -rf $home && sudo -n mkdir $home"
COPYFILE_DISABLE=1 tar czf "$work.tar.gz" --no-xattrs -C "$work" .
ssh "$host" "sudo -n tar xzf - -C $home --no-same-owner" < "$work.tar.gz"
list=''
for name in $targets; do
  list="$list,targets/$name.json"
  case $name in bifrost-*) ssh "$host" "sudo -n sh -c 'set -e; cd $home
    curl -fsSL -o bin/bifrost-v${name#bifrost-} https://downloads.getmaxim.ai/bifrost/v${name#bifrost-}/linux/$arch/bifrost-http
    chmod 755 bin/bifrost-v${name#bifrost-}
    [ -s datasheet/pricing.json ] || {
      curl -fsSL -o datasheet/pricing.json https://getbifrost.ai/datasheet
      curl -fsSL -o datasheet/model-parameters.json https://getbifrost.ai/datasheet/model-parameters
      curl -fsSL -o datasheet/mcp-library.json https://getbifrost.ai/mcp-library
    }'" ;;
    litellm-*) ssh "$host" "ls /usr/lib/postgresql/*/bin/postgres > /dev/null && sudo -n sh -c 'set -e; cd $home; [ -d litellm ] || {
      mkdir -p litellm/home; cd litellm; export HOME=$home/litellm/home UV_PYTHON_INSTALL_DIR=$home/litellm/python UV_CACHE_DIR=$home/litellm/cache UV_LINK_MODE=copy
      curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=$home/litellm/uv UV_NO_MODIFY_PATH=1 sh > /dev/null 2>&1
      uv/uv venv -q --managed-python -p 3.13 venv
      uv/uv pip install -q -p venv/bin/python \"litellm[proxy,extra_proxy]==${name#litellm-}\"
      PATH=$home/litellm/venv/bin:/usr/bin:/bin prisma generate --schema \$(find venv -name schema.prisma -path \"*proxy_extras*\") > /dev/null
      venv/bin/python -m compileall -q venv > /dev/null || true; rm -rf cache
    }'" ;;
  esac
done
ssh "$host" "sudo -n sh -c 'set -e; cd $home
  curl -fsSL https://registry.npmjs.org/@oven/bun-linux-$bun/-/bun-linux-$bun-$(bun --version).tgz | tar xzf - --no-same-owner --strip-components=2 -C bin package/bin/bun
  chmod 755 bin/bun
  chown -R nobody: $home'"

# A lost connection does not end the measurement: the unit goes on, and its results stay in the folder.
ssh "$host" "sudo -n systemd-run --quiet --unit=$unit \
  -p User=nobody -p Group=nogroup -p WorkingDirectory=$home -p LimitNOFILE=65536 \
  -p MemoryMax=85% -p OOMScoreAdjust=900 -p CPUWeight=30 -p NoNewPrivileges=yes -p PrivateTmp=yes \
  -p ProtectSystem=strict -p ReadWritePaths=$home -p ProtectHome=yes -p ProtectKernelTunables=yes -p ProtectControlGroups=yes \
  -p IPAddressDeny=any -p IPAddressAllow=localhost \
  -E BENCH_WORK=$home -E BENCH_APP=$home/app -E BENCH_IMAGE=$home/image.tar -E HOME=$home -E PATH=$home/bin:/usr/bin:/bin \
  /bin/sh -c 'exec ./gwbench -targets ${list#,} -out results/$out $*'"
ssh -o ServerAliveInterval=30 "$host" "while systemctl is-active -q $unit; do sleep 5; done
  sudo -n journalctl -u $unit --no-pager -o cat | tail -n 3 >&2
  sudo -n tar cf - -C $home/results $out.json $out.md" > "$work/results.tar"
tar xf "$work/results.tar" -C results
[ "${BENCH_KEEP:-}" = 1 ] || ssh "$host" "sudo -n rm -rf $home; sudo -n systemctl reset-failed $unit 2>/dev/null || true"
echo "bench/results/$out.md"
