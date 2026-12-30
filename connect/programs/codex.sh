# Codex. Its settings: https://developers.openai.com/codex/config-reference
# shellcheck shell=sh disable=SC2034,SC2154

title='Codex'
command='codex'
ways='default 0 Always goes through {name}
asked 0.132 Goes through {name} only with codex -p {as}'
formerly='model_provider = "intersection"
[model_providers.intersection]'

settings_folder='CODEX_HOME ~/.codex'
settings_file='config.toml'
# Codex takes a model it does not know for one with 272,000 tokens.
values='model_provider = "{as}"
model = {"model"}
model_context_window = {context}
[model_providers.{as}]
name = {"here"}
base_url = "{url}"
wire_api = "responses"
auth = {print}'
asks='default exec --ephemeral --skip-git-repo-check -m {try} {question}
asked -p {as} exec --ephemeral --skip-git-repo-check -m {try} {question}'

in_repository='recognised by the address of the repository, no file'

compose() {
  file=$(settings)
  if taken "$as"; then
    cannot "$(short "$file") already has a provider or a profile \"$as\". Add by hand, under another name:"
    written "$values" >>"$work/skip"
    return 1
  fi
  # `codex -p NAME` lays the file of that name over config.toml, and config.toml stays as it is.
  [ "$how" != asked ] || file=$(dirname "$file")/$as.config.toml
  written "$values" | toml_file "$file"
}

# Whether the person has a provider NAME, a profile of that name, which Codex would find before ours, or providers in a
# form that leaves no place for one more table.
taken() {
  without_ours "$(settings)" | LC_ALL=C awk -v wanted="$1" "$toml_words"'
    { look() }
    text { next }
    $0 ~ "^[ \t]*\\[[ \t]*\"?(model_providers|profiles)\"?[ \t]*\\.[ \t]*\"?" wanted "\"?[ \t]*[].]" { found = 1 }
    /^[ \t]*"?model_providers"?[ \t]*[.=]/ { found = 1 }
    $0 ~ "^[ \t]*profile[ \t]*=[ \t]*\"" wanted "\"" { found = 1 }
    END { exit !found }'
}
