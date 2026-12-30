#!/bin/sh
# Connects the programs on this computer to an Intersection gateway. With `undo` it takes the connection off, with
# `project ID` it names the project of a repository. The gateway serves this text with its address, its name and the
# one-time code filled in, and with every file of programs/ where the next comment stands. This part knows none of the
# programs by name.
#
# There are only functions here and one call on the last line, so a download that breaks off does nothing.
# shellcheck disable=SC2154 # the file of a program sets its words, and `given` the ones of the gateway

# {programs}

main() {
  host='{host}'
  here='{name}'
  code='{code}'
  mode=connect yes='' project='' named=''
  while [ $# -gt 0 ]; do
    case $1 in
      --yes) yes=1 ;;
      undo) mode=undo ;;
      project) mode=project project=$2 && shift ;;
      *)
        has "$known" "$1" || fail "Unknown word: $1. The programs are: $known"
        named="$named $1"
        ;;
    esac
    shift
  done
  system=$(uname -s | tr '[:upper:]' '[:lower:]')
  case $system in
    darwin | linux) ;;
    # Git Bash and its like: the programs are those of Windows, and they do not know the paths of such a shell.
    mingw* | msys* | cygwin*) fail "On Windows run this: powershell -c \"irm $host/connect${code:+/$code}.ps1 | iex\"" ;;
    *) fail "This works on macOS, Linux and Windows. Elsewhere set the programs up by hand: $host/docs/connect" ;;
  esac
  computer=$(uname -n | sed 's/\..*//; s/[^0-9A-Za-z_-]/-/g')
  store=$HOME/.config/intersection
  record=$store/changes.json

  # Any file written from here on can hold a key.
  umask 077
  tmp='' heard='' killer='' status=0
  trap stop INT QUIT HUP TERM
  # Nothing may end it before it has told us the name.
  tmp=$(trap '' INT QUIT HUP TERM && mktemp -d "${TMPDIR:-/tmp}/intersection.XXXXXX") || exit 1
  [ -z "$heard" ] || stop
  carry_out &
  worker=$!
  while kill -0 "$worker" 2>/dev/null; do
    wait "$worker"
    status=$?
  done
  # Whatever the way out was, the terminal is as before and nothing of ours is left among the temporary files.
  trap '' INT QUIT HUP TERM
  [ -z "$killer" ] || { kill "$killer" && wait "$killer"; } 2>/dev/null
  [ ! -s "$tmp/terminal" ] || stty "$(cat "$tmp/terminal")" </dev/tty 2>/dev/null
  rm -rf "$tmp"
  return "$status"
}

# ---------------------------------------------------------------------------------------------------- Ctrl-C at any time

# One shell works, and the first one only waits for it and listens. A busy shell is a bad listener: when a signal comes in
# the middle of a `$(...)`, bash 5.2 can miss it or run in circles for ever. So Ctrl-C, or a window that is closed, leaves a
# note, and the other shell looks for it wherever it can stop.

# In the shell that listens: the note, and an end for what the other one is waiting for. A program has a second for that,
# because Codex can take more than five.
stop() {
  heard=1 child=''
  [ -n "$tmp" ] || return 0
  : >"$tmp/stop"
  # After a signal that was heard, `read` never comes back in busybox 1.38.
  # shellcheck source=/dev/null
  [ ! -e "$tmp/child" ] || . "$tmp/child"
  [ -n "$child" ] || return 0
  kill "$child"
  [ -z "$killer" ] || return 0
  {
    trap '' INT QUIT HUP
    trap 'kill -9 "$!"; exit' TERM
    sleep 1 &
    wait "$!"
    kill -9 "$child"
  } &
  killer=$!
} 2>/dev/null

carry_out() {
  # Nothing that is started from here on hears it either. Bash sees to that by itself for what runs in the background, but
  # forgets it in a `$(...)` there.
  trap '' INT QUIT HUP
  trap leave EXIT
  guard='' behind='' applied='' saved=''
  # Standard input is this script, so answers come from the terminal itself, if there is one.
  if (: </dev/tty) 2>/dev/null; then terminal=1; else terminal=''; fi
  find_runtime
  # A signal can come while this shell is being started. By now there is a note of it, and no `read` was needed so far.
  heed
  "$mode"
}

# heed: ends the run when there is a note.
heed() { [ ! -e "$tmp/stop" ] || interrupted; }

# attend PROCESS: waits for something that can take long, and answers how it has ended. Everything of that kind runs in the
# background, because nobody could end it otherwise.
attend() {
  say "child=$1" >"$tmp/child"
  # The note can be older than this line.
  [ ! -e "$tmp/stop" ] || kill "$1" 2>/dev/null
  { wait "$1"; } 2>/dev/null
  ended=$?
  : >"$tmp/child"
  heed
  return "$ended"
}

# The settings are written in a moment and tried for much longer, so by now they are most likely in place.
interrupted() {
  if [ -n "$applied" ] && [ "$mode" = connect ]; then
    say "

Stopped. The new settings stay. Undo:  curl -fsS $host/connect/undo | sh"
  fi
  exit 130
}

# What still runs behind the list writes among the temporary files, so it has to end first. That can take as long as a
# program needs to say its version. The folder that programs are tried in is empty.
leave() {
  dismiss
  [ -z "$behind" ] || wait "$behind"
  cd / && rmdir "$store/check" 2>/dev/null
}

# ------------------------------------------------------------------------------------------------- talking to the person

say() { printf '%s\n' "$*"; }

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

# type_line: what the person types until Enter, in $answer. False when nobody is there any more.
type_line() {
  dd bs=1024 count=1 </dev/tty >"$tmp/typed" 2>/dev/null &
  attend "$!"
  IFS= read -r answer <"$tmp/typed"
}

# confirm QUESTION DEFAULT: true for yes.
confirm() {
  [ -z "$yes" ] || return 0
  while :; do
    printf '%s ' "$1"
    type_line || { say && answer=n; }
    case ${answer:-$2} in
      [Yy] | [Yy][Ee][Ss]) return 0 ;;
      [Nn] | [Nn][Oo]) return 1 ;;
      [Dd]) case $1 in *'for details]') details ;; esac ;;
    esac
  done
}

unchanged() { say 'Nothing was changed.' && exit 0; }

# can_ask LINE: without a terminal nobody can agree, so the person gets the line that agrees by itself.
can_ask() { [ -n "$yes$terminal" ] || fail "Nothing was changed. To apply: $1"; }

