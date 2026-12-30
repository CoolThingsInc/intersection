# omp. Its settings: https://github.com/can1357/oh-my-pi/blob/main/docs/models.md
# shellcheck shell=sh disable=SC2034,SC2154

title='omp'
command='omp'
ways='own 16.0 Shows models from {name} as {as}/…
instead 0 Shows models from {name} as {providers}'
formerly='anthropic:
openai:'

settings_file='models.yml'
under='providers'
# One entry. Under our own name it has every model of the key: omp asks our list which format each of them speaks, and a
# model that speaks neither Messages nor Chat is asked in the format named here. Without `compat` omp finds out by a few paid
# questions how each model wants to be told to think.
# The header is the project of the repository omp runs in, taken from the file that Claude Code reads. Without the file the
# command prints nothing, and omp sends no header.
values='{id}:
  baseUrl: {address}
  api: {format}
  apiKey: "!cat ~/.config/intersection/key"
  headers:
    x-ix-project: "!sed -n \"s/.*x-ix-project: *\\([a-z0-9-]*\\).*/\\1/p\" \"$(git rev-parse --show-toplevel)/.claude/settings.json\""
listed?  compat:
listed?    thinkingFormat: openai
listed?  discovery:
listed?    type: proxy'
asks='own -p --no-session --model {as}/{try} {question}
instead -p --no-session --model {try} {question}'

in_repository='takes the project from the file of Claude Code'

# omp has profiles, so it is asked where its settings are.
inspect() { omp config path </dev/null | tail -n 1 >"$work/folder"; }
folder() { grep '^/' "$work/folder" 2>/dev/null || say "$HOME/.omp/agent"; }

settings() {
  if [ -f "$(folder)/models.yaml" ] && [ ! -f "$(folder)/models.yml" ]; then say "$(folder)/models.yaml"; else say "$(folder)/models.yml"; fi
}

notes() {
  [ "$how" != own ] || ! older "$(cat "$work/version")" 19.1 ||
    say "omp $(cat "$work/version") does not ask $here what a model can do, so new ones get no pictures, no effort and short answers. omp 19.1 does."
}

compose() {
  given url messages_url providers
  file=$(settings)
  if [ ! -f "$file" ] && [ -f "$(folder)/models.json" ]; then
    cannot "$(short "$(folder)/models.json") is in the old format. Start omp once and run the line again."
    return 1
  fi
  if [ "$how" = own ]; then
    # YAML takes a name like `on` for something else, so it is in quotes.
    written "$values" "id=\"$as\"" "address=$url" format=openai-responses listed=true
  else
    for id in $providers; do
      if [ "$id" = openai ]; then written "$values" "id=$id" "address=$url" format=openai-responses; else written "$values" "id=$id" "address=$messages_url"; fi
    done
  fi | yaml_file "$file" "$under" || return 1
  roles
}

# ---- The main model and the one for small tasks. They are in omp's other file, among everything else a person has set
# there, so omp itself changes them, in a copy of the file. Version 18 throws the person's comments away as it does so:
# the record keeps the old text, and `undo` brings it back as long as nobody has changed the file since.

roles() {
  given model fast offer
  file=$(folder)/config.yml set_by_us=''
  plan_from "$file"
  if grep -qF "|$file" "$work/files"; then read_roles "$file" && set_by_us=$(main_role); fi
  (take_out "$file") >"$work/base.yml"
  read_roles "$work/base.yml"
  if [ "$how" = own ]; then
    model=${model:+$as/$model} fast=${fast:+$as/$fast} offer=${offer:+$as/$offer}
  fi
  # Nobody has chosen a main model. It stays what it is, and only who has nothing else in omp gets ours.
  if [ -z "$model$(main_role)" ]; then
    if still_there "$set_by_us"; then model=$set_by_us; elif ! has_own; then model=$offer; fi
  fi
  set --
  [ -z "$model" ] || set -- "$@" "value.default=$model"
  [ -z "$fast" ] || set -- "$@" "value.smol=$fast"
  [ $# != 0 ] || return 0
  json edit "$work/record" omp "$file" "$work/roles" "$tmp/absent" "$tmp/absent" "$@" >"$work/roles.new" 2>/dev/null || return 0
  write_roles
  cp "$work/copy/config.yml" "$work/new"
  becomes "$file"
  mv "$work/base.yml" "$slot.before"
}

# Whether omp has models without us. The one inside macOS is always there and does not count.
has_own() {
  { say apple && say "$as" && sed 's/[":]//g' "$work/ours"; } >"$work/not_own"
  [ -n "$(omp models --json </dev/null 2>/dev/null | tr '{,' '\n\n' | sed -n 's/^ *"provider" *: *"\([^"]*\)".*/\1/p' | grep -vxFf "$work/not_own")" ]
}

# read_roles FILE: the roles in it into $work/roles. omp takes the copy for its own settings.
read_roles() {
  mkdir -p "$work/copy"
  if [ -f "$1" ]; then cat "$1"; fi >"$work/copy/config.yml"
  in_copy config get modelRoles --json >"$work/roles"
}
main_role() { json get "$work/roles" value.default 2>/dev/null; }
# write_roles: those in $work/roles.new into the copy.
write_roles() {
  roles=$(json get "$work/roles.new" value)
  if [ "$roles" = '{}' ]; then in_copy config reset modelRoles; else in_copy config set modelRoles "$roles"; fi >/dev/null
}
in_copy() { (cd "$work/copy" && PI_CODING_AGENT_DIR=$work/copy omp "$@" </dev/null 2>/dev/null); }

take_out() {
  case $1 in
    */config.yml) ;;
    *)
      without_ours "$1"
      return
      ;;
  esac
  if [ ! -f "$1" ] || json before "$work/was" "$1" 2>/dev/null; then return 0; fi
  # Without omp nobody reads the file, and nobody could change it the way omp wants it.
  if ! command -v omp >/dev/null 2>&1; then cat "$1" && return; fi
  read_roles "$1"
  json undo "$work/was" "$1" "$work/roles" "$tmp/absent" >"$work/roles.new" || return 1
  cmp -s "$work/roles" "$work/roles.new" || write_roles
  # That is what omp leaves of a file that had nothing else in it.
  [ "$(cat "$work/copy/config.yml")" = '{}' ] || cat "$work/copy/config.yml"
}
