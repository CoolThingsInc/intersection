# OpenCode. Its settings: https://opencode.ai/docs/config and https://opencode.ai/docs/providers
# shellcheck shell=sh disable=SC2034,SC2154

title='OpenCode'
command='opencode'
ways='own 2.0 Shows models from {name} as {as}/…
instead 2.0 Shows models from {name} as {providers}'

settings_folder='OPENCODE_CONFIG_DIR XDG_CONFIG_HOME/opencode ~/.config/opencode'
settings_file='opencode.json'
# In the place of a maker.
values='{place}.baseURL={address}
{place}.apiKey={file:~/.config/intersection/key}'
# Under our own name, with every model of the key, each asked in the format that it speaks best. OpenCode takes the rest
# from our list, but only a moment after it has started. A main model without an entry here would not be there yet, and
# OpenCode would quietly take a free one of its own: the code of the person would go to opencode.ai.
entry='{"name":{"here"},"package":"@opencode/ai/providers/openai/responses","settings":{"baseURL":"{url}","apiKey":"{file:~/.config/intersection/key}"},"discovery":{"format":"openrouter"},"models":{{models}}}'
kinds='messages "package":"@opencode/ai/providers/anthropic"
responses
chat "package":"@opencode/ai/providers/openai-compatible"
gemini "package":"@opencode/ai/providers/google","settings":{"baseURL":"{gemini_url}"}'
# With a server of its own: one that runs already has read the settings before we changed them.
asks='own run --standalone --model {as}/{try} {question}
instead run --standalone --model {try} {question}'

# OpenCode reads the second after the first, so whatever is set there wins.
settings() { say "$(folder)/opencode.json" && say "$(folder)/opencode.jsonc"; }

notes() {
  [ "$how" != own ] || ! older "$(cat "$work/version")" 2.6 ||
    say "OpenCode $(cat "$work/version") does not ask $here for its models, so new ones come when you run this line again. OpenCode 2.6 does."
}

compose() {
  given url messages_url providers model offer
  file=$(settings | sed -n 1p) clash=''
  without_ours "$file" >"$work/base.json" 2>/dev/null
  if [ "$how" = own ]; then
    ! taken "$as" || clash=$as
    own_entry >"$work/entry"
    say "providers.$as:=$work/entry"
    model=${model:+$as/$model} offer=${offer:+$as/$offer}
  else
    for id in $providers; do
      ! in_second "$id" || clash=$id
      if old_format "$work/base.json" "$id"; then place=provider.$id.options; else place=providers.$id.settings; fi
      if [ "$id" = openai ]; then address=$url; else address=$messages_url; fi
      written "$values" "place=$place" "address=$address"
    done
  fi >"$work/pairs"
  # Nobody has chosen a main model. It stays what it is, and only who has nothing else in OpenCode gets ours.
  if [ -z "$model" ] && ! has_own; then
    set_by_us=$(json get "$file" model 2>/dev/null)
    if still_there "$set_by_us"; then model=$set_by_us; else model=$offer; fi
  fi
  [ -z "$model" ] || say "model=$model" >>"$work/pairs"
  if [ -n "$clash" ]; then
    cannot "your settings in $(short "$(folder)") describe a provider \"$clash\" already. Add by hand:"
    with_lines example <"$work/pairs"
    return 1
  fi
  with_lines json_file "$file" <"$work/pairs"
}

own_entry() {
  written "$kinds" >"$work/kinds"
  written "$entry" "models=$(LC_ALL=C awk -v kinds="$work/kinds" '
    BEGIN { while ((getline line < kinds) > 0) { word = line; sub(/ .*/, "", word); kind[word] = substr(line, length(word) + 2) } }
    index($0, "models.") == 1 {
      for (at = length($0); substr($0, at, 1) != "="; at--);
      id = substr($0, 8, at - 8)
      gsub(/[\\"]/, "\\\\&", id)
      printf "%s\"%s\":{%s}", count++ ? "," : "", id, kind[substr($0, at + 1)]
    }' "$tmp/access")"
}

# old_format FILE PROVIDER: whether it is described there in the format of OpenCode 1. Such an entry is hidden as a whole
# by one in the new format, so ours goes into it.
old_format() { [ -n "$(json get "$1" "provider.$2" 2>/dev/null)" ]; }

taken() {
  without_ours "$(folder)/opencode.json" >"$work/base.json" 2>/dev/null
  [ -n "$(json get "$work/base.json" "providers.$1" "provider.$1" 2>/dev/null | tr -d '\n')" ] || in_second "$1"
}
# in_second PROVIDER: whether opencode.jsonc describes it.
in_second() { grep -q "\"$1\"[[:space:]]*:" "$(folder)/opencode.jsonc" 2>/dev/null; }

# Whether the person has models in OpenCode without us: a main one in the settings, or any besides the free ones that
# OpenCode itself gives to everybody. It is asked with the settings as they are without ours.
has_own() {
  [ -z "$(json get "$work/base.json" model 2>/dev/null)" ] || return 0
  ! grep -q '"model"[[:space:]]*:' "$(folder)/opencode.jsonc" 2>/dev/null || return 0
  mkdir -p "$work/config/opencode"
  cp "$work/base.json" "$work/config/opencode/opencode.json"
  cp "$(folder)/opencode.jsonc" "$work/config/opencode/" 2>/dev/null
  [ -n "$(cd "$work" && XDG_CONFIG_HOME=$work/config OPENCODE_CONFIG_DIR='' opencode models --standalone </dev/null 2>/dev/null |
    grep '/' | grep -v '^opencode/')" ]
}

repository() {
  file=$root/opencode.json
  [ -f "$file" ] || set_up_before opencode || return 0
  set --
  # The file is for everybody who has the repository, and the same models have these names for one or the other.
  for id in "$as" anthropic openai; do
    if old_format "$file" "$id"; then place=provider.$id.options; else place=providers.$id; fi
    set -- "$@" "$place.headers.x-ix-project=$project"
  done
  json_file "$file" "$@"
  in_repository='opencode.json'
}
