#!/bin/sh
# LiteLLM together with the PostgreSQL that its keys and limits need, so that both are measured as what one has to run.
#   litellm.sh prepare   an empty database in BENCH_DIR
#   litellm.sh           both in the foreground, the database as a child
#   litellm.sh journal   what it has written down, after it was stopped
# LiteLLM lives in BENCH_WORK/litellm, see server.sh. All settings are those of https://docs.litellm.ai/docs/proxy/prod.
set -eu
home=$BENCH_WORK/litellm port=${PORT:-18162}
pg=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
data=${BENCH_DIR:-$PWD}/pg db=$((port + 3))
database() { "$pg/postgres" -D "$data" -p $db -c listen_addresses=127.0.0.1 -c unix_socket_directories= >> "$data.log" 2>&1 & }
ready() { until "$pg/pg_isready" -q -h 127.0.0.1 -p $db -U litellm; do sleep 0.05; done; }
case ${1:-run} in
  prepare) "$pg/initdb" -D "$data" -U litellm -A trust > /dev/null ;;
  run)
    database; ready
    export PATH="$home/venv/bin:$PATH" HOME="$home/home" DATABASE_URL="postgresql://litellm@127.0.0.1:$db/postgres"
    export LITELLM_MASTER_KEY=sk-bench LITELLM_SALT_KEY=sk-bench-salt LITELLM_LOG=ERROR LITELLM_MODE=PRODUCTION
    # Prices are in the settings file. There is no way out to fetch others, and nothing here should wait for one.
    export LITELLM_LOCAL_MODEL_COST_MAP=True CHECKPOINT_DISABLE=1 PRISMA_HIDE_UPDATE_MESSAGE=1
    # One worker for each processor, as they advise for a machine of its own.
    exec "$home/venv/bin/litellm" --config "$BENCH_WORK/targets/litellm.config.yaml" --host 127.0.0.1 --port "$port" --num_workers "$(nproc)" ;;
  journal)
    database; ready
    "$pg/psql" -h 127.0.0.1 -p $db -U litellm -At -F '|' postgres -c "
      with row as (select spend, prompt_tokens, completion_tokens, coalesce((metadata #>> '{usage_object,prompt_tokens_details,cached_tokens}')::bigint, 0) as cached
        from \"LiteLLM_SpendLogs\" where status = 'success')
      select count(*), coalesce(sum(prompt_tokens - cached), 0), coalesce(sum(cached), 0), coalesce(sum(completion_tokens), 0), coalesce(round(sum(spend)::numeric * 1e12), 0) from row"
    kill -INT $!; wait $! || true ;;
esac