short() { case $1 in "$HOME"/*) say "~${1#"$HOME"}" ;; *) say "$1" ;; esac; }

# has LIST WORD
has() { case " $1 " in *" $2 "*) return 0 ;; *) return 1 ;; esac; }

# The lines of the input as `one, two and three`.
listed() { awk '{ line[NR] = $0 } END { for (i = 1; i <= NR; i++) printf "%s%s", line[i], (i == NR ? "\n" : i == NR - 1 ? " and " : ", ") }'; }

# titles TOOL...: their names for people.
titles() { for tool; do use "$tool" && say "$title"; done | listed; }

# ---------------------------------------------------------------------------------------------------------- the gateway

# call METHOD PATH [BODY] [KEY FILE] [GATEWAY]: the answer goes to $tmp/answer, its number to $status. The key travels
# through standard input, because arguments are visible to every user of the computer.
call() {
  method=$1 address=${5:-$host}$2 body=$3 key=$4
  set -- -sS -K - -m 20 -X "$method" -o "$tmp/answer" -w '%{http_code}\n'
  [ -z "$body" ] || set -- "$@" -H 'content-type: application/json' -d "$body"
  : >"$tmp/answer"
  heed
  { [ -z "$key" ] || printf 'header = "Authorization: Bearer %s"\n' "$(cat "$key")"; } 2>/dev/null | curl "$@" "$address" >"$tmp/status" 2>/dev/null &
  if attend "$!"; then read -r status <"$tmp/status"; else status=000; fi
}

# Ends the run with the gateway's own words, or says that it is silent.
refused() {
  message=$(json get "$tmp/answer" error.message 2>/dev/null)
  fail "${message:-$host does not answer.} Nothing was changed."
}

expired() { fail "This line has expired or was already used. Make a new one: $host → Keys → your key → Connect."; }

no_key() { fail "$1 Get a line for it: $host → Keys → your key → Connect."; }

# Everything the gateway says about the key and about what was chosen for it, a line for each value:
# `programs.codex.how=default`.
read_access() {
  json flat "$tmp/answer" >"$tmp/access" 2>/dev/null || refused
  key_name=$(told key)
}

# told PATH: that value, empty for `null` and for what the gateway does not say.
told() { LC_ALL=C awk -v path="$1=" 'index($0, path) == 1 { print substr($0, length(path) + 1); exit }' "$tmp/access"; }

# ------------------------------------------------------------------------------------------------------------- connect

connect() {
  read_record
  current=''
  if [ -f "$store/key" ] && [ "$old_host" != "$host" ]; then
    [ -n "$code" ] || no_key "This computer is connected to $old_here, not to $here."
    current="\"$old_key\" of $old_here"
  elif [ -f "$store/key" ]; then
    call GET /connect/self '' "$store/key"
    case $status in
      200) read_access && current="\"$key_name\"" ;;
      401) [ -n "$code" ] || no_key 'The key of this computer was disconnected.' ;;
      *) refused ;;
    esac
  elif [ -z "$code" ]; then
    no_key 'This computer has no key yet.'
  fi
  if [ -n "$code" ]; then
    call GET "/connect/$code/key"
    case $status in
      200) read_access ;;
      410) expired ;;
      *) refused ;;
    esac
    # The real key does not exist until the line is spent, so the plan is made with a stand-in.
    say 'sk-ix-…' >"$tmp/key"
  else
    cp "$store/key" "$tmp/key"
  fi

  if [ "$current" = "\"$key_name\"" ]; then
    say "$here: key \"$key_name\", connected already"
  else
    say "$here: key \"$key_name\""
    switch_key
  fi
  say
  look
  choose
  apply
  try_all
}

# Another key was here before, of this gateway or of another one.
switch_key() {
  [ -n "$current" ] || return 0
  new="\"$key_name\""
  [ "$old_host" = "$host" ] || new="$new of $here"
  say
  if [ -n "$terminal" ] && [ -z "$yes" ]; then
    confirm "This computer uses key $current. Switch to $new? [y/N]" n || unchanged
  else
    say "This computer uses key $current. The new one is $new."
  fi
}

# What this computer is connected to. A key is only ever shown to the gateway that gave it, so its address is kept beside
# it. Every program gets a folder in $tmp with what we have done to it so far:
#   was      its part of the record
#   files    the files we have changed, as `created|path`
#   wrote    our lines in them that a mark of ours stands over
read_record() {
  for tool in $known; do mkdir "$tmp/$tool"; done
  # shellcheck disable=SC2086 # a list of words
  json split "$record" "$tmp" $known >"$tmp/fields" 2>/dev/null || fail "Cannot read $(short "$record"). Nothing was changed."
  {
    IFS= read -r old_host
    IFS= read -r old_here
    IFS= read -r old_key
    IFS= read -r old_name
  } <"$tmp/fields"
  old_host=${old_host:-$host} old_here=${old_here:-$here}
}

set_up_before() { [ -s "$tmp/$1/files" ]; }

ask_versions() {
  for tool in $known; do
    (
      use "$tool"
      version >"$work/version"
      [ ! -s "$work/version" ] || inspect
    ) 2>/dev/null &
  done
  wait
}

# Finds the programs, and what each of them can do. They are asked at the same time: some need a second to start.
look() {
  ask_versions &
  behind=$!
  wait "$behind"
  behind=''
  heed
  installed='' missing='' total=0
  for tool in $known; do
    if [ -s "$tmp/$tool/version" ]; then installed="$installed $tool" total=$((total + 1)); else missing="$missing $tool"; fi
  done
  # shellcheck disable=SC2086 # lists of words
  {
    [ "$total" != 0 ] || nothing_found
    for tool in $named; do has "$installed" "$tool" || fail "$(titles $tool) is not installed here. Nothing was changed."; done
    [ -z "$missing" ] || missing="      Not installed: $(titles $missing)"
  }
  name_ourselves
  for tool in $installed; do first_choice "$tool"; done
}

nothing_found() {
  left=$(($(told seconds_left) / 60))
  case $left in
    0) left='' ;;
    1) left=' The line works for 1 more minute.' ;;
    *) left=" The line works for $left more minutes." ;;
  esac
  # shellcheck disable=SC2086 # a list of words
  fail "Found none of these programs: $(titles $known). Nothing was changed.$left"
}

# How the programs call this gateway: one name in all of them. Where somebody else's provider has it already, it is ours,
# the same for everybody.
name_ourselves() {
  for as in "$(told name)" intersection; do
    free=1
    for tool in $installed; do
      use "$tool"
      if (taken "$as") && ! by_hand; then free=''; fi
    done
    [ -z "$free" ] || return 0
  done
}

# ------------------------------------------------------------------------------------------------------------ the choice

# The state of a program is in its folder: `on` is there or not, `how` names the way, `ways` those that are possible.
is_on() { [ -e "$tmp/$1/on" ]; }

# What the gateway keeps for this key and this computer. Programs named on the line go before that, and the others stay
# as they are.
first_choice() {
  use "$1"
  ways_here >"$work/ways"
  [ -s "$work/ways" ] || return 0
  wanted=$(told "programs.$tool.how")
  how=$wanted
  grep -qxF -- "$how" "$work/ways" || how=$(sed 1q "$work/ways")
  say "$how" >"$work/how"
  { too_old "$wanted" && notes; } >>"$tmp/notes"
  if ! possible; then
    say "$title: $(told "programs.$tool.why")" >>"$tmp/notes"
  elif [ -z "$named" ]; then
    [ "$(told "programs.$tool.on")" != true ] || : >"$work/on"
  elif has "$named" "$tool" || set_up_before "$tool"; then
    : >"$work/on"
  fi
}

# Whether this version can be set up at all, and whether the key has a model for it: one that was made for it, or one that
# somebody has chosen for it.
possible() {
  [ -s "$work/ways" ] || return 1
  case $(told "programs.$tool.state") in
    ready) ;;
    needs_model) [ -n "$(told "programs.$tool.model")" ] ;;
    *) return 1 ;;
  esac
}

# The ways this version can be set up in and this key has something for. Null in the place of a way is the gateway's no.
ways_here() {
  now=$(cat "$work/version")
  say "$ways" | while read -r way least words; do
    if ! older "$now" "$least" && ! grep -qxF "programs.$tool.$way=" "$tmp/access"; then say "$way"; fi
  done
}

# too_old WAY: one line about what this version cannot do yet.
too_old() {
  now=$(cat "$work/version")
  say "$ways" | while read -r way least words; do
    if [ "$way" = "$1" ] && older "$now" "$least"; then say "$title $now is too old for \"$(say "$words" | fill)\". That takes $least."; fi
  done
}

# older A B: whether version A comes before version B.
older() {
  say "$1 $2" | awk '{
    n = split($1, a, "."); m = split($2, b, ".")
    for (i = 1; i <= n || i <= m; i++) if (a[i] + 0 != b[i] + 0) exit !(a[i] + 0 < b[i] + 0)
    exit 1
  }'
}

# The names in a sentence about a way.
fill() {
  given providers
  sed "s|{as}|$as|g; s|{providers}|$(for id in $providers; do say "$id/…"; done | listed)|g"
}

# What a program does as it is chosen now. The words are the same as in the console.
sentence() {
  reason=''
  if [ ! -s "$work/ways" ]; then
    reason="Needs version $(say "$ways" | awk 'NR == 1 { print $2 }') or newer"
  elif ! possible; then
    reason='Needs a model, see above'
  fi
  if [ -n "$reason" ]; then
    ! set_up_before "$tool" || reason="$reason. Goes back to how it was"
    say "$reason"
  elif [ -s "$work/skip" ]; then
    say 'Has to be set up by hand, see above'
  elif is_on "$tool" && [ -e "$work/hand" ]; then
    say 'Is set up by hand already'
  elif is_on "$tool"; then
    given model
    text=$(say "$ways" | awk -v way="$how" '$1 == way { sub(/^[^ ]+ +[^ ]+ +/, ""); print }' | fill)
    say "$text${model:+, starts with ${model##*/}}"
  elif set_up_before "$tool"; then
    say 'Goes back to how it was'
  else
    say 'Stays as it is'
  fi
}

# Whether the person can switch this program.
is_open() { possible && [ ! -s "$work/skip" ]; }

# rows [CURSOR]: the list, one program on a line.
rows() {
  number=0
  for tool in $installed; do
    use "$tool"
    how=$(cat "$work/how" 2>/dev/null)
    number=$((number + 1))
    box='[ ]' pointer=' '
    if ! is_open; then box='[-]'; elif is_on "$tool"; then box='[x]'; fi
    [ "$number" != "$1" ] || pointer='>'
    printf '%s %s %-21s %s\n' "$pointer" "$box" "$title $(cat "$work/version")" "$(sentence)"
  done
  [ -z "$missing" ] || say "$missing"
}

# Shows the list until the person goes on. Where nobody can answer, the choice of the gateway holds. The plan is made
# meanwhile, because some programs take a second to say what they have.
choose() {
  start_plan
  if [ -s "$tmp/notes" ]; then cat "$tmp/notes" && say; fi
  if [ -n "$yes" ] || [ -z "$terminal" ]; then
    settle
    show_skipped
    rows
    say
    can_ask "curl -fsS $host/connect${code:+/$code} | sh -s -- --yes$(for tool in $installed; do ! is_on "$tool" || printf ' %s' "$tool"; done)"
    return
  fi
  say 'Which programs should use it?'
  say
  begin_keys
  at=1 drawn=0 typed=''
  while :; do
    draw
    next_key
    case $key in
      up) at=$((at > 1 ? at - 1 : total)) ;;
      down) at=$((at < total ? at + 1 : 1)) ;;
      ' ') switch ;;
      right) next_way ;;
      [1-9] | [1-9][0-9]) [ "$key" -gt "$total" ] || { at=$key && switch; } ;;
      d)
        plan_is_ready
        drawn=0
        details
        ;;
      enter) ! plan_is_ready || break ;;
      q)
        say
        unchanged
        ;;
    esac
  done
  [ -z "$saved" ] || { at=0 && draw; }
  calm
  say
}

# The program under the cursor.
under_cursor() { use "$(say "$installed" | awk -v at="$at" '{ print $at }')"; }

switch() {
  under_cursor
  if ! is_open; then return; fi
  if is_on "$tool"; then rm "$work/on"; else : >"$work/on"; fi
}

next_way() {
  under_cursor
  if ! is_open || ! is_on "$tool"; then return; fi
  how=$(awk -v now="$(cat "$work/how")" 'NR == 1 { next_one = $0 } past { next_one = $0; exit } $0 == now { past = 1 } END { print next_one }' "$work/ways")
  say "$how" >"$work/how"
}

# Waits for the plan. False when a program has turned out to be one that this script cannot set up: the person learns why
# and sees the list again.
plan_is_ready() {
  settle
  for tool in $installed; do
    if [ -s "$tmp/$tool/skip" ] && [ ! -e "$tmp/$tool/shown" ]; then
      drawn=0
      say
      show_skipped
      return 1
    fi
  done
}

# A program that cannot be set up: the reason, and what to add by hand.
show_skipped() {
  for tool in $installed; do
    [ -s "$tmp/$tool/skip" ] || continue
    use "$tool"
    : >"$work/shown"
    say "$title: $(cat "$work/skip")"
    say
  done
}

# Keys come one by one where the terminal can do that, and after a second without any it says so. Everywhere else the
# person types a line.
begin_keys() {
  case ${TERM:-dumb} in dumb) return ;; esac
  saved=$(stty -g </dev/tty 2>/dev/null) || saved=''
  [ -n "$saved" ] || return 0
  say "$saved" >"$tmp/terminal"
  stty -icanon -echo min 0 time 10 </dev/tty 2>/dev/null || calm
}

# The terminal as it was before.
calm() {
  [ -z "$saved" ] || stty "$saved" </dev/tty 2>/dev/null
  saved=''
  rm -f "$tmp/terminal"
}

# draw: the list in the place of the one that is there, cut to the window so that every row is one line.
draw() {
  if [ -z "$saved" ]; then
    [ -n "$typed" ] || { rows | awk '/^. \[/ { $0 = NR substr($0, 2) } { print }' && say; }
    return
  fi
  columns=$(stty size </dev/tty 2>/dev/null | awk '{ print $2 }')
  [ "${columns:-0}" -gt 0 ] || columns=80
  {
    rows "$at"
    if [ "$at" != 0 ]; then
      say
      say 'up/down move   space on or off   right how   d what changes   enter go on   q leave'
    fi
  } | fit "$columns" >"$tmp/list"
  {
    [ "$drawn" = 0 ] || printf '\033[%dA\r\033[J' "$drawn"
    cat "$tmp/list"
  } >/dev/tty
  drawn=$(awk 'END { print NR }' "$tmp/list")
}

