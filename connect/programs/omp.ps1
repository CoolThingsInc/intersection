# What the words of omp.sh cannot say, for connect.ps1. Each function does the same as the one of that name there.

function inspect { $work.folder = (quietly omp 'config', 'path').text.Split($newline)[-1].Trim() }
function folder { if ($work.folder -and [IO.Path]::IsPathRooted($work.folder)) { $work.folder } else { native "$($run.home)/.omp/agent" } }

function settings {
  $yml, $yaml = foreach ($end in 'yml', 'yaml') { native "$(folder)/models.$end" }
  if ([IO.File]::Exists($yaml) -and -not [IO.File]::Exists($yml)) { $yaml } else { $yml }
}

function notes {
  if ($how -ceq 'own' -and (older $work.version 19.1)) {
    "omp $($work.version) does not ask $($run.here) what a model can do, so new ones get no pictures, no effort and short answers. omp 19.1 does."
  }
}

function compose {
  $path = settings
  $old = native "$(folder)/models.json"
  if (-not [IO.File]::Exists($path) -and [IO.File]::Exists($old)) { cannot "$(short $old) is in the old format. Start omp once and run the line again."; return }
  $lines = if ($how -ceq 'own') {
    # YAML takes a name like `on` for something else, so it is in quotes.
    written $values @{ id = "`"$($run.as)`""; address = given url; format = 'openai-responses'; listed = 'true' }
  } else {
    foreach ($id in -split (given providers)) {
      if ($id -ceq 'openai') { written $values @{ id = $id; address = given url; format = 'openai-responses' } } else { written $values @{ id = $id; address = given messages_url } }
    }
  }
  yaml_file $path $under $lines
  if (-not $work.skip) { roles }
}

# ---- The main model and the one for small tasks. They are in omp's other file, among everything else a person has set
# there, so omp itself changes them, in a copy of the file. Version 18 throws the person's comments away as it does so:
# the record keeps the old text, and `undo` brings it back as long as nobody has changed the file since.

function roles {
  $path = native "$(folder)/config.yml"
  $text = text_of $path
  $set_by_us = if ($work.files.Contains($path)) { main_role (read_roles $text) }
  $before = if ($null -ne $text) { take_out $path } else { '' }
  $now = read_roles $before
  $model, $fast, $offer = foreach ($field in 'model', 'fast', 'offer') { $said = given $field; if ($said -and $how -ceq 'own') { "$($run.as)/$said" } else { $said } }
  # Nobody has chosen a main model. It stays what it is, and only who has nothing else in omp gets ours.
  if (-not $model -and -not (main_role $now)) {
    if (still_there $set_by_us) { $model = $set_by_us } elseif (-not (has_own)) { $model = $offer }
  }
  $pairs = @(if ($model) { "value.default=$model" }; if ($fast) { "value.smol=$fast" })
  if (-not $pairs) { return }
  try { $new = edit_json $work.record omp $path $now '' '' $pairs } catch { return }
  becomes $path (write_roles $new) $text
  $work.slots[-1].before = $before
}

# Whether omp has models without us. The one inside macOS is always there and does not count.
function has_own {
  $file = open_file (settings)
  $ours = foreach ($line in lines_of (split_yaml $file.text (known_lines)).ours) { yaml_name $line.Trim() }
  foreach ($found in [regex]::Matches((quietly omp 'models', '--json').text, '"provider" *: *"([^"]*)"')) {
    if (@('apple', $run.as) + $ours -cnotcontains $found.Groups[1].Value) { return $true }
  }
  $false
}

# read_roles TEXT: the roles in it, as omp tells them. It takes the copy for its own settings.
function read_roles([string]$text) {
  $work.copy = native "$(own_temporary)/omp"
  [void][IO.Directory]::CreateDirectory($work.copy)
  [IO.File]::WriteAllBytes((native "$($work.copy)/config.yml"), $utf8.GetBytes($text))
  # Nothing is set in an empty file, and omp takes a moment to say so.
  if ($text.Trim()) { in_copy 'config', 'get', 'modelRoles', '--json' } else { '{"value":{}}' }
}
function main_role([string]$roles) { value $roles value.default }
# write_roles JSON: those into the copy, and its text.
function write_roles([string]$json) {
  $roles = to_json (value $json value)
  [void]$(if ($roles -ceq '{}') { in_copy 'config', 'reset', 'modelRoles' } else { in_copy 'config', 'set', 'modelRoles', $roles })
  read_text (native "$($work.copy)/config.yml")
}
function in_copy([string[]]$words) { (quietly omp $words $work.copy @{ PI_CODING_AGENT_DIR = $work.copy }).text }

function take_out([string]$path) {
  if ($path -cnotmatch '[\\/]config\.yml$') { return without_ours $path }
  $text = read_text $path
  $entry = $work.files[$path]
  if ($entry -and $null -ne $entry['after'] -and $text.Equals($entry['after'])) { return $entry['before'] }
  # Without omp nobody reads the file, and nobody could change it the way omp wants it.
  if (-not (where_is omp)) { return $text }
  $now = read_roles $text
  $new = undo_json $work.files $path $now ''
  if (-not $now.Equals($new)) { $text = write_roles $new }
  # That is what omp leaves of a file that had nothing else in it.
  if ($text.Trim() -ceq '{}') { '' } else { $text }
}
