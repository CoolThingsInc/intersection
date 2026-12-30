# What the words of opencode.sh cannot say, for connect.ps1. Each function does the same as the one of that name there.

# OpenCode reads the second after the first, so whatever is set there wins.
function settings { native "$(folder)/opencode.json"; native "$(folder)/opencode.jsonc" }

function notes {
  if ($how -ceq 'own' -and (older $work.version 2.6)) {
    "OpenCode $($work.version) does not ask $($run.here) for its models, so new ones come when you run this line again. OpenCode 2.6 does."
  }
}

function compose {
  $path, $second = settings
  $clash = ''
  $base = try { from_json (without_ours $path) } catch { }
  $model = given model
  $offer = given offer
  $pairs = @(if ($how -ceq 'own') {
    if (taken $run.as) { $clash = $run.as }
    "providers.$($run.as):=$(own_entry)"
    if ($model) { $model = "$($run.as)/$model" }
    if ($offer) { $offer = "$($run.as)/$offer" }
  } else {
    foreach ($id in -split (given providers)) {
      if (in_second $id) { $clash = $id }
      $place = if (old_format $base $id) { "provider.$id.options" } else { "providers.$id.settings" }
      written $values @{ place = $place; address = $(if ($id -ceq 'openai') { given url } else { given messages_url }) }
    }
  })
  # Nobody has chosen a main model. It stays what it is, and only who has nothing else in OpenCode gets ours.
  if (-not $model -and -not (has_own)) {
    $set_by_us = try { plain (at (from_json (text_of $path)) model) } catch { }
    $model = if (still_there $set_by_us) { $set_by_us } else { $offer }
  }
  if ($model) { $pairs += "model=$model" }
  if ($clash) {
    cannot "your settings in $(short (folder)) describe a provider `"$clash`" already. Add by hand:" (example $pairs)
    return
  }
  json_file $path $pairs
}

function own_entry {
  $kind = @{}
  foreach ($line in written $kinds) { $format, $words = $line -split ' ', 2; $kind[$format] = $words }
  $all = at $run.access models
  written $entry @{ models = @(foreach ($id in names $all) { "$(quote $id):{$($kind[$all[$id]])}" }) -join ',' }
}

# old_format SETTINGS PROVIDER: whether it is described there in the format of OpenCode 1. Such an entry is hidden as a
# whole by one in the new format, so ours goes into it.
function old_format($all, [string]$id) { $null -ne (at $all provider, $id) }

function taken([string]$name) {
  $path = @(settings)[0]
  $null -ne (theirs $path "providers.$name") -or $null -ne (theirs $path "provider.$name") -or (in_second $name)
}
# in_second PROVIDER: whether opencode.jsonc describes it.
function in_second([string]$id) { "$(text_of @(settings)[1])" -cmatch "`"$id`"\s*:" }

# Whether the person has models in OpenCode without us: a main one in the settings, or any besides the free ones that
# OpenCode itself gives to everybody. It is asked with the settings as they are without ours.
function has_own {
  if ((plain (at $base model)) -or "$(text_of $second)" -cmatch '"model"\s*:') { return $true }
  $config = native "$(own_temporary)/config"
  $there = native "$config/opencode"
  [void][IO.Directory]::CreateDirectory($there)
  [IO.File]::WriteAllText((native "$there/opencode.json"), $(if ($null -ne $base) { to_json $base } else { '' }))
  if ([IO.File]::Exists($second)) { [IO.File]::Copy($second, (native "$there/opencode.jsonc"), $true) }
  $said = (quietly opencode 'models', '--standalone' $config @{ XDG_CONFIG_HOME = $config; OPENCODE_CONFIG_DIR = '' }).text
  [bool]($said.Split($newline) -clike '*/*' -cnotlike 'opencode/*')
}

function repository {
  $path = native "$root/opencode.json"
  if (-not [IO.File]::Exists($path) -and -not (set_up_before opencode)) { return }
  $all = try { from_json (text_of $path) } catch { }
  # The file is for everybody who has the repository, and the same models have these names for one or the other.
  json_file $path @(foreach ($id in $run.as, 'anthropic', 'openai') {
    "$(if (old_format $all $id) { "provider.$id.options" } else { "providers.$id" }).headers.x-ix-project=$($run.project)"
  })
  'opencode.json'
}