# fit COLUMNS: cuts lines that would not fit. It counts letters and not bytes, and two columns for Chinese, Japanese,
# Korean and emoji, whatever the language of this shell is.
fit() {
  LC_ALL=C awk -v columns="$1" '
    BEGIN { for (i = 128; i < 256; i++) code[sprintf("%c", i)] = i }
    {
      out = ""; used = cut = 0
      for (i = 1; i <= length($0); i += bytes) {
        first = code[substr($0, i, 1)] + 0
        bytes = first < 192 ? 1 : first < 224 ? 2 : first < 240 ? 3 : 4
        wide = first < 227 ? 1 : 2
        if (used + wide > columns - 1) { cut = 1; break }
        out = out substr($0, i, bytes); used += wide
      }
      print out (cut ? "…" : "")
    }'
}

# next_key: waits, and leaves in $key what was pressed: up, down, right, enter, or the sign itself.
next_key() {
  if [ -z "$saved" ]; then
    next_word
    return
  fi
  if [ -z "$typed" ]; then
    until press && [ -n "$typed" ]; do
      # The window is gone.
      (: </dev/tty) 2>/dev/null || exit 130
    done
    # An arrow is three signs, and over a slow line they can come apart.
    [ "$typed" != "$escape" ] || press
  fi
  case $typed in
    "$escape"[O[]A*) key=up typed=${typed#???} ;;
    "$escape"[O[]B*) key=down typed=${typed#???} ;;
    "$escape"[O[]C*) key=right typed=${typed#???} ;;
    "$escape"*) key='' typed='' ;;
    "$newline"* | "$return"*) key=enter typed=${typed#?} ;;
    *) key=${typed%"${typed#?}"} typed=${typed#?} ;;
  esac
}
escape=$(printf '\033')
return=$(printf '\r')
newline='
'

# press: adds to $typed what the terminal has for us, if anything. The point keeps the line feeds at the end.
press() {
  dd bs=64 count=1 </dev/tty >"$tmp/typed" 2>/dev/null &
  attend "$!"
  pressed=$(cat "$tmp/typed" && printf .)
  typed=$typed${pressed%.}
}

# The same from a typed line: `2` switches the second program, `h2` changes how it is used.
next_word() {
  if [ -z "$typed" ]; then
    printf '%s ' 'Numbers to switch, h and a number for how, d for what changes, q to leave, or Enter to go on:'
    type_line || { say && answer=q; }
    typed=$answer
    if [ -z "$typed" ]; then key=enter && return; fi
    say
  fi
  # shellcheck disable=SC2086 # words
  set -- $typed
  key=$1
  [ $# = 0 ] || shift
  typed=$*
  case $key in h[1-9] | h[1-9][0-9]) [ "${key#h}" -gt "$total" ] || { at=${key#h} && key=right; } ;; esac
}

# The lines that go and come, file by file.
details() {
  each_file details_of >"$tmp/details"
  if [ -s "$tmp/details" ]; then cat "$tmp/details"; else say && say 'Nothing changes.'; fi
  say
}
details_of() {
  before=$file after=$slot.new
  [ -e "$before" ] || before=/dev/null
  [ -e "$after" ] || after=/dev/null
  say
  short "$file"
  # In the one form that the diff of busybox knows too. It begins with the names of both files.
  diff -U 0 "$before" "$after" | sed -n '1,2d; s/^+/  + /p; s/^-/  - /p' | mask
}

# No secret is shown whole, neither ours nor the one that was there before.
mask() { LC_ALL=C sed -E '/…/!s/((TOKEN|apiKey)" *: *")(sk-[a-z]+-)?[^"{]*([^"{]{4}")/\1\3…\4/'; }

# ------------------------------------------------------------------------------------------------------------- the plan

# prepare TOOL WAY: what its files have to look like, numbered in the order in which the program names them:
#   N.path    the file
#   N.new     its new text, when that is another one, or `N.gone` when the file goes
#   N.from    the text it was made from, when there was a file
#   N.wrote   our lines in it that a mark stands over, for the record
#   N.left    nothing of ours is in it any more
#   record    the part of the record for files whose old values we keep
# WAY is `off` when nothing of ours is to be there. Where it is not safe to change a file, `skip` says why and what to add
# by hand, and nothing of this program changes.
prepare() {
  use "$1"
  how=$2
  rm -f "$work"/[0-9]* "$work/skip" "$work/shown" "$work/hand"
  cp "$work/was" "$work/record"
  if [ "$how" != off ]; then
    if ! set_up_before "$tool" && by_hand; then
      : >"$work/hand"
    elif ! compose; then
      give_up
    fi
  fi
  [ ! -s "$work/skip" ] || return 0
  # What we wrote for another choice, or for a program that is off now, goes.
  while IFS='|' read -r created path; do
    if grep -qxF -- "$path" "$work"/[0-9]*.path 2>/dev/null; then continue; fi
    plan_from "$path"
    if [ ! -f "$path" ]; then
      : >"$work/new"
    elif ! (take_out "$path") >"$work/new" 2>/dev/null; then
      cannot "$(short "$path") cannot be read any more. Mend it and run this line again."
      give_up
      return 0
    fi
    empty=''
    grep -q '[^[:space:]]' "$work/new" || empty=1
    becomes "$path"
    : >"$slot.left"
    if [ ! -f "$path" ]; then rm -f "$slot.new"; elif [ "$created$empty" = true1 ]; then rm -f "$slot.new" && : >"$slot.gone"; fi
  done <"$work/files"
}

give_up() {
  rm -f "$work"/[0-9]*
  cp "$work/was" "$work/record"
}

# plan_from FILE: keeps it as it is, before anything reads it. So it shows later whether somebody has changed it since.
plan_from() {
  rm -f "$work/from"
  [ ! -f "$1" ] || cp "$1" "$work/from" 2>/dev/null
}

# becomes FILE: its new text is in $work/new. A pipe has variables of its own, so the next free number is looked up.
becomes() {
  number=1
  while [ -e "$work/$number.path" ]; do number=$((number + 1)); done
  slot=$work/$number
  say "$1" >"$slot.path"
  [ ! -e "$work/from" ] || mv "$work/from" "$slot.from"
  if cmp -s "$work/new" "$1"; then rm "$work/new"; else mv "$work/new" "$slot.new"; fi
}

# Prepares every program whose choice is another one than the last time, all at once and behind the list.
start_plan() {
  prepare_changed &
  behind=$!
}
prepare_changed() {
  for tool in $installed; do
    wanted=off
    ! is_on "$tool" || wanted=$(cat "$tmp/$tool/how")
    [ "$wanted" != "$(cat "$tmp/$tool/for" 2>/dev/null)" ] || continue
    say "$wanted" >"$tmp/$tool/for"
    prepare "$tool" "$wanted" &
  done
  wait
}

# Until the plan is the one for what is chosen now.
settle() {
  [ -z "$behind" ] || wait "$behind"
  heed
  start_plan
  wait "$behind"
  behind=''
  heed
}

# each_file COMMAND: runs it for every file that changes, with $tool, $file and $slot. False as soon as it fails.
each_file() {
  for tool in $known; do
    for slot in "$tmp/$tool"/[0-9]*.path; do
      slot=${slot%.path}
      [ -e "$slot.new" ] || [ -e "$slot.gone" ] || continue
      file=$(cat "$slot.path")
      "$@" || return 1
    done
  done
}

# --------------------------------------------------------------------------------------------------------------- writing

# Spends the line, keeps copies and writes. Whatever fails, the computer ends up as it was.
apply() {
  chosen='' any=''
  for tool in $installed; do
    is_on "$tool" || continue
    any=1
    [ -s "$tmp/$tool/skip" ] || chosen="$chosen $tool"
  done
  if [ -z "$any" ]; then
    if each_file false; then say 'No program is chosen. Nothing was changed.' && exit 0; fi
    # Settings that go back need no new key, so the line stays good and the old key stays in its place.
    code='' host=$old_host here=$old_here key_name=$old_key as=$old_name
    cp "$store/key" "$tmp/key"
  fi
  if [ -n "$code" ]; then
    each_file as_planned || overtaken 'Run this line again.'
    call POST "/connect/$code/claim" "{\"name\":\"$computer\",\"system\":\"$system\"}"
    case $status in
      200) { json get "$tmp/answer" secret >"$tmp/key" 2>/dev/null && grep -q '^sk-' "$tmp/key"; } || refused ;;
      410) expired ;;
      *) refused ;;
    esac
    # Only a file with the key itself in it looks different now.
    for tool in $known; do
      for slot in "$tmp/$tool"/[0-9]*.private; do [ ! -e "$slot" ] || rm -f "$tmp/$tool/for"; done
    done
    settle
  fi
  nothing_new=''
  if [ -z "$code" ] && each_file false; then nothing_new=1; fi
  make_record || broken "$record"
  heed
  if ! each_file as_planned; then
    [ -n "$code" ] || overtaken 'Run this line again.'
    call DELETE /connect/self '' "$tmp/key"
    overtaken "Make a new line: $host → Keys → your key → Connect."
  fi
  # From here on everything is written, whoever presses what.
  keep_copies
  applied=1
  put "$tmp/key" "$store/key" || broken "$store/key"
  put "$tmp/record" "$record" || broken "$record"
  each_file change || broken "$file"
}

# Whether the file is still the one that its plan was made from. One that cannot be read cannot be written either, and that
# is said then.
as_planned() { if [ -r "$file" ]; then cmp -s "$slot.from" "$file" 2>/dev/null; else [ ! -e "$slot.from" ]; fi; }
# overtaken WHAT TO DO: somebody has changed $file since, and what we would write knows nothing of that.
overtaken() { fail "$(short "$file") was changed in the meantime, so nothing was written. $1"; }

make_record() {
  set --
  for tool in $known; do
    [ -e "$tmp/$tool/record" ] || cp "$tmp/$tool/was" "$tmp/$tool/record"
    set -- "$@" "$tmp/$tool"
  done
  json join "$tmp/record" "$host" "$here" "$key_name" "$as" "$@"
}

# Everything that changes, as it was: for the person in our folder, and for ourselves until the end of this run.
keep_copies() {
  stamp=$(date +%Y-%m-%d-%H%M) number=2
  copies=$store/backup/$stamp
  while [ -e "$copies" ]; do
    copies=$store/backup/$stamp-$number
    number=$((number + 1))
  done
  [ ! -f "$store/key" ] || cp "$store/key" "$tmp/before.key"
  [ ! -f "$record" ] || cp "$record" "$tmp/before.record"
  each_file keep_copy || broken "$copies"
}
keep_copy() {
  [ -e "$file" ] || return 0
  { cp -p "$file" "$slot.old" && mkdir -p "$copies" && cp "$file" "$copies/"; } 2>/dev/null
}

change() {
  if [ -e "$slot.gone" ]; then
    rm -f "$file"
  else
    put "$slot.new" "$file" || return 1
    [ ! -e "$slot.private" ] || chmod 600 "$file"
  fi
}

broken() {
  [ -z "$applied" ] || put_back
  printf 'Cannot write %s. Everything is as it was.\n' "$(short "$1")" >&2
  [ -z "$code" ] || call DELETE /connect/self '' "$tmp/key"
  exit 1
}

put_back() {
  each_file restore
  if [ -f "$tmp/before.key" ]; then cp "$tmp/before.key" "$store/key"; else rm -f "$store/key"; fi
  if [ -f "$tmp/before.record" ]; then cp "$tmp/before.record" "$record"; else rm -f "$record"; fi
  applied=''
}
restore() { if [ -f "$slot.old" ]; then cp -p "$slot.old" "$file"; else rm -f "$file"; fi; }

# put NEW FILE: replaces the file in one step, through links and with the rights it had.
put() {
  target=$2
  while [ -L "$target" ]; do
    link=$(readlink "$target")
    case $link in /*) target=$link ;; *) target=$(dirname "$target")/$link ;; esac
  done
  {
    mkdir -p "$(dirname "$target")" &&
      { [ ! -e "$target" ] || cp -p "$target" "$target.intersection"; } &&
      cat "$1" >"$target.intersection" &&
      mv -f "$target.intersection" "$target"
  } 2>/dev/null && return
  rm -f "$target.intersection"
  return 1
}

# -------------------------------------------------------------------------------------------------- trying the programs

try_all() {
  works=''
  # An empty folder of our own, always the same: no project settings, and one entry at most in the programs' lists.
  { mkdir -p "$store/check" && cd "$store/check"; } 2>/dev/null || broken "$store/check"
  for tool in $chosen; do
    use "$tool"
    how=$(cat "$work/how")
    printf '  %-13s ' "$title"
    if try; then works="$works $tool"; fi
  done

  if [ -n "$chosen" ] && [ -z "$works" ]; then
    say
    if confirm 'Nothing works yet. Put everything back? [Y/n]' y; then
      put_back
      say 'Everything is as it was.'
      [ -z "$code" ] || call DELETE /connect/self '' "$tmp/key"
    fi
    exit 1
  fi
  # shellcheck disable=SC2086 # a list of words
  report $works
  # The key this computer had before the line. Nothing uses it any more.
  [ -z "$code" ] || [ ! -f "$tmp/before.key" ] || call DELETE /connect/self '' "$tmp/before.key" "$old_host"
  if [ -n "$nothing_new" ]; then
    say && say 'Everything is in place.'
    return
  fi
  if [ -n "$works" ]; then say && say 'Connected. Restart the programs that are open.'; else say 'Done.'; fi
  [ ! -d "$copies" ] || say "Your files as they were: $(short "$copies")"
  say "Undo:  curl -fsS $host/connect/undo | sh"
}

# report WORKING...: what is connected and how, for the console and for the next line of this computer.
report() {
  list='' choice=''
  for tool; do list="$list${list:+,}\"$tool\""; done
  for tool in $installed; do
    use "$tool"
    possible || continue
    if is_on "$tool"; then on=true; else on=false; fi
    [ -z "$(told "programs.$tool.how")" ] || on="$on,\"how\":\"$(cat "$tmp/$tool/how")\""
    choice="$choice${choice:+,}\"$tool\":{\"on\":$on}"
  done
  call PUT /connect/self "{\"tools\":[$list],\"setup\":{\"name\":\"$as\",\"programs\":{$choice}}}" "$store/key"
}

# When the gateway has last seen a request of this computer, and how that failed. Both are empty when it does not say.
look_back() {
  call GET /connect/self '' "$store/key"
  json get "$tmp/answer" last_request_ms failure >"$tmp/fields" 2>/dev/null
  { IFS= read -r seen && IFS= read -r failure; } <"$tmp/fields" || seen='' failure=''
}
moved() { [ "${seen:-0}" -gt "${before:-0}" ]; }

# Ends the program after three minutes: a slow computer can need one to start a program it has not started before. It ends
# after the first when the gateway already knows what is wrong, because some repeat that for long without a word.
watch() {
  late=$tmp/late tmp=$tmp/watch
  # Dash and busybox lose any other signal to a program that they are just starting.
  trap 'kill -9 "$!"; exit' TERM
  mkdir -p "$tmp"
  for _ in 1 2 3; do
    doze 60
    look_back
    if moved && [ -n "$failure" ]; then break; fi
  done
  : >"$late"
  kill "$1"
  doze 5
  kill -9 "$1"
}
doze() {
  sleep "$1" &
  attend "$!"
}
# The program has ended, so nobody has to watch it any more.
dismiss() {
  [ -z "$guard" ] || { kill "$guard" && wait "$guard"; } 2>/dev/null
  guard=''
}

# Sends one real question through the program, the way a person would.
try() {
  given try
  look_back
  before=$seen
  from=$(json now)
  rm -f "$tmp/late"
  # A closed window is the only signal that reaches the children of a program too, so it hears that one.
  { trap - HUP && ask "$try" 'Reply with the single word pong.'; } </dev/null >"$tmp/out" 2>"$tmp/err" &
  asked=$!
  watch "$asked" >/dev/null 2>&1 &
  guard=$!
  attend "$asked"
  answered=$?
  dismiss
  took=$((($(json now) - from + 50) / 100))
  # The gateway writes a request down a moment after its answer, and when it is busy that moment can be long.
  for pause in 0 1 2; do
    doze "$pause"
    look_back
    if has_seen; then break; fi
  done

  # What the model has answered does not matter. A program ends with 0 only when it has an answer.
  if [ "$answered" = 0 ] && grep -q '[^[:space:]]' "$tmp/out"; then
    # That alone proves nothing: Claude Code set to Amazon Bedrock, for one, does not look at our address.
    if has_seen; then
      say "works, $((took / 10)).$((took % 10)) s"
      return
    fi
    say "answers, but not through $here: its settings or your shell send it elsewhere"
  else
    why
  fi
  return 1
}

# Whether the question came to the gateway. When it does not say, we believe the program. One that was set up by hand has
# a key of its own, so the gateway does not count it as this computer.
has_seen() { moved || [ -z "$seen" ] || [ -e "$work/hand" ]; }

# Our own refusal ends with a link to the request. Each program wraps it in words of its own, and those are cut off here.
# What else went wrong the gateway knows better than the program: Claude Code repeats some errors without a word, and
# Codex hides what the provider has said. Only when it knows nothing, the last complaint is shown as it is.
why() (
  # Old letters are not UTF-8, and `grep` would take them for no text at all.
  export LC_ALL=C
  cat "$tmp/out" "$tmp/err" | sed "s/$escape\[[0-9;]*m//g" | grep . >"$tmp/said"
  if grep -q 'requests/ixr_' "$tmp/said"; then
    say "refused: $(grep 'requests/ixr_' "$tmp/said" | tail -n 1 | sed '
      s/.*"message":"//
      s/\\"/"/g
      s/^.*API Error: //
      s/^[Ee][Rr][Rr][Oo][Rr]: //
      s/^unexpected status [0-9]* [A-Za-z ]*: //
      s/^[0-9][0-9][0-9] //
      s|\(requests/ixr_[0-9A-Za-z?=_]*\).*|\1|')"
  elif moved && [ -n "$failure" ]; then
    say "failed: $failure"
  elif [ -f "$tmp/late" ]; then
    say 'no answer in 3 minutes'
  elif [ ! -s "$tmp/said" ]; then
    say "failed: it said nothing, exit code $answered"
  else
    complaint=$(grep -iE 'error|not found|unavailable|not logged in|issue' "$tmp/said" | grep -vi '^warning' | tail -n 1)
    say "failed: ${complaint:-$(tail -n 1 "$tmp/said")}"
  fi
)

# ---------------------------------------------------------------------------------------------------------------- undo

# Everything, or only the programs that the line names.
undo() {
  read_record
  [ -f "$store/key" ] || [ -f "$record" ] || fail 'This computer is not connected. Nothing was changed.'
  [ "$old_host" = "$host" ] || fail "This computer is connected to $old_here. Undo that: curl -fsS $old_host/connect/undo | sh"
  goes='' stays=''
  for tool in $known; do
    if [ -n "$named" ] && ! has "$named" "$tool"; then
      ! set_up_before "$tool" || stays="$stays $tool"
    elif set_up_before "$tool"; then
      goes="$goes $tool"
    elif [ -n "$named" ]; then
      fail "$(titles "$tool") is not connected here. Nothing was changed."
    fi
  done
  # shellcheck disable=SC2086 # a list of words
  if [ -n "$stays" ]; then question="Take $(titles $goes) off $here? [Y/n]"; else question="Disconnect $computer from $here? [Y/n]"; fi
  can_ask "curl -fsS $host/connect/undo | sh -s -- --yes$named"
  confirm "$question" y || unchanged

  for tool in $goes; do prepare "$tool" off; done
  heed
  each_file as_planned || overtaken 'Run this line again.'
  keep_copies
  applied=1
  each_file change || broken "$file"
  back='' left=''
  for tool in $goes; do
    use "$tool"
    if [ -s "$work/skip" ]; then left=1 && cat "$work/skip"; elif each_file is_of "$tool"; then :; else back="$back${undone:+ $undone}"; fi
  done
  [ -z "$left" ] || exit 1

  if [ -n "$stays" ]; then
    key_name=$old_key as=$old_name
    { make_record && put "$tmp/record" "$record"; } || fail "Cannot write $(short "$record")."
    tell_the_rest
  else
    forget_key
  fi
  say "Done.$back"
}

# is_of TOOL: false for a file of this program, so `each_file is_of codex` fails when there is one.
is_of() { [ "$tool" != "$1" ]; }

# The programs that stay connected, and those that somebody has taken off here.
tell_the_rest() {
  list='' choice=''
  for tool in $stays; do list="$list${list:+,}\"$tool\""; done
  for tool in $goes; do choice="$choice${choice:+,}\"$tool\":{\"on\":false}"; done
  call PUT /connect/self "{\"tools\":[$list],\"setup\":{\"programs\":{$choice}}}" "$store/key"
}

forget_key() {
  if [ -f "$store/key" ]; then
    call DELETE /connect/self '' "$store/key"
    # 401: it was already disconnected in the console.
    case $status in
      204 | 401) ;;
      *) fail "Your settings are back, but $host does not answer, so the key of this computer still works. Run this line again later." ;;
    esac
  fi
  rm -f "$store/key" "$record"
  rmdir "$store" 2>/dev/null
}

# ------------------------------------------------------------------------------------------------ a repository's project

project() {
  [ -f "$store/key" ] || no_key 'This computer has no key yet.'
  read_record
  [ "$old_host" = "$host" ] || no_key "This computer is connected to $old_here, not to $here."
  root=$(git rev-parse --show-toplevel 2>/dev/null) || fail 'Run this line inside the repository.'
  remote=$(git -C "$root" remote get-url origin 2>/dev/null) || fail 'This repository has no remote "origin". Add it and run the line again.'
  # https://user:token@github.com:443/Owner/repo.git and git@github.com:Owner/repo.git both become github.com/Owner/repo.
  remote=$(say "$remote" | sed '
    s|^[a-z+]*://\([^/]*@\)\{0,1\}\([^/:]*\)[^/]*|\2|
    s|^[^/]*@\([^/:]*\):/*|\1/|
    s|/*$||
    s|\.git$||')
  as=${old_name:-intersection}
  cp "$store/key" "$tmp/key"

  say "Repository ${remote#*/} will count as project $project"
  for tool in $known; do
    use "$tool"
    say '{"files":{}}' >"$work/record"
    repository
    [ -z "$in_repository" ] || printf '  %-13s %s\n' "$title" "$in_repository"
  done
  say
  installed=$known
  show_skipped
  count=0
  each_file count_file
  if [ "$count" != 0 ]; then
    can_ask "curl -fsS $host/connect/project/$project | sh -s -- --yes"
    confirm "Change $count file$([ "$count" = 1 ] || say s)? [Y/n/d for details]" y || unchanged
  fi

  each_file as_planned || overtaken 'Run this line again.'
  call PUT "/connect/project/$project/repository" "{\"remote\":\"$remote\"}" "$store/key"
  [ "$status" = 204 ] || refused
  # These files belong to everybody who has the repository.
  umask 022
  each_file change || fail "Cannot write $file."
  if [ "$count" != 0 ]; then
    say "Done. Commit them, and everyone's work here counts as $project."
  else
    say "Done. Work here counts as $project."
  fi
}
count_file() { count=$((count + 1)); }

