# Connects the programs on this computer to an Intersection gateway: the twin of connect.sh for Windows PowerShell 5.1 and
# PowerShell 7. The gateway serves this text with its address, its name, a code and the mode filled in, and with every file
# of programs/ where the comment below stands. Functions with the same
# name do the same in both scripts, and tests/connect puts both through the same cases.
#
# `irm ADDRESS | iex` may run this in the window of a person. So all of it is one block: its names stay inside, nothing here
# ends the window, and a download that breaks off has no end of the block and does nothing.
& {
Set-StrictMode -Off
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$OFS = ' '

# {programs}

function main {
  $run.host = '{host}'
  $run.here = '{name}'
  $run.code = '{code}'
  $run.mode = '{mode}'
  if ($run.mode -ceq 'project') { $run.project = $run.code; $run.code = '' }
  $run.again = "$($run.host)/connect$(if ($run.code) { "/$($run.code)" }).ps1"
  $run.undo = "$($run.host)/connect/undo.ps1"
  # Ctrl-C can come between any two steps, in `leave` too. What a `finally` does after that gets to its end.
  try {
    try {
      foreach ($word in $args) {
        if ('--yes', '-yes' -ccontains $word) { $run.yes = $true }
        elseif ($known -ccontains $word) { $run.named += $word }
        else { fail "Unknown word: $word. The programs are: $known" }
      }
      set_out
      & $run.mode
    }
    catch { if ($_.Exception -ne $run.over) { throw } }
    leave
  }
  finally { leave }
  $global:LASTEXITCODE = $run.exit
  # Without a person in front of it this is part of something bigger, and that has to hear of it.
  if ($run.exit -and -not $run.terminal) { exit $run.exit }
}

# What this run knows. One table, because a variable that a function sets is gone when it ends.
$run = @{ yes = $false; named = @(); exit = 0; terminal = $false; applied = $false; rest = @(); children = @(); over = [OperationCanceledException]::new() }
# By program: `version`, `ways` that are possible, `how` and `on` as chosen, and what `prepare` has found.
$state = @{}
$newline = [char]10
$utf8 = [Text.UTF8Encoding]::new($false, $true)
$invariant = [Globalization.CultureInfo]::InvariantCulture

function set_out {
  $run.windows = [IO.Path]::DirectorySeparatorChar -eq '\'
  $run.home = if ($run.windows) { $env:USERPROFILE } else { $env:HOME }
  $run.system = if ($run.windows) { 'windows' } else { (uname -s).ToLowerInvariant() }
  $run.computer = $(if ($run.windows) { $env:COMPUTERNAME } else { uname -n }) -creplace '\..*' -creplace '[^0-9A-Za-z_-]', '-'
  $run.store = native "$($run.home)/.config/intersection"
  $run.key_file = native "$($run.store)/key"
  $run.record_file = native "$($run.store)/changes.json"
  $run.check = native "$($run.store)/check"
  $quiet = [Environment]::GetCommandLineArgs() -match '^[-/]noni'
  $run.terminal = [Environment]::UserInteractive -and -not $quiet -and ($Host.Name -like '*ISE*' -or -not [Console]::IsInputRedirected)
  # Arrows need a window that can be written over. Everywhere else the person types a line.
  $run.keys = $run.terminal -and $Host.Name -ceq 'ConsoleHost' -and $Host.UI.SupportsVirtualTerminal -and -not [Console]::IsOutputRedirected -and $env:TERM -cne 'dumb'
  Add-Type -AssemblyName System.Net.Http
  $run.client = [Net.Http.HttpClient]::new()
  $run.client.Timeout = [TimeSpan]::FromSeconds(20)
  foreach ($tool in $known) { $state[$tool] = @{ files = @{}; wrote = @(); slots = @() } }
}

# ------------------------------------------------------------------------------------------------- talking to the person

function say { Write-Host ($args -join ' ') }

# finish CODE: the way out from any depth.
function finish([int]$code) { $run.exit = $code; throw $run.over }
function fail([string]$text) { say $text; finish 1 }
function unchanged { say 'Nothing was changed.'; finish 0 }

# Whatever the way out is, nothing of ours goes on, what was being written is written whole, and nothing is left among the
# temporary files. After Ctrl-C the settings are most likely in place: they are written in a moment and tried for much longer.
function leave {
  foreach ($child in $run.children) { stop_child $child }
  if ($run.rest) { try { write_all $run.rest $run.applied } catch { } }
  remove_folder $run.folder $true
  remove_folder $run.check
  remove_folder $run.store
  if ($run.client) { $run.client.Dispose() }
  if ($run.applied -and $run.mode -ceq 'connect') { [Console]::WriteLine("`n`nStopped. The new settings stay. Undo:  $(line_for $run.undo)") }
  $run.applied = $false
}
# remove_folder PATH [WHOLE]: when it is empty, or with all that is in it. A program that was just stopped can still be there.
function remove_folder([string]$path, [bool]$whole) {
  for ($i = 0; $i -lt 20 -and [IO.Directory]::Exists($path) -and ($whole -or -not [IO.Directory]::GetFileSystemEntries($path)); $i++) {
    try { [IO.Directory]::Delete($path, $whole) } catch { Start-Sleep -Milliseconds 50 }
  }
}

# confirm QUESTION DEFAULT: true for yes.
function confirm([string]$question, [string]$default) {
  if ($run.yes) { return $true }
  while ($true) {
    $answer = read_line $question
    if ($null -eq $answer) { return $false }
    if (-not $answer) { $answer = $default }
    if ($answer -match '^(y|yes)$') { return $true }
    if ($answer -match '^(n|no)$') { return $false }
    if ($answer -match '^d$' -and $question.EndsWith('for details]')) { details }
  }
}
function read_line([string]$question) {
  Write-Host -NoNewline "$question "
  # A Ctrl-C that comes while `Read-Host` begins is lost, so it begins when there is something to read.
  if ($Host.Name -ceq 'ConsoleHost') { wait_for_key }
  Read-Host
}
function wait_for_key { while (-not [Console]::KeyAvailable) { Start-Sleep -Milliseconds 15 } }

# can_ask LINE: without a terminal nobody can agree, so the person gets the line that agrees by itself.
function can_ask([string]$line) { if (-not ($run.yes -or $run.terminal)) { fail "Nothing was changed. To apply: $line" } }
# line_for ADDRESS [WORDS]: the line that a person types. It starts PowerShell itself, so it works in every window. `iex` takes
# no words, so a line that has some is another one.
function line_for([string]$address, [string[]]$words) {
  if ($words) { "powershell -c `"& ([scriptblock]::Create((irm $address))) $words`"" } else { "powershell -c `"irm $address | iex`"" }
}

function native([string]$path) { if ($run.windows) { $path.Replace('/', '\') } else { $path } }
function short([string]$path) { if ($path.StartsWith($run.home + [IO.Path]::DirectorySeparatorChar, 'Ordinal')) { '~' + $path.Substring($run.home.Length) } else { $path } }

# `one, two and three`
function listed([string[]]$names) { if ($names.Count -lt 2) { "$names" } else { ($names[0..($names.Count - 2)] -join ', ') + ' and ' + $names[-1] } }
# Their names for people.
function titles([string[]]$tools) { listed @(foreach ($tool in $tools) { . use $tool; $title }) }

# ---------------------------------------------------------------------------------------------------------- the gateway

# call METHOD PATH [BODY] [KEY] [GATEWAY]: the answer goes to $run.answer, its number to $run.status, and that is 0 without an
# answer.
function call([string]$method, [string]$path, [string]$body, [string]$key, [string]$gateway = $run.host) {
  $run.status = 0
  $run.answer = $null
  $request = [Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::new($method), "$gateway$path")
  $request.Headers.ExpectContinue = $false
  if ($key) { [void]$request.Headers.TryAddWithoutValidation('Authorization', "Bearer $key") }
  if ($body) { $request.Content = [Net.Http.StringContent]::new($body, $utf8, 'application/json') }
  try {
    $answer = awaited $run.client.SendAsync($request)
    $text = awaited $answer.Content.ReadAsStringAsync()
    $run.status = [int]$answer.StatusCode
    if ($text) { $run.answer = from_json $text }
  } catch { }
}
# Ctrl-C is heard only between two steps of PowerShell, so nothing here waits for long in one.
function awaited($task) {
  while (-not $task.IsCompleted) { Start-Sleep -Milliseconds 15 }
  $task.GetAwaiter().GetResult()
}

# Ends the run with the gateway's own words, or says that it is silent.
function refused {
  $message = at $run.answer 'error', 'message'
  fail "$(if ($message) { $message } else { "$($run.host) does not answer." }) Nothing was changed."
}
function expired { fail "This line has expired or was already used. Make a new one: $($run.host) → Keys → your key → Connect." }
function no_key([string]$why) { fail "$why Get a line for it: $($run.host) → Keys → your key → Connect." }

# Everything the gateway says about the key and about what was chosen for it.
function read_access {
  if ($run.answer -isnot [Collections.IDictionary]) { refused }
  $run.access = $run.answer
  $run.key_name = told 'key'
}

# at VALUE STEPS: what stands there, or null.
function at($value, [string[]]$steps) {
  foreach ($step in $steps) {
    if ($value -isnot [Collections.IDictionary]) { return $null }
    $value = $value[$step]
  }
  , $value
}
# A value as one line of text, empty for null.
function plain($value) {
  $text = if ($value -is [string]) { $value } elseif ($value -is [Collections.IList]) { @(foreach ($one in $value) { plain $one }) -join ' ' } elseif ($null -ne $value) { to_json $value }
  "$text" -creplace '[\x00-\x1f\x7f]', ' '
}
# told STEPS: that value of the gateway as text.
function told { plain (at $run.access $args) }

# ------------------------------------------------------------------------------------------------------------- connect

function connect {
  read_record
  $current = ''
  $key = if ([IO.File]::Exists($run.key_file)) { (read_text $run.key_file).Trim() }
  if ($key -and $run.old.host -cne $run.host) {
    if (-not $run.code) { no_key "This computer is connected to $($run.old.here), not to $($run.here)." }
    $current = "`"$($run.old.key)`" of $($run.old.here)"
  } elseif ($key) {
    call GET /connect/self '' $key
    if ($run.status -eq 200) { read_access; $current = "`"$($run.key_name)`"" }
    elseif ($run.status -ne 401) { refused }
    elseif (-not $run.code) { no_key 'The key of this computer was disconnected.' }
  } elseif (-not $run.code) {
    no_key 'This computer has no key yet.'
  }
  if ($run.code) {
    call GET "/connect/$($run.code)/key"
    if ($run.status -eq 410) { expired } elseif ($run.status -ne 200) { refused }
    read_access
    # The real key does not exist until the line is spent, so the plan is made with a stand-in.
    $run.key = 'sk-ix-…'
  } else {
    $run.key = $key
  }
  $run.old_key = $key

  if ($current -ceq "`"$($run.key_name)`"") {
    say "$($run.here): key `"$($run.key_name)`", connected already"
  } else {
    say "$($run.here): key `"$($run.key_name)`""
    switch_key $current
  }
  say
  look
  choose
  apply
  try_all
}

# Another key was here before, of this gateway or of another one.
function switch_key([string]$current) {
  if (-not $current) { return }
  $new = "`"$($run.key_name)`"$(if ($run.old.host -cne $run.host) { " of $($run.here)" })"
  say
  if ($run.terminal -and -not $run.yes) {
    if (-not (confirm "This computer uses key $current. Switch to $new`? [y/N]" n)) { unchanged }
  } else {
    say "This computer uses key $current. The new one is $new."
  }
}

# What this computer is connected to. A key is only ever shown to the gateway that gave it, so its address is kept beside
# it. Every program learns what we have done to it so far: `files`, the part of the record, by their paths, and `wrote`,
# our lines in them that a mark of ours stands over.
function read_record {
  $record = $null
  try { if ([IO.File]::Exists($run.record_file)) { $record = from_json (read_text $run.record_file) } }
  catch { fail "Cannot read $(short $run.record_file). Nothing was changed." }
  $run.old = @{ host = $run.host; here = $run.here; key = plain (at $record key); name = plain (at $record name) }
  foreach ($name in 'host', 'here') { $value = plain (at $record $name); if ($value) { $run.old[$name] = $value } }
  $files = at $record files
  foreach ($tool in $known) { $state[$tool].files = dictionary; $state[$tool].wrote = @() }
  foreach ($file in names $files) {
    $work = $state[[string]$files[$file]['tool']]
    if (-not $work) { continue }
    $work.files[$file] = $files[$file]
    $work.wrote += @($files[$file]['wrote'] | Where-Object { $_ })
  }
}
function set_up_before([string]$tool) { $state[$tool].files.Count -gt 0 }

# Finds the programs, and what each of them can do. They are asked at the same time: some need a second to start.
function look {
  foreach ($tool in $known) {
    . use $tool
    $path = where_is $command
    $work.asked = if ($path) { start_child $path '--version' }
  }
  $run.installed = @(foreach ($tool in $known) {
    . use $tool
    if (-not $work.asked) { continue }
    $work.version = version
    if ($work.version) { inspect; $tool }
  })
  $missing = @($known | Where-Object { $run.installed -cnotcontains $_ })
  if (-not $run.installed) { nothing_found }
  foreach ($tool in $run.named) { if ($missing -ccontains $tool) { fail "$(titles $tool) is not installed here. Nothing was changed." } }
  $run.missing = if ($missing) { "      Not installed: $(titles $missing)" }
  name_ourselves
  $run.notes = @(foreach ($tool in $run.installed) { first_choice $tool })
}

function nothing_found {
  $left = [math]::Floor([int]"0$(told seconds_left)" / 60)
  $left = if ($left -eq 1) { ' The line works for 1 more minute.' } elseif ($left) { " The line works for $left more minutes." }
  fail "Found none of these programs: $(titles $known). Nothing was changed.$left"
}

# How the programs call this gateway: one name in all of them. Where somebody else's provider has it already, it is ours,
# the same for everybody.
function name_ourselves {
  foreach ($name in (told name), 'intersection') {
    $run.as = $name
    $free = $true
    foreach ($tool in $run.installed) {
      . use $tool
      if ((taken $name) -and -not (by_hand)) { $free = $false }
    }
    if ($free) { return }
  }
}

# ------------------------------------------------------------------------------------------------------------ the choice

# What the gateway keeps for this key and this computer. Programs named on the line go before that, and the others stay as
# they are. Says what this version cannot do, and why a program has no model.
function first_choice([string]$tool) {
  . use $tool
  $work.ways = @(ways_here)
  if (-not $work.ways) { return }
  $wanted = told programs $tool how
  $how = $work.how = if ($work.ways -ccontains $wanted) { $wanted } else { $work.ways[0] }
  $old = too_old $wanted
  if ($old) { $old } else { notes }
  if (-not (possible)) { "${title}: $(told programs $tool why)" }
  elseif (-not $run.named) { $work.on = (told programs $tool on) -ceq 'true' }
  else { $work.on = $run.named -ccontains $tool -or (set_up_before $tool) }
}

# Whether this version can be set up at all, and whether the key has a model for it: one that was made for it, or one that
# somebody has chosen for it.
function possible {
  if (-not $work.ways) { return $false }
  $said = told programs $tool state
  $said -ceq 'ready' -or ($said -ceq 'needs_model' -and (told programs $tool model))
}

# The ways of a program, each with the version that it takes and what it means.
function all_ways { foreach ($line in $ways.Split($newline)) { $way, $least, $words = $line -split ' +', 3; @{ way = $way; least = $least; words = $words } } }
# Those that this version can be set up in and this key has something for. Null in the place of a way is the gateway's no.
function ways_here {
  if ($unix_only) { return }
  $said = at $run.access programs, $tool
  foreach ($one in all_ways) {
    $no = $said -and $said.Contains($one.way) -and $null -eq $said[$one.way]
    if (-not $no -and -not (older $work.version $one.least)) { $one.way }
  }
}
# too_old WAY: one line about what this version cannot do yet.
function too_old([string]$wanted) {
  foreach ($one in all_ways) {
    if ($one.way -ceq $wanted -and (older $work.version $one.least)) { "$title $($work.version) is too old for `"$(meaning $one.words)`". That takes $($one.least)." }
  }
}
# older A B: whether version A comes before version B.
function older([string]$a, [string]$b) {
  $first, $second = foreach ($version in $a, $b) { , @(foreach ($part in $version.Split('.')) { [long]"0$part" }) }
  for ($i = 0; $i -lt [math]::Max($first.Count, $second.Count); $i++) { if ([long]$first[$i] -ne [long]$second[$i]) { return [long]$first[$i] -lt [long]$second[$i] } }
  $false
}
# The names in a sentence about a way.
function meaning([string]$words) { $words.Replace('{as}', $run.as).Replace('{providers}', (listed @(foreach ($id in -split (given providers)) { "$id/…" }))) }

# What a program does as it is chosen now. The words are the same as in the console.
function sentence {
  $reason = if ($unix_only) { 'Cannot be set up on Windows yet' }
  elseif (-not $work.ways) { "Needs version $(@(all_ways)[0].least) or newer" }
  elseif (-not (possible)) { 'Needs a model, see above' }
  if ($reason) { return "$reason$(if (set_up_before $tool) { '. Goes back to how it was' })" }
  if ($work.skip) { return 'Has to be set up by hand, see above' }
  if ($work.on -and $work.hand) { return 'Is set up by hand already' }
  if (-not $work.on) { return $(if (set_up_before $tool) { 'Goes back to how it was' } else { 'Stays as it is' }) }
  $model = given model
  "$(meaning (all_ways | Where-Object { $_.way -ceq $how }).words)$(if ($model) { ", starts with $($model.Split('/')[-1])" })"
}

# Whether the person can switch this program.
function is_open { (possible) -and -not $work.skip }

# rows [CURSOR]: the list, one program on a line.
function rows([int]$cursor) {
  $number = 0
  foreach ($tool in $run.installed) {
    . use $tool
    $how = $work.how
    $number++
    $box = if (-not (is_open)) { '[-]' } elseif ($work.on) { '[x]' } else { '[ ]' }
    '{0} {1} {2,-21} {3}' -f $(if ($number -eq $cursor) { '>' } else { ' ' }), $box, "$title $($work.version)", (sentence)
  }
  if ($run.missing) { $run.missing }
}

# Shows the list until the person goes on. Where nobody can answer, the choice of the gateway holds.
function choose {
  if ($run.notes) { $run.notes | ForEach-Object { say $_ }; say }
  if ($run.yes -or -not $run.terminal) {
    settle
    show_skipped
    rows | ForEach-Object { say $_ }
    say
    can_ask (line_for $run.again (@('--yes') + ($run.installed | Where-Object { $state[$_].on })))
    return
  }
  say 'Which programs should use it?'
  say
  $run.at = 1
  $run.drawn = 0
  $run.typed = @()
  $total = $run.installed.Count
  while ($true) {
    draw
    # The person reads the list now, and some programs take a second to say what they have.
    if (-not $planned) { settle; $planned = $true }
    $key = next_key
    if ($key -match '^h?[1-9][0-9]?$' -and [int]$key.TrimStart('h') -le $total) {
      $run.at = [int]$key.TrimStart('h')
      if ($key[0] -ceq 'h') { next_way } else { switch_program }
    }
    switch -CaseSensitive ($key) {
      'up' { $run.at = if ($run.at -gt 1) { $run.at - 1 } else { $total } }
      'down' { $run.at = if ($run.at -lt $total) { $run.at + 1 } else { 1 } }
      ' ' { switch_program }
      'right' { next_way }
      'd' { if (plan_is_ready) { $run.drawn = 0; details } }
      'q' { say; unchanged }
    }
    if ($key -ceq 'enter' -and (plan_is_ready)) { break }
  }
  if ($run.keys) { $run.at = 0; draw }
  say
}

function switch_program {
  . use $run.installed[$run.at - 1]
  if (is_open) { $work.on = -not $work.on }
}
function next_way {
  . use $run.installed[$run.at - 1]
  if ((is_open) -and $work.on) { $work.how = $work.ways[([array]::IndexOf($work.ways, $work.how) + 1) % $work.ways.Count] }
}

# Makes the plan. False when a program has turned out to be one that this script cannot set up: the person learns why and
# sees the list again.
function plan_is_ready {
  settle
  if (-not ($run.installed | Where-Object { $state[$_].skip -and -not $state[$_].shown })) { return $true }
  $run.drawn = 0
  say
  show_skipped
  $false
}
# A program that cannot be set up: the reason, and what to add by hand.
function show_skipped {
  foreach ($tool in $run.installed) {
    . use $tool
    if (-not $work.skip) { continue }
    $work.shown = $true
    say "${title}: $($work.skip)"
    say
  }
}

# draw: the list in the place of the one that is there, cut to the window so that every row is one line.
function draw {
  if (-not $run.keys) {
    if ($run.typed) { return }
    $number = 0
    foreach ($line in rows) { say $(if ($line -cmatch '^. \[') { "$((++$number))$($line.Substring(1))" } else { $line }) }
    say
    return
  }
  $lines = @(rows $run.at)
  if ($run.at) { $lines += '', 'up/down move   space on or off   right how   d what changes   enter go on   q leave' }
  $escape = [char]27
  $columns = $Host.UI.RawUI.WindowSize.Width
  $back = if ($run.drawn) { "$escape[$($run.drawn)A`r$escape[J" }
  Write-Host ($back + (($lines | ForEach-Object { fit $_ $columns }) -join $newline))
  $run.drawn = $lines.Count
}

# fit LINE COLUMNS: cuts a line that would not fit. Chinese, Japanese, Korean and emoji take two columns. The last column
# stays empty: after a sign in it Windows is on the next line already, and the list would be one line longer than we think.
function fit([string]$line, [int]$columns) {
  $used = $whole = 0
  for ($i = 0; $i -lt $line.Length; $i++) {
    $used += if ([char]::IsLowSurrogate($line[$i])) { 0 } elseif ([int]$line[$i] -ge 0x3000) { 2 } else { 1 }
    if ($used -gt $columns - 1) { return $line.Substring(0, $whole) + '…' }
    if ($used -lt $columns - 1) { $whole = $i + 1 }
  }
  $line
}

# next_key: waits for what is pressed: up, down, right, enter, or the sign itself.
function next_key {
  if (-not $run.keys) { return next_word }
  wait_for_key
  $pressed = [Console]::ReadKey($true)
  switch ($pressed.Key) {
    'UpArrow' { 'up' }
    'DownArrow' { 'down' }
    'RightArrow' { 'right' }
    'Enter' { 'enter' }
    default { [string]$pressed.KeyChar }
  }
}
# The same from a typed line: `2` switches the second program, `h2` changes how it is used.
function next_word {
  if (-not $run.typed) {
    $line = read_line 'Numbers to switch, h and a number for how, d for what changes, q to leave, or Enter to go on:'
    if ($null -eq $line) { return 'q' }
    if (-not $line.Trim()) { return 'enter' }
    say
    $run.typed = @(-split $line)
  }
  $word, $run.typed = $run.typed
  $run.typed = @($run.typed | Where-Object { $_ })
  $word
}

# The lines that go and come, file by file.
function details {
  $changes = @(changes)
  if (-not $changes) { say; say 'Nothing changes.' }
  foreach ($slot in $changes) {
    say
    say (short $slot.path)
    foreach ($line in difference (lines_of (text_of $slot.path)) (lines_of $slot.text)) { say "  $(mask $line)" }
  }
  say
}

# difference OLD NEW: the lines that go, `- LINE`, and those that come, `+ LINE`, by the shortest way from one to the other
# (Myers). `$far` has the furthest line of OLD for each diagonal, `$trace` what it was before each step.
function difference([string[]]$old, [string[]]$new) {
  $a = $old.Count
  $b = $new.Count
  $middle = $a + $b + 1
  $far = [int[]]::new(2 * $middle + 1)
  $trace = [Collections.Generic.List[int[]]]::new()
  for ($step = 0; ; $step++) {
    $trace.Add([int[]]$far.Clone())
    for ($k = -$step; $k -le $step; $k += 2) {
      $down = $k -eq -$step -or ($k -ne $step -and $far[$middle + $k - 1] -lt $far[$middle + $k + 1])
      $x = if ($down) { $far[$middle + $k + 1] } else { $far[$middle + $k - 1] + 1 }
      while ($x -lt $a -and $x - $k -lt $b -and $old[$x] -ceq $new[$x - $k]) { $x++ }
      $far[$middle + $k] = $x
      if ($x -ge $a -and $x - $k -ge $b) { break }
    }
    if ($x -ge $a -and $x - $k -ge $b) { break }
  }
  $script = [Collections.Generic.List[string]]::new()
  $x = $a
  $y = $b
  for (; $step -gt 0; $step--) {
    $far = $trace[$step]
    $k = $x - $y
    $down = $k -eq -$step -or ($k -ne $step -and $far[$middle + $k - 1] -lt $far[$middle + $k + 1])
    $x = if ($down) { $far[$middle + $k + 1] } else { $far[$middle + $k - 1] }
    $y = $x - $(if ($down) { $k + 1 } else { $k - 1 })
    $script.Add($(if ($down) { "+ $($new[$y])" } else { "- $($old[$x])" }))
  }
  $script.Reverse()
  $script
}

# No secret is shown whole, neither ours nor the one that was there before.
function mask([string]$line) { if ($line.Contains('…')) { $line } else { $line -creplace '((TOKEN|apiKey)" *: *")(sk-[a-z]+-)?[^"{]*([^"{]{4}")', '$1$3…$4' } }

# ------------------------------------------------------------------------------------------------------------- the plan

# prepare TOOL WAY: what its files have to look like, in `slots`, in the order in which the program names them:
#   path      the file
#   text      its new text, null when the file goes
#   from      the text it was made from, null when there was no file
#   changes   whether that is another text than the one that is there
#   wrote     our lines in it that a mark stands over, for the record
#   left      nothing of ours is in it any more
# `record` is the part of the record for files whose old values we keep. WAY is `off` when nothing of ours is to be there.
# Where it is not safe to change a file, `skip` says why and what to add by hand, and nothing of this program changes.
function prepare([string]$tool, [string]$how) {
  . use $tool
  $work.slots = @()
  $work.skip = ''
  $work.shown = $work.hand = $false
  $work.record = copy_of $work.files
  if ($how -cne 'off') {
    if (-not (set_up_before $tool) -and (by_hand)) { $work.hand = $true } else { compose }
  }
  if (-not $work.skip) {
    # What we wrote for another choice, or for a program that is off now, goes.
    foreach ($path in names $work.files) {
      if ($work.slots | Where-Object { $_.path -ceq $path }) { continue }
      try { $now = text_of $path; $text = if ($null -ne $now) { take_out $path } } catch { cannot "$(short $path) cannot be read any more. Mend it and run this line again."; break }
      becomes $path $(if (-not "$text".Trim() -and $work.files[$path]['created']) { $null } else { $text }) $now
      $work.slots[-1].left = $true
    }
  }
  if ($work.skip) {
    $work.slots = @()
    $work.record = copy_of $work.files
  }
}

# becomes FILE TEXT NOW: its new text, or null when it is to go, and the one that this was made from.
function becomes([string]$path, $text, $now) {
  $work.slots += @{ path = $path; text = $text; from = $now; changes = -not (same_text $text $now) }
}
# To `Equals` null and an empty text are the same, and here one of them is no file at all.
function same_text($one, $other) { ($null -eq $one) -eq ($null -eq $other) -and [string]::Equals($one, $other) }

# Prepares every program whose choice is another one than the last time.
function settle {
  foreach ($tool in $run.installed) {
    $wanted = if ($state[$tool].on) { $state[$tool].how } else { 'off' }
    if ($wanted -ceq $state[$tool].for) { continue }
    $state[$tool].for = $wanted
    prepare $tool $wanted
  }
}

# Every file that changes.
function changes { foreach ($tool in $known) { foreach ($slot in $state[$tool].slots) { if ($slot.changes) { $slot } } } }

# --------------------------------------------------------------------------------------------------------------- writing

# Spends the line, keeps copies and writes. Whatever fails, the computer ends up as it was.
function apply {
  $run.chosen = @($run.installed | Where-Object { $state[$_].on -and -not $state[$_].skip })
  if (-not ($run.installed | Where-Object { $state[$_].on })) {
    if (-not (changes)) { say 'No program is chosen. Nothing was changed.'; finish 0 }
    # Settings that go back need no new key, so the line stays good and the old key stays in its place.
    $run.code = ''
    $run.host = $run.old.host
    $run.here = $run.old.here
    $run.key_name = $run.old.key
    $run.as = $run.old.name
    $run.key = $run.old_key
  }
  if ($run.code) {
    as_planned
    call POST "/connect/$($run.code)/claim" "{`"name`":`"$($run.computer)`",`"system`":`"$($run.system)`"}"
    if ($run.status -eq 410) { expired }
    $secret = plain (at $run.answer secret)
    if ($run.status -ne 200 -or $secret -cnotlike 'sk-*') { refused }
    $run.key = $secret
    $run.claimed = $true
    # Only a file with the key itself in it looks different now.
    foreach ($tool in $run.installed) { if ($state[$tool].slots | Where-Object { $_.private }) { $state[$tool].for = '' } }
    settle
  }
  $run.nothing_new = -not $run.code -and -not (changes)
  $record = new_record
  as_planned
  write_all @(copies; @{ path = $run.key_file; text = "$($run.key)`n" }, @{ path = $run.record_file; text = $record }; changes) $true
}

# Ends the run when a file is not the one any more that its plan was made from: somebody has changed it since, and what we
# would write knows nothing of that.
function as_planned {
  foreach ($slot in changes) {
    try { if (same_text $slot.from (text_of $slot.path)) { continue } } catch { }
    if ($run.claimed) { call DELETE /connect/self '' $run.key }
    fail "$(short $slot.path) was changed in the meantime, so nothing was written. $(if ($run.claimed) { "Make a new line: $($run.host) → Keys → your key → Connect." } else { 'Run this line again.' })"
  }
}

# The record as it is after all this.
function new_record {
  $files = dictionary
  foreach ($tool in $known) {
    $work = $state[$tool]
    $record = if ($work.record) { $work.record } else { $work.files }
    foreach ($path in names $record) { $files[$path] = $record[$path] }
    foreach ($slot in $work.slots) {
      if ($slot.left) { $files.Remove($slot.path); continue }
      if (-not $files.Contains($slot.path)) { $files[$slot.path] = new_entry $tool $slot.path }
      $entry = $files[$slot.path]
      if ($slot.wrote) { $entry['wrote'] = $slot.wrote }
      if ($null -ne $slot.before) { $entry['before'] = $slot.before; $entry['after'] = $slot.text }
    }
  }
  "$(to_json (dictionary host $run.host here $run.here key $run.key_name name $run.as files $files) '  ')`n"
}
# What the record keeps for a file: who it belongs to, whether we have made it, and what we have set in it.
function new_entry([string]$tool, [string]$path) { dictionary tool $tool created (-not [IO.File]::Exists($path)) set @() }

# Everything that changes, as it was: for ourselves in $run.before until the end of this run, and for the person as files in
# our folder, which the caller writes.
function copies {
  $stamp = [DateTime]::Now.ToString('yyyy-MM-dd-HHmm', $invariant)
  $run.copies = native "$($run.store)/backup/$stamp"
  for ($number = 2; [IO.Directory]::Exists($run.copies); $number++) { $run.copies = native "$($run.store)/backup/$stamp-$number" }
  try {
    # Our own folder is closed to everybody else, and with it all that is ever put there.
    [void][IO.Directory]::CreateDirectory($run.store)
    only_mine $run.store
  } catch { broken $run.store }
  $run.before = @()
  foreach ($path in @($run.key_file; $run.record_file; changes | ForEach-Object { $_.path })) {
    try { $bytes = if ([IO.File]::Exists($path)) { , [IO.File]::ReadAllBytes($path) } } catch { broken $path }
    $run.before += @{ path = $path; bytes = $bytes }
    if ($null -ne $bytes -and -not $path.StartsWith($run.store, 'Ordinal')) { @{ path = [IO.Path]::Combine($run.copies, [IO.Path]::GetFileName($path)); bytes = $bytes } }
  }
}

# only_mine PATH: takes the rights of all others away.
function only_mine([string]$path) {
  $folder = [IO.Directory]::Exists($path)
  $done = if ($run.windows) {
    $me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    quietly "$env:SystemRoot\System32\icacls.exe" $path, '/inheritance:r', '/grant:r', "*$($me):$(if ($folder) { '(OI)(CI)' })F"
  } else { quietly chmod $(if ($folder) { '700' } else { '600' }), $path }
  if ($done.code) { throw $done.text }
}

# write_all SLOTS NEW: each has its `text` or its `bytes`, and without either the file goes. NEW says that these are our
# settings and not the ones that were there before. Until all is written it stays in $run.rest, and when Ctrl-C comes in
# between, `leave` writes it once more. So the settings are the old ones or the new ones, and never a half of each.
function write_all($slots, [bool]$new) {
  $run.rest, $run.applied = @($slots), $new
  foreach ($slot in $run.rest) {
    try {
      $bytes = if ($null -ne $slot.text) { , $utf8.GetBytes($slot.text) } elseif ($null -ne $slot.bytes) { , $slot.bytes }
      if ($null -ne $bytes) { put $slot.path $bytes } elseif ([IO.File]::Exists($slot.path)) { [IO.File]::Delete($slot.path) }
      if ($slot.private) { only_mine $slot.path }
    } catch { broken $slot.path }
  }
  $run.rest = @()
}
function broken([string]$path) {
  $run.rest = @()
  # A repository has its old files anyway.
  if ($run.mode -ceq 'project') { fail "Cannot write $path." }
  if ($run.applied) { put_back }
  say "Cannot write $(short $path). Everything is as it was."
  if ($run.code) { call DELETE /connect/self '' $run.key }
  finish 1
}
function put_back { write_all @($run.before | Where-Object { -not (is_as_it_was $_) }) $false }
function is_as_it_was($old) {
  $there = [IO.File]::Exists($old.path)
  if ($null -eq $old.bytes -or -not $there) { return $null -eq $old.bytes -and -not $there }
  [Convert]::ToBase64String($old.bytes) -ceq [Convert]::ToBase64String([IO.File]::ReadAllBytes($old.path))
}

# put FILE BYTES: replaces the file in one step, through links and with the rights it had.
function put([string]$path, [byte[]]$bytes) {
  while ($true) {
    $link = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
    if (-not $link -or $link.LinkType -cne 'SymbolicLink') { break }
    $path = [IO.Path]::GetFullPath([IO.Path]::Combine([IO.Path]::GetDirectoryName($path), @($link.Target)[0]))
  }
  $new = "$path.intersection"
  try {
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($path))
    $there = [IO.File]::Exists($path)
    # Windows itself gives the new file the rights of the old one.
    if ($there -and -not $run.windows) { [IO.File]::Copy($path, $new, $true) }
    [IO.File]::WriteAllBytes($new, $bytes)
    if ($there) { [IO.File]::Replace($new, $path, [NullString]::Value) } else { [IO.File]::Move($new, $path) }
  } catch {
    if ([IO.File]::Exists($new)) { [IO.File]::Delete($new) }
    throw
  }
}

# -------------------------------------------------------------------------------------------------- trying the programs

function try_all {
  $works = @()
  # An empty folder of our own, always the same: no project settings, and one entry at most in the programs' lists.
  try { [void][IO.Directory]::CreateDirectory($run.check) } catch { broken $run.check }
  foreach ($tool in $run.chosen) {
    . use $tool
    $how = $work.how
    Write-Host -NoNewline ('  {0,-13} ' -f $title)
    $said = try_one
    say $said
    if ($said -clike 'works, *') { $works += $tool }
  }

  if ($run.chosen -and -not $works) {
    say
    if (confirm 'Nothing works yet. Put everything back? [Y/n]' y) {
      put_back
      say 'Everything is as it was.'
      if ($run.code) { call DELETE /connect/self '' $run.key }
    }
    $run.applied = $false
    finish 1
  }
  report $works
  # The key this computer had before the line. Nothing uses it any more.
  if ($run.code -and $run.old_key) { call DELETE /connect/self '' $run.old_key $run.old.host }
  $run.applied = $false
  if ($run.nothing_new) { say; say 'Everything is in place.'; return }
  if ($works) { say; say 'Connected. Restart the programs that are open.' } else { say 'Done.' }
  if ([IO.Directory]::Exists($run.copies)) { say "Your files as they were: $(short $run.copies)" }
  say "Undo:  $(line_for $run.undo)"
}

# report WORKING: what is connected and how, for the console and for the next line of this computer.
function report([string[]]$works) {
  $choice = dictionary
  foreach ($tool in $run.installed) {
    . use $tool
    if (-not (possible)) { continue }
    $choice[$tool] = dictionary on $work.on
    if (told programs $tool how) { $choice[$tool]['how'] = $work.how }
  }
  call PUT /connect/self (to_json (dictionary tools @($works) setup (dictionary name $run.as programs $choice))) $run.key
}

# When the gateway has last seen a request of this computer, and how that failed. Both are null when it does not say.
function look_back {
  call GET /connect/self '' $run.key
  $run.seen = at $run.answer last_request_ms
  $run.failure = plain (at $run.answer failure)
}
function moved { $run.seen -gt $run.seen_before }

# Sends one real question through the program, the way a person would, and says how that went. A program has three minutes:
# a slow computer can need one to start a program it has not started before. It ends after the first when the gateway
# already knows what is wrong, because some repeat that for long without a word.
function try_one {
  look_back
  $run.seen_before = $run.seen
  $clock = [Diagnostics.Stopwatch]::StartNew()
  try { $child = ask (given try) 'Reply with the single word pong.' } catch { return "failed: $($_.Exception.Message)" }
  $late = $false
  for ($minute = 1; $minute -le 3 -and -not (ended $child $minute_ms); $minute++) {
    look_back
    if ($minute -eq 3 -or ((moved) -and $run.failure)) { $late = $true; break }
  }
  stop_child $child
  $took = [math]::Floor(($clock.ElapsedMilliseconds + 50) / 100)
  $out, $err = said_by $child
  # The gateway writes a request down a moment after its answer, and when it is busy that moment can be long.
  foreach ($pause in 0, 1, 2) {
    Start-Sleep -Seconds $pause
    look_back
    if (has_seen) { break }
  }

  # What the model has answered does not matter. A program ends with 0 only when it has an answer.
  if (-not $late -and $child.process.ExitCode -eq 0 -and $out.Trim()) {
    # That alone proves nothing: Claude Code set to Amazon Bedrock, for one, does not look at our address.
    if (has_seen) { "works, $([math]::Floor($took / 10)).$($took % 10) s" }
    else { "answers, but not through $($run.here): its settings or your shell send it elsewhere" }
  } else {
    why "$out`n$err" $late $child.process.ExitCode
  }
}
$minute_ms = 60000

# Whether the question came to the gateway. When it does not say, we believe the program. One that was set up by hand has
# a key of its own, so the gateway does not count it as this computer.
function has_seen { (moved) -or $null -eq $run.seen -or $work.hand }

# Our own refusal ends with a link to the request. Each program wraps it in words of its own, and those are cut off here.
# What else went wrong the gateway knows better than the program: Claude Code repeats some errors without a word, and
# Codex hides what the provider has said. Only when it knows nothing, the last complaint is shown as it is.
function why([string]$text, [bool]$late, [int]$code) {
  $said = @(($text -creplace '\x1b\[[0-9;]*m').Split($newline) | ForEach-Object { $_.TrimEnd("`r") } | Where-Object { $_ })
  $refusal = $said -cmatch 'requests/ixr_' | Select-Object -Last 1
  if ($refusal) {
    $refusal = $refusal -creplace '.*"message":"' -creplace '\\"', '"' -creplace '^.*API Error: ' -creplace '^[Ee][Rr][Rr][Oo][Rr]: ' -creplace '^unexpected status [0-9]* [A-Za-z ]*: ' -creplace '^[0-9]{3} '
    "refused: $($refusal -creplace '(requests/ixr_[0-9A-Za-z?=_]*).*', '$1')"
  } elseif ((moved) -and $run.failure) {
    "failed: $($run.failure)"
  } elseif ($late) {
    'no answer in 3 minutes'
  } elseif (-not $said) {
    "failed: it said nothing, exit code $code"
  } else {
    $complaint = $said -match 'error|not found|unavailable|not logged in|issue' -notmatch '^warning' | Select-Object -Last 1
    "failed: $(if ($complaint) { $complaint } else { $said | Select-Object -Last 1 })"
  }
}

# ---- Programs of the person.

# where_is COMMAND: the file that is started by this name, or nothing. `Get-Command` would look through every module of the
# computer for a name that it does not know, and that takes minutes on some.
function where_is([string]$command) {
  $ends = if ($run.windows) { '.exe', '.cmd', '.bat', '.com' } else { '' }
  foreach ($folder in $env:PATH.Split([IO.Path]::PathSeparator)) {
    foreach ($end in $ends) {
      $path = native "$($folder.Trim('"'))/$command$end"
      if ($folder -and [IO.File]::Exists($path)) { return $path }
    }
  }
}

# start_child PATH WORDS [FOLDER] [VARIABLES]: starts it without a window and with nothing to read.
function start_child([string]$path, [string[]]$words, [string]$folder, [hashtable]$variables) {
  $start = [Diagnostics.ProcessStartInfo]::new()
  $start.FileName = $path
  # A program from npm is a batch file, and that would take some signs for commands.
  if ($path -match '\.(cmd|bat)$' -and "$words" -cmatch '[%&|<>^\r\n]') { throw "$words cannot be passed on to $path" }
  $start.Arguments = @(foreach ($word in $words) { argument $word }) -join ' '
  $start.WorkingDirectory = if ($folder) { $folder } else { $run.home }
  $start.UseShellExecute = $false
  $start.CreateNoWindow = $start.RedirectStandardInput = $start.RedirectStandardOutput = $start.RedirectStandardError = $true
  foreach ($name in $variables.Keys) { $start.EnvironmentVariables[$name] = $variables[$name] }
  # `leave` has to know of it before there is one: Ctrl-C can come right behind the start.
  $child = @{ process = $null }
  $run.children += $child
  $child.process = [Diagnostics.Process]::Start($start)
  $child.process.StandardInput.Close()
  $child.outputs = @(foreach ($from in $child.process.StandardOutput, $child.process.StandardError) {
    $said = [IO.MemoryStream]::new()
    @{ said = $said; end = $from.BaseStream.CopyToAsync($said) }
  })
  $child
}
# One word of a command line, the way programs take it apart.
function argument([string]$word) { if ($word -cmatch '^[^\s"]+$') { $word } else { '"' + ($word -creplace '(\\*)"', '$1$1\"' -creplace '(\\+)$', '$1$1') + '"' } }
# ended CHILD MILLISECONDS: waits so long at most.
function ended($child, [int]$most) {
  $clock = [Diagnostics.Stopwatch]::StartNew()
  while (-not $child.process.HasExited) {
    if ($clock.ElapsedMilliseconds -ge $most) { return $false }
    Start-Sleep -Milliseconds 15
  }
  $true
}
# With everything it has started: a batch file only starts the program itself.
function stop_child($child) {
  if (-not $child.process -or $child.process.HasExited) { return }
  if ($run.windows) { [void](quietly "$env:SystemRoot\System32\taskkill.exe" '/T', '/F', '/PID', $child.process.Id) } else { $child.process.Kill($true) }
  $child.process.WaitForExit()
}
# said_by CHILD: what a program that has ended has said, in both outputs. They can stay open for much longer: on Windows
# whatever it has started holds them too, and Codex leaves the git behind with which it fetches its plugins.
function said_by($child) {
  $clock = [Diagnostics.Stopwatch]::StartNew()
  while ($clock.ElapsedMilliseconds -lt 2000 -and ($child.outputs | Where-Object { -not $_.end.IsCompleted })) { Start-Sleep -Milliseconds 15 }
  foreach ($output in $child.outputs) { [Text.Encoding]::UTF8.GetString($output.said.ToArray()) }
}
# quietly COMMAND WORDS [FOLDER] [VARIABLES]: what a program prints and how it ends. In Windows PowerShell a complaint of a program
# that is started the usual way would end this script.
function quietly([string]$command, [string[]]$words, [string]$folder, [hashtable]$variables) {
  $child = start_child $(if ($command.Contains('\')) { $command } else { where_is $command }) $words $folder $variables
  if (-not (ended $child $minute_ms)) { stop_child $child }
  @{ text = @(said_by $child)[0].Trim(); code = $child.process.ExitCode }
}

# A folder for what programs have to find in a file. It goes with the end of the run.
function own_temporary {
  if (-not $run.folder) {
    $run.folder = [IO.Path]::Combine([IO.Path]::GetTempPath(), "intersection.$([guid]::NewGuid().ToString('N'))")
    [void][IO.Directory]::CreateDirectory($run.folder)
  }
  $run.folder
}

# ---------------------------------------------------------------------------------------------------------------- undo

# Everything, or only the programs that the line names.
function undo {
  read_record
  $has_key = [IO.File]::Exists($run.key_file)
  if (-not $has_key -and -not [IO.File]::Exists($run.record_file)) { fail 'This computer is not connected. Nothing was changed.' }
  if ($run.old.host -cne $run.host) { fail "This computer is connected to $($run.old.here). Undo that: $(line_for "$($run.old.host)/connect/undo.ps1")" }
  $goes = @()
  $stays = @()
  foreach ($tool in $known) {
    $before = set_up_before $tool
    if ($run.named -and $run.named -cnotcontains $tool) { if ($before) { $stays += $tool } }
    elseif ($before) { $goes += $tool }
    elseif ($run.named) { fail "$(titles $tool) is not connected here. Nothing was changed." }
  }
  can_ask (line_for $run.undo (@('--yes') + $run.named))
  $question = if ($stays) { "Take $(titles $goes) off $($run.here)?" } else { "Disconnect $($run.computer) from $($run.here)?" }
  if (-not (confirm "$question [Y/n]" y)) { unchanged }

  if ($has_key) { $run.old_key = (read_text $run.key_file).Trim() }
  foreach ($tool in $goes) { prepare $tool off }
  as_planned
  write_all @(copies; changes) $true
  $back = ''
  $left = $false
  foreach ($tool in $goes) {
    . use $tool
    if ($work.skip) { $left = $true; say $work.skip } elseif ($work.slots | Where-Object { $_.changes }) { if ($undone) { $back += " $undone" } }
  }
  $run.applied = $false
  if ($left) { finish 1 }

  if ($stays) {
    $run.key_name = $run.old.key
    $run.as = $run.old.name
    try { put $run.record_file $utf8.GetBytes((new_record)) } catch { fail "Cannot write $(short $run.record_file)." }
    tell_the_rest $stays $goes
  } else {
    forget_key
  }
  say "Done.$back"
}

# The programs that stay connected, and those that somebody has taken off here.
function tell_the_rest([string[]]$stays, [string[]]$goes) {
  $choice = dictionary
  foreach ($tool in $goes) { $choice[$tool] = dictionary on $false }
  call PUT /connect/self (to_json (dictionary tools @($stays) setup (dictionary programs $choice))) $run.old_key
}

function forget_key {
  if ($run.old_key) {
    call DELETE /connect/self '' $run.old_key
    # 401: it was already disconnected in the console.
    if (204, 401 -notcontains $run.status) { fail "Your settings are back, but $($run.host) does not answer, so the key of this computer still works. Run this line again later." }
  }
  foreach ($path in $run.key_file, $run.record_file) { if ([IO.File]::Exists($path)) { [IO.File]::Delete($path) } }
}

# ------------------------------------------------------------------------------------------------ a repository's project

function project {
  if (-not [IO.File]::Exists($run.key_file)) { no_key 'This computer has no key yet.' }
  read_record
  if ($run.old.host -cne $run.host) { no_key "This computer is connected to $($run.old.here), not to $($run.here)." }
  $place = (Get-Location -PSProvider FileSystem).ProviderPath
  $found = if (where_is git) { quietly git 'rev-parse', '--show-toplevel' $place }
  if (-not $found -or $found.code) { fail 'Run this line inside the repository.' }
  $root = native $found.text
  $found = quietly git 'remote', 'get-url', 'origin' $root
  if ($found.code) { fail 'This repository has no remote "origin". Add it and run the line again.' }
  # https://user:token@github.com:443/Owner/repo.git and git@github.com:Owner/repo.git both become github.com/Owner/repo.
  $remote = $found.text -creplace '^[a-z+]*://([^/]*@)?([^/:]*)[^/]*', '$2' -creplace '^[^/]*@([^/:]*):/*', '$1/' -creplace '/*$' -creplace '\.git$'
  $run.as = if ($run.old.name) { $run.old.name } else { 'intersection' }
  $run.key = (read_text $run.key_file).Trim()

  say "Repository $($remote.Substring($remote.IndexOf('/') + 1)) will count as project $($run.project)"
  $run.installed = $known
  foreach ($tool in $known) {
    . use $tool
    $work.record = dictionary
    $where = repository
    if ($where) { say ('  {0,-13} {1}' -f $title, $where) }
  }
  say
  show_skipped
  $count = @(changes).Count
  if ($count) {
    can_ask (line_for "$($run.host)/connect/project/$($run.project).ps1" '--yes')
    if (-not (confirm "Change $count file$(if ($count -ne 1) { 's' })? [Y/n/d for details]" y)) { unchanged }
  }

  as_planned
  call PUT "/connect/project/$($run.project)/repository" (to_json (dictionary remote $remote)) $run.key
  if ($run.status -ne 204) { refused }
  write_all @(changes) $false
  if ($count) { say "Done. Commit them, and everyone's work here counts as $($run.project)." }
  else { say "Done. Work here counts as $($run.project)." }
}

# --------------------------------------------------------------------------------------------- what a program can lean on

# . use TOOL: from here on the words and functions below are those of this program, and $work is what we know about it. With
# the point in front they are set where this is called. Its words are the ones of its file for connect.sh, and what those
# cannot say is a function in a file of its own.
function use([string]$tool) {
  $work = $state[$tool]
  $undone = $formerly = $settings_folder = $settings_file = $under = $values = $asks = $in_repository = $project_file = $project_values = ''
  $unix_only = $false
  # By now it has been asked with `--version`.
  function version {
    if (-not (ended $work.asked $minute_ms)) { stop_child $work.asked }
    foreach ($line in @(said_by $work.asked)[0].Split($newline)) { if ($line -cmatch '^[^0-9]*([0-9]+\.[0-9][0-9.]*)') { return $matches[1] } }
  }
  function inspect { }
  function notes { }

  # The first that applies: a variable that is set, a folder inside of one, or a path from the home.
  function folder {
    foreach ($place in -split $settings_folder) {
      $first, $inside = $place -split '/', 2
      $base = if ($first -ceq '~') { $run.home } else { [Environment]::GetEnvironmentVariable($first) }
      if ($base) { return native "$base$(if ($inside) { "/$inside" })" }
    }
  }
  # The files in which its settings can be.
  function settings { native "$(folder)/$settings_file" }

  # What they have to look like for the way $how.
  function compose {
    $path = settings
    $lines = written $values
    switch -Regex ($path) {
      '\.json$' { json_file $path $lines; break }
      '\.toml$' { toml_file $path $lines; break }
      default { yaml_file $path $under $lines }
    }
  }

  # taken NAME: whether the person has a provider of that name.
  function taken([string]$name) {
    if (-not $under) { return $false }
    $path = settings
    if ($path -cmatch '\.json$') { return $null -ne (theirs $path "$under.$name") }
    (yaml_shape (without_ours $path) $under "$($name):") -clike 'taken *'
  }
  function take_out([string]$path) { without_ours $path }

  # ask MODEL QUESTION: starts the program with one question.
  function ask([string]$model, [string]$question) {
    $line = $asks.Split($newline) | Where-Object { $_.StartsWith("$how ") }
    $words = foreach ($word in @(-split $line | Select-Object -Skip 1)) { if ($word -ceq '{question}') { $question } else { written $word @{ try = $model } } }
    start_child (where_is $command) $words $run.check
  }

  # Names the project in the files of the repository, and tells the person where, or why there is none.
  function repository {
    if ($project_file) { json_file (native "$root/$project_file") (written $project_values @{ project = $run.project }) }
    $in_repository
  }
  . $programs[$tool]
}

# written TEXT [WORDS]: the lines of a text of the program with these in the place of its {words}, and with what the gateway
# says about the program. {"word"} puts it in quotes. A line with an empty word is left out, and so is one behind `word?`
# when that is empty or false.
function written([string]$text, [hashtable]$words = @{}) {
  $print = if ($run.windows) { "{ command = `"cmd`", args = [`"/d`", `"/c`", `"type`", $(quote $run.key_file)] }" } else { "{ command = `"cat`", args = [$(quote $run.key_file)] }" }
  $ours = @{ as = $run.as; here = $run.here; key = $run.key_file; print = $print }
  $value = { param($word) if ($words.ContainsKey($word)) { $words[$word] } elseif ($ours.ContainsKey($word)) { $ours[$word] } else { given $word } }
  :line foreach ($line in $text.Split($newline)) {
    while ($line -cmatch '^([a-z_]+)\?(.*)$') {
      $line = $matches[2]
      if ('', 'false' -ccontains [string](& $value $matches[1])) { continue line }
    }
    $done = ''
    while ($line -cmatch '^(.*?)\{("?)([a-z_]+)\2\}(.*)$') {
      $before, $quoted, $word, $line = $matches[1], $matches[2], $matches[3], $matches[4]
      $said = [string](& $value $word)
      if (-not $said) { continue line }
      $done += $before + $(if ($quoted) { quote $said } else { $said })
    }
    $done + $line
  }
}

# given FIELD: what the gateway says about this program. A way can have words of its own, and those go first.
function given([string]$field) {
  $said = at $run.access programs, $tool
  $own = at $said $how
  if ($own -is [Collections.IDictionary] -and $own.Contains($field)) { plain $own[$field] } else { plain (at $said $field) }
}

# still_there MODEL: whether the key has this model, under the name that it has in the program for the way $how. In the
# place of the makers that name is `anthropic/MODEL`, whoever it is that the gateway has the model from.
function still_there([string]$model) {
  if (-not $model) { return $false }
  $first, $rest = $model -split '/', 2
  $all = @(names (at $run.access models))
  if ($how -ceq 'own') { $first -ceq $run.as -and $all -ccontains $rest } else { [bool]($all | Where-Object { $_.EndsWith("/$rest", 'Ordinal') }) }
}

# cannot WHY [LINES]: this program has to be set up by hand, and these lines are what to write there.
function cannot([string]$why, [string[]]$lines) { $work.skip = (@($why) + $lines | Where-Object { $_ }) -join $newline }

# Somebody has set the program up by hand and it goes through this gateway: there is nothing to add, only to try.
function by_hand { [bool](settings | Where-Object { goes_here $_ }) }
function goes_here([string]$path) {
  if (-not [IO.File]::Exists($path)) { return $false }
  try { $text = if (set_up_before $tool) { take_out $path } elseif ($path -cmatch '\.jsonc?$') { read_text $path } else { without_ours $path } } catch { return $false }
  $text.Contains("$($run.host)/") -or ($text -split "[`"' \r\n]") -ccontains $run.host
}

# without_ours FILE: its text without what we put there.
function without_ours([string]$path) {
  $file = open_file $path
  $text = switch -Regex ($path) {
    '\.toml$' { (split_toml $file.text (known_lines)).rest; break }
    '\.ya?ml$' { (split_yaml $file.text (known_lines)).rest; break }
    default { undo_json $work.files $path $file.text $run.old_key }
  }
  close_file $file $text
}
# theirs FILE PATH: what the person has there in a JSON file, besides ours.
function theirs([string]$path, [string]$place) {
  try { at (from_json (without_ours $path)) $place.Split('.') } catch { }
}

# json_file FILE PAIRS: these values in a JSON file, each as `path=value`. `@key` is the key itself, `path+=Name: value` is
# one line in a list of headers, `path:=JSON` is an object of ours as a whole.
function json_file([string]$path, [string[]]$pairs) {
  $file = open_file $path
  try { $text = edit_json $work.record $tool $path $file.text $run.key $run.old_key $pairs }
  catch { cannot "$(short $path) is not strict JSON. Add by hand:" (example $pairs); return }
  becomes $path (close_file $file $text) $file.now
  if ($pairs -clike '*=@key') { $work.slots[-1].private = $true }
}
# example PAIRS: what these values would look like in an empty file.
function example([string[]]$pairs) { (edit_json (dictionary) $tool '' '' "the text of $(short $run.key_file)" '' $pairs).TrimEnd() }

# ---- Files. Their text is worked on with the ends of lines that connect.sh knows, and goes back with its own: a mark at
# its beginning, the line ends of Windows when all of them are such, and no end of the last line where it has none. What we
# write ends like the file did before, so undo knows it from the file as it is then.

function read_text([string]$path) { $utf8.GetString([IO.File]::ReadAllBytes($path)) }
# Null for a file that is not there.
function text_of([string]$path) { if ([IO.File]::Exists($path)) { read_text $path } else { $null } }

function open_file([string]$path) {
  $text = text_of $path
  $now = $text
  if ($null -eq $text) { return @{ now = $null; text = $null; mark = ''; ends = $false; open = $false } }
  $mark = if ($text.Length -and $text[0] -eq [char]0xfeff) { [string][char]0xfeff } else { '' }
  $text = $text.Substring($mark.Length)
  $ends = $text.Contains("`r`n") -and $text -cnotmatch '(?<!\r)\n'
  @{ now = $now; text = $(if ($ends) { $text.Replace("`r`n", "`n") } else { $text }); mark = $mark; ends = $ends; open = $text -and $text[-1] -ne $newline }
}
function close_file($file, [string]$text) {
  if (-not $text) { return '' }
  if ($file.open -and $text[-1] -eq $newline) { $text = $text.Substring(0, $text.Length - 1) }
  $file.mark + $(if ($file.ends) { $text.Replace("`n", "`r`n") } else { $text })
}

# The lines of a text, without the empty piece behind its last line end.
function lines_of([string]$text) {
  if (-not $text) { return }
  $lines = $text.Split($newline)
  if ($lines[-1]) { $lines } else { $lines | Select-Object -First ($lines.Count - 1) }
}
function text_from([string[]]$lines) { if ($lines.Count) { ($lines -join $newline) + $newline } else { '' } }

# ------------------------------------------------------------------------------------------------------- TOML and YAML

# What we write there stands under this comment. There is no mark at the end: Codex adds its own tables right after ours,
# and an end mark would soon have somebody else's settings before it. So the record keeps which lines we have written, and
# an entry goes on for as long as its table or its indent does.
$mark = '# intersection'
$off = "$mark switched this off: "

# The first lines of our entries: those the record knows, and those of the version that kept no record of them. Not the ones
# that are to be written now: a person may have set the very same.
function known_lines { @($work.wrote) + $formerly.Split($newline) | Where-Object { $_ } }

# in_place WANTED HEADS OURS: true when every line that we want is there under our marks, and no first line of an entry
# that we do not want any more. What a person has added between them is theirs.
function in_place([string[]]$wanted, [string[]]$heads, [string[]]$ours) {
  $there = set_of @(foreach ($line in $ours) { $line.TrimStart(' ') })
  $ours = set_of $heads
  foreach ($line in $wanted) { if ($line -and -not $there.Contains($line.TrimStart(' '))) { return $false } }
  foreach ($line in known_lines) { if ($there.Contains($line) -and -not $ours.Contains($line)) { return $false } }
  $true
}
# A list to look things up in, letter by letter: to `-ceq` and `-ccontains` two texts can be the same that are not.
function set_of([string[]]$all) {
  $set = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  foreach ($one in $all) { [void]$set.Add($one) }
  , $set
}

# toml_file FILE LINES: lines for the top of a TOML file, then one table for its end. Where a line of the person sets the
# same thing at the top, it becomes a comment and comes back when ours goes.
function toml_file([string]$path, [string[]]$wanted) {
  $file = open_file $path
  $begins = 0
  while ($begins -lt $wanted.Count -and -not $wanted[$begins].StartsWith('[')) { $begins++ }
  $top = @($wanted | Select-Object -First $begins)
  $heads = @($wanted | Select-Object -First ($begins + 1))
  $parts = split_toml $file.text (known_lines)
  if (in_place $wanted $heads (lines_of $parts.ours)) {
    becomes $path $file.now $file.now
  } else {
    $keys = @(foreach ($line in $top) { toml_name $line })
    $seen = @{ open = ''; text = $false; table = $false }
    # The top ends with the first table, and our table goes last.
    $lines = @(if ($top) { $mark; $top }) + @(foreach ($line in lines_of $parts.rest) {
      toml_look $seen $line
      if (-not $seen.table -and -not $seen.text -and $keys -ccontains (toml_name $line)) { "$off$line" } else { $line }
    }) + @(''; $mark; $wanted | Select-Object -Skip $begins)
    becomes $path (close_file $file (text_from $lines)) $file.now
  }
  $work.slots[-1].wrote = $heads
}

# What a program needs to know about a line of TOML: which key it sets, whether a table has begun, and whether the line is
# part of a """text""", where anything may look like a setting.
function toml_name([string]$line) { if ($line -cmatch '^[ \t]*"?([A-Za-z0-9_-]+)"?[ \t]*=') { $matches[1] } else { '-' } }
function toml_look([hashtable]$seen, [string]$line) {
  $seen.text = [bool]$seen.open
  if ($seen.text) { if (odd $line $seen.open) { $seen.open = '' } }
  elseif (odd $line '"""') { $seen.open = '"""' }
  elseif (odd $line "'''") { $seen.open = "'''" }
  if (-not $seen.text -and $line -cmatch '^[ \t]*\[' -and $line -cnotmatch ',[ \t]*$') { $seen.table = $true }
}
function odd([string]$line, [string]$quotes) { [regex]::Matches($line, $quotes).Count % 2 -eq 1 }

# split_toml TEXT WROTE: `rest`, the text without our entries, and `ours`, our entries alone. A line that we switched off
# is back in the rest, unless the person has set the same thing anew since.
function split_toml([string]$text, [string[]]$wrote) {
  $lines = @(lines_of $text)
  $keys = @(foreach ($line in $wrote) { toml_name $line })
  $wrote_here = set_of $wrote
  $rest = [Collections.Generic.List[string]]::new()
  $ours = [Collections.Generic.List[string]]::new()
  $held = [Collections.Generic.List[string]]::new()

  # First what the person sets at the top, then the parts. Each line there is ours or not by itself: a person may have
  # changed the one before it. A key stands there only once, so below our mark a line that we wrote is still that one.
  $chosen = @()
  $mine = [Collections.Generic.HashSet[int]]::new()
  $used = [Collections.Generic.HashSet[int]]::new()
  $marked = -1
  $seen = @{ open = ''; text = $false; table = $false }
  for ($n = 0; $n -lt $lines.Count; $n++) {
    toml_look $seen $lines[$n]
    if (-not $seen.table -and -not $seen.text) {
      if ($marked -ge 0 -and $wrote_here.Contains($lines[$n])) { [void]$mine.Add($n); [void]$used.Add($marked) } else { $chosen += toml_name $lines[$n] }
    }
    if (-not $seen.text -and $lines[$n].Equals($mark)) { $marked = $n }
  }

  $at = ''
  $n = $here = -1
  $empty = $false
  $seen = @{ open = ''; text = $false; table = $false }
  # What followed our mark or our table was not ours after all.
  $leave = {
    if ($at -ceq 'mark') { if ($empty) { $rest.Add('') }; $empty = $false; if (-not $used.Contains($here)) { $rest.Add($mark) } }
    $rest.AddRange($held)
    $held.Clear()
    $at = ''
  }
  foreach ($line in $lines) {
    $n++
    toml_look $seen $line
    if (-not $seen.text -and $line.Equals($mark)) { . $leave; $at = 'mark'; $here = $n; continue }
    if ($at -ceq 'mark' -and $wrote_here.Contains($line)) {
      $ours.Add($mark)
      $ours.Add($line)
      $empty = $false
      $at = if ($line.StartsWith('[')) { 'table' } else { '' }
      continue
    }
    if ($mine.Contains($n)) { $ours.Add($line); continue }
    # Something else was chosen in the place of ours, and the mark over it says nothing any more.
    $name = toml_name $line
    if ($at -ceq 'mark' -and -not $seen.table -and $name -cne '-' -and $keys -ccontains $name) { $at = '' }
    if ($at -ceq 'table' -and $line -cmatch '^[ \t]*(#.*)?$') { $held.Add($line); continue }
    if ($at -ceq 'table' -and $line -cnotmatch '^[ \t]*\[') { $held.Clear(); $ours.Add($line); continue }
    . $leave
    # The empty line before our table is ours too.
    if (-not $line) { if ($empty) { $rest.Add('') }; $empty = $true; continue }
    if ($empty) { $rest.Add('') }
    $empty = $false
    if ($line.StartsWith($off, 'Ordinal')) {
      $line = $line.Substring($off.Length)
      if ($chosen -ccontains (toml_name $line)) { continue }
    }
    $rest.Add($line)
  }
  . $leave
  if ($empty) { $rest.Add('') }
  @{ rest = text_from $rest; ours = text_from $ours }
}

# yaml_file FILE PARENT ENTRIES: these come first under PARENT of a YAML file.
function yaml_file([string]$path, [string]$parent, [string[]]$wanted) {
  $file = open_file $path
  $heads = @($wanted | Where-Object { $_ -cnotlike ' *' })
  $parts = split_yaml $file.text (known_lines)
  $shape = yaml_shape $parts.rest $parent $heads
  if ($shape -ceq 'odd' -or $shape -clike 'taken *') {
    $why = if ($shape -ceq 'odd') { "$(short $path) is written in a way this script does not edit. Add by hand:" } else { "$(short $path) already sets $($shape.Substring(6)). Add by hand:" }
    cannot $why (@("$($parent):") + @(foreach ($line in $wanted) { "  $line" }))
    return
  }
  if (in_place $wanted $heads (lines_of $parts.ours)) {
    becomes $path $file.now $file.now
  } else {
    $margin = ' ' * $(if ($shape -ceq 'none') { 2 } else { [int]$shape })
    $entries = foreach ($line in $wanted) { if ($line -cnotlike ' *') { "$margin$mark" }; "$margin$line" }
    $lines = @(foreach ($line in lines_of $parts.rest) { $line; if ($shape -cne 'none' -and $line.StartsWith("$($parent):", 'Ordinal')) { $entries } })
    if ($shape -ceq 'none') { $lines += @("$($parent): $mark") + $entries }
    becomes $path (close_file $file (text_from $lines)) $file.now
  }
  $work.slots[-1].wrote = $heads
}

# split_yaml TEXT WROTE: the same for YAML. A parent with our mark was added by us and goes when nothing else is left under
# it.
function split_yaml([string]$text, [string[]]$wrote) {
  $rest = [Collections.Generic.List[string]]::new()
  $ours = [Collections.Generic.List[string]]::new()
  $held = [Collections.Generic.List[string]]::new()
  $wrote_here = set_of $wrote
  $at = ''
  $marked = ''
  $edge = 0
  # What followed our mark or our entry was not ours after all.
  $leave = {
    if ($at -ceq 'mark') { $rest.Add($marked) }
    $rest.AddRange($held)
    $held.Clear()
    $at = ''
  }
  foreach ($line in lines_of $text) {
    $said = $line.TrimStart(' ')
    $indent = $line.Length - $said.Length
    if ($said.Equals($mark)) { . $leave; $at = 'mark'; $marked = $line; $edge = $indent; continue }
    if ($at -ceq 'mark' -and $indent -eq $edge -and $wrote_here.Contains($said)) { $at = 'entry'; $ours.Add($marked); $ours.Add($line); continue }
    if ($at -ceq 'entry' -and $line -cmatch '^ *(#.*)?$') { $held.Add($line); continue }
    if ($at -ceq 'entry' -and $indent -gt $edge) { $held.Clear(); $ours.Add($line); continue }
    . $leave
    $rest.Add($line)
  }
  . $leave
  @{ rest = text_from (without_our_parent $rest); ours = text_from $ours }
}
function without_our_parent([string[]]$lines) {
  $wait = ''
  $held = @()
  foreach ($line in $lines) {
    if (-not $wait -and $line -cmatch '^([A-Za-z].*?): # intersection$') { $wait = "$($matches[1]):"; continue }
    if ($wait -and $line -cmatch '^ *(#.*)?$') { $held += $line; continue }
    if ($wait) { if ($line -clike ' *') { $wait }; $held }
    $wait = ''
    $held = @()
    $line
  }
  $held
}

# yaml_shape TEXT PARENT HEADS: how the text writes the parent. That is `none`, the indent of the children, `taken NAME`
# when one of ours is there already, or `odd` for everything a line-by-line reader cannot be sure of.
function yaml_shape([string]$text, [string]$parent, [string[]]$heads) {
  $ours = @(foreach ($head in $heads) { yaml_name $head })
  $seen = $found = $under = $false
  $indent = 0
  $taken = ''
  foreach ($line in lines_of $text) {
    if ($line -cmatch '\r$|^ *\t|^[{["'']' -or ($seen -and $line -cmatch '^(---|\.\.\.)')) { return 'odd' }
    if ($line -cmatch '^ *(#.*)?$|^---') { continue }
    $seen = $true
    if ($line -cmatch "^$parent *:") { if ($line -cnotmatch "^$($parent): *(#.*)?$") { return 'odd' }; $found = $under = $true; continue }
    if ($line -cnotlike ' *') { $under = $false }
    if (-not $under) { continue }
    $said = $line.TrimStart(' ')
    if (-not $indent) { $indent = $line.Length - $said.Length }
    if ($line.Length - $said.Length -eq $indent -and $ours -ccontains (yaml_name $said)) { $taken = yaml_name $said }
  }
  if ($taken) { "taken $taken" } elseif (-not $found) { 'none' } elseif ($indent) { "$indent" } else { '2' }
}
function yaml_name([string]$line) { $line -creplace '["'']' -creplace ' *:.*' }

# ---------------------------------------------------------------------------------------------------------------- JSON

# Nothing but our values changes: spaces, order and the rest of the file stay byte for byte. A value that a person has
# changed after us is theirs: undo leaves it, and the next edit remembers it as the one to bring back. An entry of ours goes
# with everything in it, like a table in TOML. A file in which everything is in place is not touched; any other change takes
# ours out and puts it in again, so that undo never depends on what was there before.
#
# `ConvertFrom-Json` would not do: it knows no places in the text, takes two names that differ in their letter case for the
# same, and in PowerShell 7 it forgives comments.
$json_words = [regex]'"[^"\\\x00-\x1f]*(?:\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})[^"\\\x00-\x1f]*)*"|[{}\[\],:]|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][-+]?[0-9]+)?|true|false|null|[ \t\r\n]+'
$parsed = @{ text = $null }

# dictionary [NAME VALUE]...: keeps the order, and `a` is not `A`.
function dictionary {
  $all = [Collections.Specialized.OrderedDictionary]::new([StringComparer]::Ordinal)
  for ($i = 0; $i -lt $args.Count; $i += 2) { $all[[string]$args[$i]] = $args[$i + 1] }
  $all
}
# A dictionary answers `.Keys` with its own entry of that name, if it has one.
function names($all) { if ($all -is [Collections.IDictionary]) { @($all.get_Keys()) } }
function copy_of($value) { from_json (to_json $value) }

# parse TEXT: where its words and signs begin and end, without the space between them, and for a bracket the number of the
# other one. Throws when the text is not strict JSON.
function parse([string]$text) {
  if ([string]::Equals($text, $parsed.text)) { return $parsed.words }
  $from = [Collections.Generic.List[int]]::new()
  $to = [Collections.Generic.List[int]]::new()
  $other = [Collections.Generic.List[int]]::new()
  $open = [Collections.Generic.Stack[int]]::new()
  $at = 0
  $next = $a_value
  foreach ($word in $json_words.Matches($text)) {
    if ($word.Index -ne $at) { throw 'not JSON' }
    $at += $word.Length
    $sign = [int]$text[$word.Index]
    if ($sign -le 32) { continue }
    if (-not ($may_be[$sign] -band $next)) { throw 'not JSON' }
    $number = $from.Count
    $from.Add($word.Index)
    $to.Add($at)
    $other.Add($number)
    if ($sign -eq 123) { $open.Push($number); $next = $a_member; continue }
    if ($sign -eq 91) { $open.Push($number); $next = $an_item; continue }
    if ($sign -eq 58) { $next = $a_value; continue }
    if ($sign -eq 34 -and $next -band ($a_member -bor $a_name)) { $next = $a_colon; continue }
    if ($sign -eq 44) { $next = if ($text[$from[$open.Peek()]] -eq '{') { $a_name } else { $a_value }; continue }
    if ($sign -eq 125 -or $sign -eq 93) {
      # The two signs of a pair are two apart: `{` and `}`, `[` and `]`.
      if (-not $open.Count -or [int]$text[$from[$open.Peek()]] -ne $sign - 2) { throw 'not JSON' }
      $other[$number] = $open.Pop()
      $other[$other[$number]] = $number
    }
    $next = if ($open.Count) { $more } else { $the_end }
  }
  if ($at -ne $text.Length -or $next -ne $the_end) { throw 'not JSON' }
  $parsed.text = $text
  $parsed.words = @{ from = $from; to = $to; other = $other }
  $parsed.words
}
# What can come next: a value, an item of a list or its end, a member of an object or its end, the name of a member, its
# colon, a comma or an end, and nothing. And for each sign that a word can begin with, where it may stand.
$a_value, $an_item, $a_member, $a_name, $a_colon, $more, $the_end = 1, 2, 4, 8, 16, 32, 64
$may_be = [int[]]::new(128)
foreach ($sign in 33..127) { $may_be[$sign] = $a_value -bor $an_item }
$may_be[34] = $a_value -bor $an_item -bor $a_member -bor $a_name
$may_be[44] = $more
$may_be[58] = $a_colon
$may_be[93] = $an_item -bor $more
$may_be[125] = $a_member -bor $more

# What the string at a word says.
function string_at([string]$text, $words, [int]$n) { unescaped $text.Substring($words.from[$n] + 1, $words.to[$n] - $words.from[$n] - 2) }

function unescaped([string]$said) {
  if (-not $said.Contains('\')) { return $said }
  $short = @{ b = "`b"; f = "`f"; n = "`n"; r = "`r"; t = "`t" }
  [regex]::Replace($said, '\\(?:u(....)|(.))', {
    param($one)
    $sign = $one.Groups[2].Value
    if (-not $sign) { [string][char][Convert]::ToInt32($one.Groups[1].Value, 16) } elseif ($short.ContainsKey($sign)) { $short[$sign] } else { $sign }
  })
}
# quote TEXT: as a string of JSON or TOML.
function quote([string]$said) {
  if ($said.IndexOfAny($not_plain) -lt 0) { return '"' + $said + '"' }
  $said = $said.Replace('\', '\\').Replace('"', '\"')
  $short = @{ 8 = '\b'; 9 = '\t'; 10 = '\n'; 12 = '\f'; 13 = '\r' }
  '"' + [regex]::Replace($said, '[\x00-\x1f]', { param($one) $sign = [int]$one.Value[0]; if ($short.ContainsKey($sign)) { $short[$sign] } else { '\u{0:x4}' -f $sign } }) + '"'
}
$not_plain = [char[]](0..31 + 34, 92)

# The value of a whole text, or of the part that begins with a word. One loop and not a function for each value: a catalogue
# of models has thousands of them, and a call is what costs time here.
function from_json([string]$text, [int]$n = 0) {
  $words = parse $text
  $from = $words.from
  $outside = [Collections.Generic.Stack[object]]::new()
  $whole = $holder = $name = $null
  for ($last = [math]::Max($n, $words.other[$n]); $n -le $last; $n++) {
    $sign = [int]$text[$from[$n]]
    if ($sign -eq 44 -or $sign -eq 58) { continue }
    if ($sign -eq 125 -or $sign -eq 93) { $holder = $outside.Pop(); continue }
    $opens = $sign -eq 123 -or $sign -eq 91
    if ($sign -eq 123) { $value = [Collections.Specialized.OrderedDictionary]::new([StringComparer]::Ordinal) }
    elseif ($sign -eq 91) { $value = [Collections.ArrayList]::new() }
    else {
      $said = $text.Substring($from[$n], $words.to[$n] - $from[$n])
      if ($sign -eq 34) {
        $value = unescaped $said.Substring(1, $said.Length - 2)
        if ($null -eq $name -and $holder -is [Collections.IDictionary]) { $name = $value; continue }
      }
      elseif ($sign -eq 116) { $value = $true }
      elseif ($sign -eq 102) { $value = $false }
      elseif ($sign -eq 110) { $value = $null }
      elseif ($said -cmatch '^-?[0-9]{1,18}$') { $value = [long]$said }
      else { $value = [double]::Parse($said, $invariant) }
    }
    if ($null -ne $name) { $holder[$name] = $value; $name = $null } elseif ($null -ne $holder) { [void]$holder.Add($value) } else { $whole = $value }
    if ($opens) { $outside.Push($holder); $holder = $value }
  }
  , $whole
}
# to_json VALUE [STEP] [INDENT]: on one line, or laid out with this step from this indent on.
function to_json($value, [string]$step, [string]$indent) {
  if ($null -eq $value) { return 'null' }
  if ($value -is [string]) { return quote $value }
  if ($value -is [bool]) { return "$value".ToLowerInvariant() }
  if ($value -is [Collections.IDictionary]) {
    $colon = if ($step) { ': ' } else { ':' }
    $open, $close = '{', '}'
    $inner = $indent + $step
    $parts = @(foreach ($name in $value.get_Keys()) {
      $one = $value[$name]
      (quote $name) + $colon + $(if ($one -is [string]) { quote $one } else { to_json $one $step $inner })
    })
  } elseif ($value -is [Collections.IList]) {
    $open, $close = '[', ']'
    $parts = @(foreach ($one in $value) { to_json $one $step "$indent$step" })
  } else {
    return [string]::Format($invariant, '{0}', $value)
  }
  if (-not $parts) { "$open$close" } elseif ($step) { "$open`n$indent$step$($parts -join ",`n$indent$step")`n$indent$close" } else { "$open$($parts -join ',')$close" }
}

# members TEXT WORD: those of the object that begins there. `gap` is where the space before the name starts.
function members([string]$text, [int]$n) {
  $words = parse $text
  $gap = $words.to[$n]
  for ($name = $n + 1; $name -lt $words.other[$n]; $name = $last + 2) {
    $last = [math]::Max($name + 2, $words.other[$name + 2])
    @{ name = string_at $text $words $name; gap = $gap; key = $words.from[$name]; word = $name + 2; at = $words.from[$name + 2]; end = $words.to[$last] }
    $gap = $words.to[$last + 1]
  }
}
# find TEXT PATH: follows it as far as it goes: the member at its end, or none, and then `left` is what the object at `at`
# misses.
function find([string]$text, [string]$path) {
  $words = parse $text
  $steps = $path.Split('.')
  $n = 0
  for ($depth = 0; ; $depth++) {
    if ($text[$words.from[$n]] -ne '{') { throw 'not an object' }
    $all = @(members $text $n)
    $member = $all | Where-Object { $_.name.Equals($steps[$depth]) } | Select-Object -Last 1
    if (-not $member -or $depth -eq $steps.Count - 1) {
      return @{ at = $words.from[$n]; end = $words.to[$words.other[$n]]; all = $all; member = $member; depth = $depth; left = @($steps | Select-Object -Skip $depth) }
    }
    $n = $member.word
  }
}
# value TEXT PATH: null when there is no such value, or when something on the way to it is not an object any more.
function value([string]$text, [string]$path) {
  try { $found = (find $text $path).member } catch { return $null }
  if ($found) { , (from_json $text $found.word) }
}

function margin([string]$text, [int]$place) {
  $line = $text.Substring(0, $place)
  $line = $line.Substring($line.LastIndexOf($newline) + 1)
  $line.Substring(0, $line.Length - $line.TrimStart(' ', "`t").Length)
}
function breaks([string]$text, $member) { $text.IndexOf($newline, $member.gap, $member.key - $member.gap) -ge 0 }

# put_json TEXT PATH SHOW: `show` gives the text of the value for its indent and one step more, or for one line when there
# is no indent.
function put_json([string]$text, [string]$path, [scriptblock]$show) {
  $found = find $text $path
  $member = $found.member
  $step = if ($text -cmatch '\n([ \t]+)"') { $matches[1] } else { '  ' }
  if ($member) { return $text.Substring(0, $member.at) + $(if (breaks $text $member) { & $show (margin $text $member.key) $step } else { & $show }) + $text.Substring($member.end) }
  # What is new goes after the last member and looks like it.
  $last = $found.all | Select-Object -Last 1
  $flat = if ($last) { -not (breaks $text $last) } else { $found.depth -gt 0 -and -not $text.Trim().Contains("`n") }
  $gap = if ($last) { $text.Substring($last.gap, $last.key - $last.gap) } elseif ($flat) { '' } else { "`n$(margin $text $found.at)$step" }
  $ours = $gap.Substring($gap.LastIndexOf($newline) + 1)
  $line = { param($n) if (-not $flat) { "`n$ours$($step * $n)" } }
  $colon = if ($flat -and -not $text.Contains('": ')) { ':' } else { ': ' }
  $head = $tail = ''
  for ($n = 0; $n -lt $found.left.Count; $n++) {
    if ($n) { $head += "{$(& $line $n)"; $tail = "$(& $line ($n - 1))}$tail" }
    $head += (quote $found.left[$n]) + $colon
  }
  $raw = if ($flat) { & $show } else { & $show "$ours$($step * ($found.left.Count - 1))" $step }
  if ($last) { return $text.Substring(0, $last.end) + ",$gap$head$raw$tail" + $text.Substring($last.end) }
  $text.Substring(0, $found.at + 1) + "$gap$head$raw$tail$(if (-not $flat) { "`n$(margin $text $found.at)" })" + $text.Substring($found.end - 1)
}

# cut TEXT PATH KEPT GAP: takes the member out, and the objects around it that are empty now and were not there before us.
# `gap` is the space that the first object which stays had in it when it was empty.
function cut([string]$text, [string]$path, [int]$kept, [string]$gap) {
  $steps = $path.Split('.')
  for ($n = $steps.Count; $n -gt $kept; $n--) {
    $found = find $text (($steps | Select-Object -First $n) -join '.')
    $member = $found.member
    if ($n -lt $steps.Count -and (members $text $member.word)) { break }
    $i = [array]::IndexOf($found.all, $member)
    $text = if ($i -gt 0) { $text.Substring(0, $found.all[$i - 1].end) + $text.Substring($member.end) }
    elseif ($found.all.Count -gt 1) { $text.Substring(0, $member.key) + $text.Substring($found.all[1].key) }
    else { $text.Substring(0, $found.at + 1) + $(if ($n -eq $kept + 1) { $gap }) + $text.Substring($found.end - 1) }
  }
  $text
}

# within SMALL BIG: whether everything in the one is in the other too.
function within($small, $big) {
  if ($small -is [string] -and $big -is [string]) { return $small.Equals($big) }
  if ($small -isnot [Collections.IDictionary]) { return (to_json $small).Equals((to_json $big)) }
  if ($big -isnot [Collections.IDictionary]) { return $false }
  foreach ($name in names $small) { if (-not $big.Contains($name) -or -not (within $small[$name] $big[$name])) { return $false } }
  $true
}

# What we have set in a file. An entry of the record has its `path`, `now` or `entry` for what we wrote, `was` for what
# stood there, and with that null `kept`, how many of the objects around it are not ours, and `gap`.
function is_entry($one) { $one.Contains('entry') }
function what_we_wrote($one, [string]$key) { if (is_entry $one) { , $one['entry'] } elseif ($one['now'] -ceq '@key') { $key } else { $one['now'] } }
function is_ours([string]$text, $one, [string]$key) {
  $there = value $text $one['path']
  if (is_entry $one) { $there -is [Collections.IDictionary] } else { $there -is [string] -and $there.Equals((what_we_wrote $one $key)) }
}
function without([string]$text, $set, [string]$key) {
  for ($i = $set.Count - 1; $i -ge 0; $i--) {
    $one = $set[$i]
    if (-not (is_ours $text $one $key)) { continue }
    $text = if ($null -eq $one['was']) { cut $text $one['path'] $one['kept'] $one['gap'] } else { put_json $text $one['path'] { $one['was'] } }
  }
  $text
}
function strict([string]$text) { if ($text.Trim()) { [void](parse $text); $text } else { "{}`n" } }

# undo_json FILES FILE TEXT KEY: the text with the old values back. Empty when we have made the file and nothing else is in
# it.
function undo_json($files, [string]$path, [string]$text, [string]$key) {
  $file = $files[$path]
  $text = strict $text
  if (-not $file) { return $text }
  $text = without $text $file['set'] $key
  if ($file['created'] -and -not (members $text 0)) { '' } else { $text }
}

# edit_json FILES TOOL FILE TEXT KEY OLD PAIRS: the text with our values. FILES remembers what they have replaced. KEY is
# what `@key` stands for, and OLD what it was the last time.
function edit_json($files, [string]$tool, [string]$path, [string]$text, [string]$key, [string]$old_key, [string[]]$pairs) {
  $file = if ($files.Contains($path)) { $files[$path] } else { new_entry $tool $path }
  $old = strict $text
  $text = without $old $file['set'] $old_key
  $wanted = @(foreach ($pair in $pairs) {
    if ($pair -cnotmatch '(?s)^([^=+:]+)([+:]?)=(.*)$') { throw "not a pair: $pair" }
    $place, $kind, $now = $matches[1], $matches[2], $matches[3]
    if ($kind -ceq ':') { dictionary path $place entry (from_json $now); continue }
    if ($kind) {
      $there = value $text $place
      if ($null -ne $there -and $there -isnot [string]) { throw 'not a text' }
      $name = $now.Split(':')[0]
      $now = @("$there".Split($newline) | Where-Object { $_.Trim() -and $_.Split(':')[0].Trim().ToLowerInvariant() -cne $name }) + $now -join $newline
    }
    dictionary path $place now $now
  })

  $there = {
    param($one)
    foreach ($before in $file['set']) {
      if ($before['path'] -ceq $one['path'] -and "$($before['now'])".Equals("$($one['now'])") -and (within $before['entry'] $one['entry']) -and (within $one['entry'] $before['entry'])) { return within (what_we_wrote $one $key) (value $old $one['path']) }
    }
    $false
  }
  $all_there = -not ($wanted | Where-Object { -not (& $there $_) })
  $too_much = $file['set'] | Where-Object { $before = $_; (is_ours $old $before $old_key) -and -not ($wanted | Where-Object { $_['path'] -ceq $before['path'] }) }
  if ($all_there -and -not $too_much) { return $old }

  $file['set'] = @(foreach ($one in $wanted) {
    $found = find $text $one['path']
    $one['was'] = if ($found.member) { $text.Substring($found.member.at, $found.member.end - $found.member.at) }
    $one['kept'] = $found.depth
    $one['gap'] = if ($found.all) { '' } else { $text.Substring($found.at + 1, $found.end - $found.at - 2) }
    $written = what_we_wrote $one $key
    $text = put_json $text $one['path'] { param($indent, $step) to_json $written $step $indent }
    $one
  })
  $files[$path] = $file
  $text
}

main @args
} @args
