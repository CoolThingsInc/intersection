# What the words of codex.sh cannot say, for connect.ps1. Each function does the same as the one of that name there.

function compose {
  $lines = written $values
  if (taken $run.as) {
    cannot "$(short (settings)) already has a provider or a profile `"$($run.as)`". Add by hand, under another name:" $lines
    return
  }
  # `codex -p NAME` lays the file of that name over config.toml, and config.toml stays as it is.
  toml_file $(if ($how -ceq 'asked') { native "$(folder)/$($run.as).config.toml" } else { settings }) $lines
}

# Whether the person has a provider NAME, a profile of that name, which Codex would find before ours, or providers in a
# form that leaves no place for one more table.
function taken([string]$name) {
  $seen = @{ open = ''; text = $false; table = $false }
  foreach ($line in lines_of (without_ours (settings))) {
    toml_look $seen $line
    if ($seen.text) { continue }
    if ($line -cmatch "^[ \t]*\[[ \t]*`"?(model_providers|profiles)`"?[ \t]*\.[ \t]*`"?$name`"?[ \t]*[\].]") { return $true }
    if ($line -cmatch '^[ \t]*"?model_providers"?[ \t]*[.=]') { return $true }
    if ($line -cmatch "^[ \t]*profile[ \t]*=[ \t]*`"$name`"") { return $true }
  }
  $false
}