# --------------------------------------------------------------------------------------------- what a program can lean on

# use TOOL: from here on the words and functions below are those of this program. Its file sets the words, and connect.ps1
# reads the same ones:
#   title       its name for people
#   command     what a person types, and with `--version` it tells its version
#   ways        in which ways it can be set up, one on a line: a word, the version that it takes, and what it means for a
#               person. {as} there is our name inside programs, and the gateway fills in its own
#   settings_folder, settings_file   where its settings are
#   values      what stands there, and `under`, the place of providers in it
#   asks        the arguments with which it answers one question, a line for each way
# Where words are not enough a program has a function of its own in the place of one of these, and the same in PowerShell.
# tests/connect/quill.sh is a whole example.
use() {
  tool=$1 work=$tmp/$1
  undone='' formerly='' settings_folder='' settings_file='' under='' values='' asks='' in_repository='' project_file='' project_values=''
  version() { "$command" --version </dev/null | sed -n 's/^[^0-9]*\([0-9][0-9]*\.[0-9][0-9.]*\).*/\1/p' | sed -n 1p; }
  inspect() { :; }
  notes() { :; }

  # The first that applies: a variable that is set, a folder inside of one, or a path from the home.
  folder() {
    for place in $settings_folder; do
      inside=''
      case $place in
        '~'*) base=$HOME inside=${place#?} ;;
        */*) eval "base=\${${place%%/*}:-}" && inside=/${place#*/} ;;
        *) eval "base=\${$place:-}" ;;
      esac
      if [ -n "$base" ]; then say "$base$inside" && return; fi
    done
  }
  # The files in which its settings can be.
  settings() { say "$(folder)/$settings_file"; }

  # What they have to look like for the way $how. False when this program has to be set up by hand.
  compose() {
    file=$(settings)
    case $file in
      *.json) written "$values" | with_lines json_file "$file" ;;
      *.toml) written "$values" | toml_file "$file" ;;
      *) written "$values" | yaml_file "$file" "$under" ;;
    esac
  }

  # taken NAME: whether the person has a provider of that name.
  taken() {
    [ -n "$under" ] || return 1
    file=$(settings)
    case $file in
      *.json) [ -n "$(theirs "$file" "$under.$1")" ] ;;
      *)
        say "$1:" >"$work/heads"
        without_ours "$file" >"$work/rest"
        case $(yaml_shape "$under") in taken*) ;; *) return 1 ;; esac
        ;;
    esac
  }
  take_out() { without_ours "$1"; }

  # ask MODEL QUESTION: asks one question and prints the answer. `exec`, so that whoever waits can end the program itself.
  ask() {
    line=$(say "$asks" | sed -n "s/^$how //p") model=$1 question=$2
    set --
    for word in $line; do
      case $word in
        '{question}') set -- "$@" "$question" ;;
        *) set -- "$@" "$(written "$word" "try=$model")" ;;
      esac
    done
    exec "$command" "$@"
  }

  # Names the project in the files of the repository. `in_repository` tells the person where, or why there is none.
  repository() {
    [ -z "$project_file" ] || written "$project_values" "project=$project" | with_lines json_file "$root/$project_file"
  }
  program "$1"
}

# written TEXT [WORD=VALUE...]: a text of the program's file with these in the place of its {words}, and with what the
# gateway says about the program. {"word"} puts it in quotes. A line with an empty word is left out, and so is one behind
# `word?` when that is empty or false.
written() {
  text=$1
  shift
  for pair in "as=$as" "here=$here" "key=$store/key" "print={ command = \"cat\", args = [$(quote "$store/key")] }" "$@"; do say "$pair"; done >"$work/words"
  say "$text" | LC_ALL=C awk -v words="$work/words" -v access="$tmp/access" -v any="programs.$tool." -v own="programs.$tool.$how." '
    function learn(line, start, rank) {
      at = index(line, "="); word = substr(line, start, at - start)
      if (rank >= ranks[word]) { value[word] = substr(line, at + 1); ranks[word] = rank }
    }
    BEGIN {
      while ((getline line < access) > 0) {
        if (index(line, any) == 1) learn(line, length(any) + 1, 1)
        if (index(line, own) == 1) learn(line, length(own) + 1, 2)
      }
      while ((getline line < words) > 0) learn(line, 1, 3)
    }
    {
      while (match($0, /^[a-z_]+[?]/)) {
        word = substr($0, 1, RLENGTH - 1); $0 = substr($0, RLENGTH + 1)
        if (value[word] == "" || value[word] == "false") next
      }
      out = ""
      while (match($0, /[{]"?[a-z_]+"?[}]/)) {
        before = substr($0, 1, RSTART - 1); word = substr($0, RSTART + 1, RLENGTH - 2); $0 = substr($0, RSTART + RLENGTH)
        quoted = gsub(/"/, "", word)
        said = value[word]
        if (said == "") next
        if (quoted) { gsub(/[\\"]/, "\\\\&", said); said = "\"" said "\"" }
        out = out before said
      }
      print out $0
    }'
}

# with_lines COMMAND... <LINES: runs it with every line as one argument more.
with_lines() {
  while IFS= read -r line; do set -- "$@" "$line"; done
  "$@"
}

# given FIELD...: what the gateway says about this program, each in a variable of its name. A way can have words of its
# own, and those go first.
given() {
  for field; do
    value=$(LC_ALL=C awk -v own="programs.$tool.$how.$field=" -v any="programs.$tool.$field=" '
      index($0, own) == 1 { said = substr($0, length(own) + 1); exit }
      index($0, any) == 1 { said = substr($0, length(any) + 1) }
      END { print said }' "$tmp/access")
    eval "$field=\$value"
  done
}

# still_there MODEL: whether the key has this model, under the name that it has in the program for the way $how. In the
# place of the makers that name is `anthropic/MODEL`, whoever it is that the gateway has the model from.
still_there() {
  [ -n "$1" ] || return 1
  if [ "$how" != own ]; then
    LC_ALL=C awk -v name="/${1#*/}=" 'index($0, "models.") == 1 && index($0, name) { found = 1 } END { exit !found }' "$tmp/access"
  else
    case $1 in "$as"/*) [ -n "$(told "models.${1#*/}")" ] ;; *) return 1 ;; esac
  fi
}

# cannot WHY: this program has to be set up by hand. What to write there can follow in $work/skip.
cannot() { say "$1" >"$work/skip"; }

# Somebody has set the program up by hand and it goes through this gateway: there is nothing to add, only to try.
by_hand() { [ -n "$(settings | while IFS= read -r path; do ! goes_here "$path" || say yes; done)" ]; }
# Behind a pipe everything reads to the end, here and elsewhere, so there is no `grep -q` and no `sed 1q`. Where SIGPIPE is
# switched off, `say` complains on the screen when nobody reads on.
# shellcheck disable=SC2143
goes_here() {
  [ -f "$1" ] || return 1
  { if set_up_before "$tool"; then take_out "$1"; else without_marks "$1"; fi; } 2>/dev/null >"$work/text"
  grep -qF "$host/" "$work/text" || [ -n "$(tr "\"' " '\n\n\n' <"$work/text" | grep -xF "$host")" ]
}
without_marks() { case $1 in *.json | *.jsonc) cat "$1" ;; *) without_ours "$1" ;; esac; }

# without_ours FILE: its text without what we put there.
without_ours() {
  case $1 in
    *.toml) split_toml rest "$1" | ends_like "$1" ;;
    *.yml | *.yaml) split_yaml rest "$1" | ends_like "$1" ;;
    *) json undo "$work/was" "$1" "$1" "$store/key" ;;
  esac
}
# theirs FILE PATH: what the person has there in a JSON file, besides ours.
theirs() {
  without_ours "$1" >"$work/theirs.json" 2>/dev/null
  json get "$work/theirs.json" "$2" 2>/dev/null
}

# quote TEXT: as a string of JSON or TOML.
quote() { say "$1" | sed 's/[\\"]/\\&/g; s/^/"/; s/$/"/'; }

# json_file FILE PAIR...: these values in a JSON file, each as `path=value`. `@key` is the key itself, `path+=Name: value`
# is one line in a list of headers, `path:=ENTRY` is an object of ours as a whole, read from the file ENTRY.
json_file() {
  path=$1
  shift
  old=$store/key
  [ -f "$old" ] || old=$tmp/absent
  plan_from "$path"
  if json edit "$work/record" "$tool" "$path" "$path" "$tmp/key" "$old" "$@" >"$work/new" 2>/dev/null; then
    becomes "$path"
    case " $* " in *=@key" "*) : >"$slot.private" ;; esac
    return
  fi
  cannot "$(short "$path") is not strict JSON. Add by hand:"
  example "$@"
  return 1
}

# example PAIR...: adds to $work/skip what these values would look like in an empty file.
example() {
  say "the text of $(short "$store/key")" >"$tmp/words.$tool"
  json edit "$work/unused" "$tool" "$tmp/absent" "$tmp/absent" "$tmp/words.$tool" "$tmp/absent" "$@" >>"$work/skip"
  rm -f "$work/unused"
}

# ------------------------------------------------------------------------------------------------------- TOML and YAML

# What we write there stands under this comment. There is no mark at the end: Codex adds its own tables right after ours,
# and an end mark would soon have somebody else's settings before it. So the record keeps which lines we have written, and
# an entry goes on for as long as its table or its indent does.
mark='# intersection'
off="$mark switched this off: "

# The first lines of our entries: those the record knows, and those of the version that kept no record of them. Not the ones
# that are to be written now: a person may have set the very same.
known_lines() { { cat "$work/wrote" && say "$formerly"; } | grep . >"$work/lines"; }

# among LIST, besides LIST: the lines that this file has too, and those that it has not. Not with `grep -f`: in a file
# without lines the grep of busybox finds every one.
among() { LC_ALL=C awk -v list="$1" 'BEGIN { while ((getline line < list) > 0) there[line] } $0 in there'; }
besides() { LC_ALL=C awk -v list="$1" 'BEGIN { while ((getline line < list) > 0) there[line] } !($0 in there)'; }

# in_place: true when every line that we want is there under our marks, and no first line of an entry that we do not want
# any more. What a person has added between them is theirs. $work/ours has the lines without their indent.
in_place() { [ -z "$(grep . "$work/wanted" | sed 's/^ *//' | besides "$work/ours")$(among "$work/lines" <"$work/ours" | besides "$work/heads")" ]; }

# ends_like FILE <TEXT: without the end of the last line where FILE has none. What we write ends like the file did before, so
# undo knows it from the file as it is then.
ends_like() {
  if [ -s "$1" ] && [ -n "$(tail -c 1 "$1")" ]; then LC_ALL=C awk 'NR > 1 { print last } { last = $0 } END { printf "%s", last }'; else cat; fi
}

# toml_file FILE <LINES: lines for the top of a TOML file, then one table for its end. Where a line of the person sets the
# same thing at the top, it becomes a comment and comes back when ours goes.
toml_file() {
  cat >"$work/wanted"
  plan_from "$1"
  sed '/^\[/,$d' "$work/wanted" >"$work/top"
  sed -n '/^\[/,$p' "$work/wanted" >"$work/table"
  { cat "$work/top" && sed 1q "$work/table"; } >"$work/heads"
  split_toml rest "$1" >"$work/rest"
  split_toml ours "$1" >"$work/ours"
  if in_place; then
    cat "$1" >"$work/new"
  else
    {
      if [ -s "$work/top" ]; then say "$mark" && cat "$work/top"; fi
      # The top ends with the first table, and our table goes last.
      LC_ALL=C awk -v off="$off" -v top="$work/top" "$toml_words"'
        BEGIN { while ((getline line < top) > 0) ours[name(line)] }
        { look() }
        !table && !text && (name($0) in ours) { print off $0; next }
        { print }' "$work/rest"
      say && say "$mark" && cat "$work/table"
    } | ends_like "$1" >"$work/new"
  fi
  becomes "$1"
  cp "$work/heads" "$slot.wrote"
}

# What a program needs to know about a line of TOML: which key it sets, whether a table has begun, and whether the line is
# part of a """text""", where anything may look like a setting.
toml_words='
  function name(line) {
    if (!match(line, /^[ \t]*"?[A-Za-z0-9_-]+"?[ \t]*=/)) return "-"
    line = substr(line, 1, RLENGTH - 1)
    gsub(/[" \t]/, "", line)
    return line
  }
  function odd(line, quotes) { return gsub(quotes, "", line) % 2 }
  function look() {
    text = open != ""
    if (text) { if (odd($0, open)) open = "" }
    else if (odd($0, "\"\"\"")) open = "\"\"\""
    else if (odd($0, "\047\047\047")) open = "\047\047\047"
    if (!text && /^[ \t]*\[/ && !/,[ \t]*$/) table = 1
  }'

# split_toml rest|ours FILE: the text without our entries, or our entries alone. A line that we switched off is back in the
# rest, unless the person has set the same thing anew since.
split_toml() {
  known_lines
  [ -f "$2" ] || return 0
  LC_ALL=C awk -v part="$1" -v lines="$work/lines" -v mark="$mark" -v off="$off" "$toml_words"'
    function rest(line) { if (part == "rest") print line }
    function ours(line) { if (part == "ours") print line }
    # What followed our mark or our table was not ours after all.
    function leave() {
      if (at == "mark") { if (empty) rest(""); empty = 0; if (!(here in used)) rest(mark) }
      if (held != "") rest(substr(held, 2))
      at = held = ""
    }
    BEGIN { while ((getline line < lines) > 0) { wrote[line]; keys[name(line)] } }
    FNR == 1 { pass++; open = ""; table = marked = 0 }
    { look() }
    # At the top each line is ours or not by itself: a person may have changed the one before it. A key stands there only
    # once, so below our mark a line that we wrote is still that one.
    { mine = marked && !table && !text && ($0 in wrote); if (!text && $0 == mark) marked = FNR }
    # First what the person sets at the top, then the parts.
    pass == 1 {
      if (mine) used[marked]
      else if (!table && !text) chosen[name($0)]
      next
    }
    !text && $0 == mark { leave(); at = "mark"; here = FNR; next }
    at == "mark" && ($0 in wrote) { ours(mark); ours($0); empty = 0; at = /^\[/ ? "table" : ""; next }
    mine { ours($0); next }
    # Something else was chosen in the place of ours, and the mark over it says nothing any more.
    at == "mark" && !table && name($0) != "-" && (name($0) in keys) { at = "" }
    at == "table" && /^[ \t]*(#.*)?$/ { held = held "\n" $0; next }
    at == "table" && !/^[ \t]*\[/ { held = ""; ours($0); next }
    { leave() }
    # The empty line before our table is ours too.
    $0 == "" { if (empty) rest(""); empty = 1; next }
    { if (empty) rest(""); empty = 0 }
    index($0, off) == 1 { line = substr($0, length(off) + 1); if (!(name(line) in chosen)) rest(line); next }
    { rest($0) }
    END { leave(); if (empty) rest("") }
  ' "$2" "$2"
}

# yaml_file FILE PARENT <ENTRIES: these come first under PARENT of a YAML file.
yaml_file() {
  cat >"$work/wanted"
  plan_from "$1"
  grep '^[^ ]' "$work/wanted" >"$work/heads"
  split_yaml rest "$1" >"$work/rest"
  split_yaml ours "$1" | sed 's/^ *//' >"$work/ours"
  shape=$(yaml_shape "$2")
  case $shape in
    odd) cannot "$(short "$1") is written in a way this script does not edit. Add by hand:" ;;
    'taken '*) cannot "$(short "$1") already sets ${shape#taken }. Add by hand:" ;;
    *)
      if in_place; then
        cat "$1"
      elif [ "$shape" = none ]; then
        cat "$work/rest" && say "$2: $mark" && entries 2
      else
        entries "$shape" >"$work/entries"
        LC_ALL=C awk -v parent="$2:" -v entries="$work/entries" '
          { print }
          index($0, parent) == 1 { while ((getline line < entries) > 0) print line }' "$work/rest"
      fi | ends_like "$1" >"$work/new"
      becomes "$1"
      cp "$work/heads" "$slot.wrote"
      return
      ;;
  esac
  { say "$2:" && sed 's/^/  /' "$work/wanted"; } >>"$work/skip"
  return 1
}
# entries INDENT: what is wanted, with a mark over each entry.
entries() { LC_ALL=C awk -v margin="$(printf "%${1}s" '')" -v mark="$mark" '/^[^ ]/ { print margin mark } { print margin $0 }' "$work/wanted"; }

# split_yaml rest|ours FILE: the same for YAML. A parent with our mark was added by us and goes when nothing else is left
# under it.
split_yaml() {
  known_lines
  [ -f "$2" ] || return 0
  LC_ALL=C awk -v part="$1" -v lines="$work/lines" -v mark="$mark" '
    function indent() { match($0, /^ */); return RLENGTH }
    function rest(line) { if (part == "rest") print line }
    function ours(line) { if (part == "ours") print line }
    # What followed our mark or our entry was not ours after all.
    function leave() {
      if (at == "mark") rest(marked)
      if (held != "") rest(substr(held, 2))
      at = held = ""
    }
    BEGIN { while ((getline line < lines) > 0) wrote[line] }
    substr($0, indent() + 1) == mark { leave(); at = "mark"; marked = $0; edge = indent(); next }
    at == "mark" && indent() == edge && (substr($0, edge + 1) in wrote) { at = "entry"; ours(marked); ours($0); next }
    at == "entry" && /^ *(#.*)?$/ { held = held "\n" $0; next }
    at == "entry" && indent() > edge { held = ""; ours($0); next }
    { leave(); rest($0) }
    END { leave() }
  ' "$2" | LC_ALL=C awk -v ending=": $mark" '
    function added() { at = index($0, ending); return at > 1 && at + length(ending) == length($0) + 1 && /^[A-Za-z]/ }
    wait == "" && added() { wait = substr($0, 1, index($0, ":")); next }
    wait != "" && /^ *(#.*)?$/ { held = held $0 "\n"; next }
    wait != "" { if (/^ /) print wait; printf "%s", held; wait = held = "" }
    { print }
    END { printf "%s", held }
  '
}

# yaml_shape PARENT: how the rest writes it. That is `none`, the indent of the children, `taken NAME` when one of ours is
# there already, or `odd` for everything a line-by-line reader cannot be sure of.
yaml_shape() {
  LC_ALL=C awk -v parent="$1" -v heads="$work/heads" '
    function name(line) { gsub(/["\047]/, "", line); sub(/ *:.*/, "", line); return line }
    BEGIN { while ((getline line < heads) > 0) ours[name(line)] }
    /\r$/ || /^ *\t/ || /^[{["\047]/ || /^(---|\.\.\.)/ && seen { odd = 1 }
    /^ *(#.*)?$/ || /^---/ { next }
    { seen = 1 }
    $0 ~ "^" parent " *:" { if ($0 !~ "^" parent ": *(#.*)?$") odd = 1; found = under = 1; next }
    /^[^ ]/ { under = 0 }
    under {
      match($0, /^ */)
      if (!indent) indent = RLENGTH
      if (RLENGTH == indent && (name(substr($0, RLENGTH + 1)) in ours)) taken = name(substr($0, RLENGTH + 1))
    }
    END { print odd ? "odd" : taken ? "taken " taken : !found ? "none" : indent ? indent : 2 }
  ' "$work/rest"
}

# ---------------------------------------------------------------------------------------------------------------- JSON

# JSON is read and edited by the first of these that works. python3 goes last: on a Mac without developer tools it is a
# stub that opens an installer window.
find_runtime() {
  for runtime in node bun osascript python3; do
    if command -v "$runtime" >/dev/null 2>&1 && [ -n "$(json now 2>/dev/null)" ]; then return; fi
  done
  fail 'This needs one of node, bun or python3 to edit JSON. Nothing was changed.'
}

# json now
# json get FILE PATH...                      the values, one per line, empty for what is not there
# json flat FILE                             every value as `path=value`, a list of words as one of them
# json split RECORD FOLDER TOOL...           takes the record apart, see read_record, and prints whose it is
# json join RECORD HOST HERE KEY NAME FOLDER...   puts it together again from what `prepare` has left
# json edit RECORD TOOL FILE TEXT KEYFILE OLD PAIR...   prints TEXT with our values, remembers under FILE what they replaced
# json undo RECORD FILE TEXT KEYFILE         prints TEXT with the old values back
# json before RECORD FILE                    prints the whole old text of a file that is just as we have left it
#
# TEXT is where the text of FILE is, mostly FILE itself. PAIR is as in json_file. `@key` stands for the text of KEYFILE, or
# of OLD while that was the key. Nothing but our values changes: spaces, order and the rest of the file stay byte for byte.
# A value that a person has changed after us is theirs: undo leaves it, and the next edit remembers it as the one to bring
# back. An entry of ours goes with everything in it, like a table in TOML. A file in which everything is in place is not
# touched; any other change takes ours out and puts it in again, so that undo never depends on what was there before.
json() {
  case $runtime in
    node | bun)
      (cd "$tmp" && exec "$runtime" -e "$(json_js)"'
        const fs = require("fs")
        process.stdout.write(main(process.argv.slice(1), {
          exists: file => fs.existsSync(file),
          read: file => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file)),
          write: (file, text) => fs.writeFileSync(file, text),
        }))' "$@" </dev/null)
      ;;
    osascript)
      osascript -l JavaScript -e "$(json_js)"'
        ObjC.import("Foundation")
        function run(argv) {
          const out = main(argv, {
            exists: file => $.NSFileManager.defaultManager.fileExistsAtPath(file),
            read: file => {
              const text = $.NSString.stringWithContentsOfFileEncodingError(file, 4, null)
              if (text.isNil()) throw "not UTF-8"
              return text.js
            },
            write: (file, text) => $(text).writeToFileAtomicallyEncodingError(file, false, 4, null),
          })
          $.NSFileHandle.fileHandleWithStandardOutput.writeData($(out).dataUsingEncoding(4))
        }' "$@" </dev/null
      ;;
    python3) python3 -c "$(json_py)" "$@" </dev/null ;;
  esac
}

json_js() {
  cat <<'JS'
const space = c => c === " " || c === "\n" || c === "\t" || c === "\r"
const skip = (t, i) => { while (space(t[i])) i++; return i }
// Where the value that starts at i ends. The text is known to be valid JSON.
function end(t, i) {
  if (t[i] === '"') { for (i++; t[i] !== '"'; i++) if (t[i] === "\\") i++; return i + 1 }
  if (t[i] !== "{" && t[i] !== "[") { while (i < t.length && !",]}".includes(t[i]) && !space(t[i])) i++; return i }
  for (let deep = 0; ; i++) {
    if (t[i] === '"') i = end(t, i) - 1
    else if (t[i] === "{" || t[i] === "[") deep++
    else if ((t[i] === "}" || t[i] === "]") && --deep === 0) return i + 1
  }
}
// The members of the object at i. `gap` is where the space before the name starts.
function members(t, i) {
  const all = []
  for (let gap = i + 1, key = skip(t, gap); t[key] === '"'; key = skip(t, gap)) {
    const stop = end(t, key), at = skip(t, skip(t, stop) + 1)
    all.push({ name: JSON.parse(t.slice(key, stop)), gap, key, at, end: end(t, at) })
    gap = skip(t, end(t, at))
    if (t[gap] === ",") gap++
  }
  return all
}
// Follows the path as far as it goes: the member at its end, or none, and then `left` is what the object at `at` misses.
function find(t, path) {
  const steps = path.split(".")
  for (let at = skip(t, 0), depth = 0; ; depth++) {
    if (t[at] !== "{") throw "not an object"
    const all = members(t, at), m = all.filter(m => m.name === steps[depth]).pop()
    if (!m || depth === steps.length - 1) return { at, all, m, depth, left: steps.slice(depth) }
    at = m.at
  }
}
// Undefined when there is no such value, or when something on the way to it is not an object any more.
const value = (t, path) => {
  try { const { m } = find(t, path); return m && JSON.parse(t.slice(m.at, m.end)) } catch (e) { return undefined }
}
const margin = (t, i) => /^[ \t]*/.exec(t.slice(0, i).split("\n").pop())[0]
// `show` gives the text of the value for its indent and one step more, or for one line when there is no indent.
function put(t, path, show) {
  const { at, all, m, depth, left } = find(t, path), step = (/\n([ \t]+)"/.exec(t) || ["", "  "])[1]
  if (m) return t.slice(0, m.at) + (t.slice(m.gap, m.key).includes("\n") ? show(margin(t, m.key), step) : show()) + t.slice(m.end)
  // What is new goes after the last member and looks like it.
  const last = all[all.length - 1], flat = last ? !t.slice(last.gap, last.key).includes("\n") : depth > 0 && !t.trim().includes("\n")
  const gap = last ? t.slice(last.gap, last.key) : flat ? "" : "\n" + margin(t, at) + step
  const line = n => flat ? "" : "\n" + gap.split("\n").pop() + step.repeat(n)
  let head = "", tail = ""
  left.forEach((name, n) => {
    if (n) { head += "{" + line(n); tail = line(n - 1) + "}" + tail }
    head += JSON.stringify(name) + (flat && !t.includes('": ') ? ":" : ": ")
  })
  const raw = flat ? show() : show(line(left.length - 1).slice(1), step)
  if (last) return t.slice(0, last.end) + "," + gap + head + raw + tail + t.slice(last.end)
  return t.slice(0, at + 1) + gap + head + raw + tail + (flat ? "" : "\n" + margin(t, at)) + t.slice(end(t, at) - 1)
}
const laid_out = v => (indent, step) => indent === undefined ? JSON.stringify(v) : JSON.stringify(v, null, step).replace(/\n/g, "\n" + indent)
// Takes the member out, and the objects around it that are empty now and were not there before us. `gap` is the space
// that the first object which stays had in it when it was empty.
function cut(t, path, kept, gap) {
  for (let steps = path.split("."), n = steps.length; n > kept; n--) {
    const { at, all, m } = find(t, steps.slice(0, n).join(".")), i = all.indexOf(m)
    if (n < steps.length && members(t, m.at).length) break
    if (i > 0) t = t.slice(0, all[i - 1].end) + t.slice(m.end)
    else if (all.length > 1) t = t.slice(0, m.key) + t.slice(all[1].key)
    else t = t.slice(0, at + 1) + (n === kept + 1 ? gap : "") + t.slice(end(t, at) - 1)
  }
  return t
}
const object = v => v !== null && typeof v === "object" && !Array.isArray(v)
// Whether everything in `small` is in `big` too.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const within = (small, big) => object(small) ? object(big) && Object.keys(small).every(name => within(small[name], big[name])) : same(small, big)
const plain = v => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v)).replace(/[\x00-\x1f\x7f]/g, " ")

function main([op, ...a], io) {
  if (op === "now") return Date.now() + "\n"
  if (op === "get") {
    const top = JSON.parse(io.read(a[0]))
    return a.slice(1).map(path => plain(path.split(".").reduce((o, name) => object(o) ? o[name] : undefined, top)) + "\n").join("")
  }
  if (op === "flat") {
    const flat = (v, path) => object(v) ? Object.keys(v).map(name => flat(v[name], path + (path && ".") + plain(name))).join("") : path + "=" + (Array.isArray(v) ? v.map(plain).join(" ") : plain(v)) + "\n"
    return flat(JSON.parse(io.read(a[0])), "")
  }
  if (op === "split") {
    const record = io.exists(a[0]) ? JSON.parse(io.read(a[0])) : {}, lines = list => list.map(line => line + "\n").join("")
    for (const tool of a.slice(2)) {
      const all = Object.entries(record.files || {}).filter(([, f]) => f.tool === tool), at = a[1] + "/" + tool + "/", files = {}
      for (const [file, f] of all) files[file] = f
      io.write(at + "was", JSON.stringify({ files }))
      io.write(at + "files", lines(all.map(([file, f]) => f.created + "|" + file)))
      io.write(at + "wrote", lines([].concat(...all.map(([, f]) => f.wrote || []))))
    }
    return lines([record.host, record.here, record.key, record.name].map(plain))
  }
  if (op === "join") {
    const [to, host, here, key, name, ...folders] = a, files = {}
    for (const folder of folders) {
      const was = JSON.parse(io.read(folder + "/was")).files
      Object.assign(files, JSON.parse(io.read(folder + "/record")).files)
      for (let n = 1; io.exists(folder + "/" + n + ".path"); n++) {
        const at = folder + "/" + n, file = io.read(at + ".path").replace(/\n$/, "")
        if (io.exists(at + ".left")) { delete files[file]; continue }
        const f = files[file] = files[file] || was[file] || { tool: folder.split("/").pop(), created: !io.exists(file), set: [] }
        if (io.exists(at + ".wrote")) f.wrote = io.read(at + ".wrote").split("\n").filter(line => line)
        if (io.exists(at + ".before")) Object.assign(f, { before: io.read(at + ".before"), after: io.read(io.exists(at + ".new") ? at + ".new" : file) })
      }
    }
    io.write(to, JSON.stringify({ host, here, key, name, files }, null, 2) + "\n")
    return ""
  }

  const record = io.exists(a[0]) ? JSON.parse(io.read(a[0])) : { files: {} }
  if (op === "before") {
    const { before, after } = record.files[a[1]]
    if (after === undefined || io.read(a[1]) !== after) throw "changed since"
    return before
  }
  const load = file => { const t = io.exists(file) && io.read(file).trim() ? io.read(file) : "{}\n"; JSON.parse(t); return t }
  const key = file => io.exists(file) ? io.read(file).trim() : ""
  const written = (e, keyFile) => e.entry || (e.now === "@key" ? key(keyFile) : e.now)
  const ours = (t, e, keyFile) => e.entry ? object(value(t, e.path)) : value(t, e.path) === written(e, keyFile)
  const back = (t, e) => e.was === null ? cut(t, e.path, e.kept, e.gap) : put(t, e.path, () => e.was)
  const without = (t, set, keyFile) => set.reduceRight((t, e) => ours(t, e, keyFile) ? back(t, e) : t, t)
  if (op === "undo") {
    const [, file, text, keyFile] = a, f = record.files[file] || { set: [] }, t = without(load(text), f.set, keyFile)
    return f.created && !members(t, skip(t, 0)).length ? "" : t
  }

  const [, tool, file, text, keyFile, oldKeyFile, ...pairs] = a
  const f = record.files[file] = record.files[file] || { tool, created: !io.exists(file), set: [] }
  const old = load(text)
  let t = without(old, f.set, oldKeyFile)
  const wanted = pairs.map(pair => {
    const [, path, kind, now] = /^([^=+:]+)([+:]?)=([^]*)$/.exec(pair), name = now.split(":")[0]
    if (kind === ":") return { path, entry: JSON.parse(io.read(now)) }
    const had = value(t, path), lines = had === undefined || had === null ? "" : had
    const others = kind ? lines.split("\n").filter(l => l.trim() && l.split(":")[0].trim().toLowerCase() !== name) : []
    return { path, now: [...others, now].join("\n") }
  })
  const there = w => f.set.some(e => e.path === w.path && same([e.entry, e.now], [w.entry, w.now])) && within(written(w, keyFile), value(old, w.path))
  const too_much = e => ours(old, e, oldKeyFile) && !wanted.some(w => w.path === e.path)
  if (wanted.every(there) && !f.set.some(too_much)) return old
  f.set = wanted.map(w => {
    const { at, all, m, depth } = find(t, w.path)
    const e = { ...w, was: m ? t.slice(m.at, m.end) : null, kept: depth, gap: all.length ? "" : t.slice(at + 1, end(t, at) - 1) }
    t = put(t, w.path, laid_out(written(w, keyFile)))
    return e
  })
  io.write(a[0], JSON.stringify(record))
  return t
}
JS
}

# The same for a server that has python3 and neither node nor bun. tests/connect puts the same files through both.
json_py() {
  cat <<'PY'
import json, os, re, sys, time

def skip(t, i):
    while t[i:i + 1] in (" ", "\n", "\t", "\r"): i += 1
    return i

def end(t, i): return json.JSONDecoder().raw_decode(t, i)[1]

def members(t, i):
    out, gap = [], i + 1
    key = skip(t, gap)
    while t[key] == '"':
        stop = end(t, key)
        at = skip(t, skip(t, stop) + 1)
        out.append(dict(name=json.loads(t[key:stop]), gap=gap, key=key, at=at, end=end(t, at)))
        gap = skip(t, end(t, at))
        if t[gap] == ",": gap += 1
        key = skip(t, gap)
    return out

def find(t, path):
    steps, at = path.split("."), skip(t, 0)
    for depth, name in enumerate(steps):
        if t[at] != "{": raise ValueError("not an object")
        every = members(t, at)
        m = ([None] + [m for m in every if m["name"] == name])[-1]
        if not m or depth == len(steps) - 1: return at, every, m, depth, steps[depth:]
        at = m["at"]

def value(t, path):
    try: m = find(t, path)[2]
    except ValueError: return None
    return m and json.loads(t[m["at"]:m["end"]])

def quote(v): return json.dumps(v, ensure_ascii=False, separators=(",", ":"))
def margin(t, i): return re.match(r"[ \t]*", t[:i].split("\n")[-1]).group()

def put(t, path, show):
    at, every, m, depth, left = find(t, path)
    first = re.search(r'\n([ \t]+)"', t)
    step = first.group(1) if first else "  "
    if m: return t[:m["at"]] + (show(margin(t, m["key"]), step) if "\n" in t[m["gap"]:m["key"]] else show()) + t[m["end"]:]
    last = every[-1] if every else None
    flat = "\n" not in t[last["gap"]:last["key"]] if last else depth > 0 and "\n" not in t.strip()
    gap = t[last["gap"]:last["key"]] if last else "" if flat else "\n" + margin(t, at) + step
    def line(n): return "" if flat else "\n" + gap.split("\n")[-1] + step * n
    head = tail = ""
    for n, name in enumerate(left):
        if n: head, tail = head + "{" + line(n), line(n - 1) + "}" + tail
        head += quote(name) + (":" if flat and '": ' not in t else ": ")
    raw = show() if flat else show(line(len(left) - 1)[1:], step)
    if last: return t[:last["end"]] + "," + gap + head + raw + tail + t[last["end"]:]
    return t[:at + 1] + gap + head + raw + tail + ("" if flat else "\n" + margin(t, at)) + t[end(t, at) - 1:]

def laid_out(v):
    def show(indent=None, step=None):
        if indent is None: return quote(v)
        return json.dumps(v, ensure_ascii=False, indent=step).replace("\n", "\n" + indent)
    return show

def cut(t, path, kept, gap):
    steps = path.split(".")
    for n in range(len(steps), kept, -1):
        at, every, m, depth, left = find(t, ".".join(steps[:n]))
        if n < len(steps) and members(t, m["at"]): break
        i = every.index(m)
        if i: t = t[:every[i - 1]["end"]] + t[m["end"]:]
        elif len(every) > 1: t = t[:m["key"]] + t[every[1]["key"]:]
        else: t = t[:at + 1] + (gap if n == kept + 1 else "") + t[end(t, at) - 1:]
    return t

def within(small, big):
    if not isinstance(small, dict): return small == big and type(small) == type(big)
    return isinstance(big, dict) and all(name in big and within(small[name], big[name]) for name in small)

def plain(v): return re.sub(r"[\x00-\x1f\x7f]", " ", "" if v is None else v if isinstance(v, str) else json.dumps(v))

def flat(v, path):
    if isinstance(v, dict): return "".join(flat(v[name], path + (path and ".") + plain(name)) for name in v)
    return path + "=" + (" ".join(map(plain, v)) if isinstance(v, list) else plain(v)) + "\n"

def read(file):
    with open(file, encoding="utf-8", newline="") as f: return f.read()

def write(file, text):
    with open(file, "w", encoding="utf-8", newline="") as f: f.write(text)

def load(file):
    def refuse(word): raise ValueError(word)
    t = read(file) if os.path.exists(file) else ""
    if not t.strip(): return "{}\n"
    json.loads(t, parse_constant=refuse)
    return t

def known(record): return json.loads(read(record)) if os.path.exists(record) else dict(files={})
def key(file): return read(file).strip() if os.path.exists(file) else ""
def written(e, key_file): return e["entry"] if "entry" in e else key(key_file) if e["now"] == "@key" else e["now"]
def ours(t, e, key_file): return isinstance(value(t, e["path"]), dict) if "entry" in e else value(t, e["path"]) == written(e, key_file)
def back(t, e): return cut(t, e["path"], e["kept"], e["gap"]) if e["was"] is None else put(t, e["path"], lambda *_: e["was"])
def without(t, every, key_file):
    for e in reversed(every):
        if ours(t, e, key_file): t = back(t, e)
    return t
def lines(every): return "".join(line + "\n" for line in every)

def split(record, to, *tools):
    r = known(record)
    for tool in tools:
        at, files = "%s/%s/" % (to, tool), {file: f for file, f in r["files"].items() if f["tool"] == tool}
        write(at + "was", quote(dict(files=files)))
        write(at + "files", lines("%s|%s" % (str(f["created"]).lower(), file) for file, f in files.items()))
        write(at + "wrote", lines(line for f in files.values() for line in f.get("wrote", [])))
    return lines(plain(r.get(name)) for name in ("host", "here", "key", "name"))

def join(to, host, here, key_name, name, *folders):
    files = {}
    for folder in folders:
        was = json.loads(read(folder + "/was"))["files"]
        files.update(json.loads(read(folder + "/record"))["files"])
        n = 1
        while os.path.exists("%s/%d.path" % (folder, n)):
            at, n = "%s/%d" % (folder, n), n + 1
            file = re.sub(r"\n$", "", read(at + ".path"))
            if os.path.exists(at + ".left"):
                files.pop(file, None)
                continue
            f = files.setdefault(file, was.get(file) or dict(tool=folder.split("/")[-1], created=not os.path.exists(file), set=[]))
            if os.path.exists(at + ".wrote"): f["wrote"] = [line for line in read(at + ".wrote").split("\n") if line]
            if os.path.exists(at + ".before"): f.update(before=read(at + ".before"), after=read(at + ".new" if os.path.exists(at + ".new") else file))
    write(to, json.dumps(dict(host=host, here=here, key=key_name, name=name, files=files), ensure_ascii=False, indent=2) + "\n")
    return ""

def edit(record_file, tool, file, text, key_file, old_key_file, *pairs):
    record = known(record_file)
    f = record["files"].setdefault(file, dict(tool=tool, created=not os.path.exists(file), set=[]))
    old, wanted = load(text), []
    t = without(old, f["set"], old_key_file)
    for pair in pairs:
        path, kind, now = re.match(r"([^=+:]+)([+:]?)=(.*)$", pair, re.S).groups()
        if kind == ":":
            wanted.append(dict(path=path, entry=json.loads(read(now))))
            continue
        name = now.split(":")[0]
        had = value(t, path) if kind else None
        others = [l for l in ("" if had is None else had).split("\n") if l.strip() and l.split(":")[0].strip().lower() != name] if kind else []
        wanted.append(dict(path=path, now="\n".join(others + [now])))
    def there(w):
        same = any(all(quote(e.get(part)) == quote(w.get(part)) for part in ("path", "now", "entry")) for e in f["set"])
        return same and within(written(w, key_file), value(old, w["path"]))
    def too_much(e): return ours(old, e, old_key_file) and all(w["path"] != e["path"] for w in wanted)
    if all(map(there, wanted)) and not any(map(too_much, f["set"])): return old
    f["set"] = []
    for w in wanted:
        at, every, m, depth, left = find(t, w["path"])
        f["set"].append(dict(w, was=t[m["at"]:m["end"]] if m else None, kept=depth, gap="" if every else t[at + 1:end(t, at) - 1]))
        t = put(t, w["path"], laid_out(written(w, key_file)))
    write(record_file, quote(record))
    return t

def main(op, *a):
    if op == "now": return "%d\n" % (time.time() * 1000)
    if op == "flat": return flat(json.loads(read(a[0])), "")
    if op == "split": return split(*a)
    if op == "join": return join(*a)
    if op == "edit": return edit(*a)
    if op == "get":
        top, out = json.loads(read(a[0])), []
        for path in a[1:]:
            v = top
            for name in path.split("."): v = v.get(name) if isinstance(v, dict) else None
            out.append(plain(v))
        return lines(out)
    f = known(a[0])["files"].get(a[1], dict(set=[], created=False))
    if op == "before":
        if read(a[1]) != f["after"]: raise ValueError("changed since")
        return f["before"]
    t = without(load(a[2]), f["set"], a[3])
    return "" if f["created"] and not members(t, skip(t, 0)) else t

sys.stdout.buffer.write(main(*sys.argv[1:]).encode())
PY
}

main "$@"
