# Claude Code. Its settings: https://code.claude.com/docs/en/settings and https://code.claude.com/docs/en/env-vars
# shellcheck shell=sh disable=SC2034

title='Claude Code'
command='claude'
ways='always 0 Goes through {name}, not your Claude sign-in'
undone='Claude Code uses your own sign-in again.'

settings_folder='CLAUDE_CONFIG_DIR ~/.claude'
settings_file='settings.json'
# The file holds a second copy of the key: with `apiKeyHelper` Claude Code tries a refusal eight times and never shows it. `/model` keeps its choice
# under the name `model`, so a person can still pick another one. A variable would win over that.
# It takes a model it does not know for one with a million tokens, and the conversation would break in the middle. What
# stands in for Opus gets the million all the same, unless that is switched off. Real Claudes would lose it too.
values='env.ANTHROPIC_BASE_URL={url}
env.ANTHROPIC_AUTH_TOKEN=@key
model={model}
env.ANTHROPIC_DEFAULT_OPUS_MODEL={opus}
env.ANTHROPIC_DEFAULT_SONNET_MODEL={sonnet}
env.ANTHROPIC_DEFAULT_HAIKU_MODEL={haiku}
env.CLAUDE_CODE_MAX_CONTEXT_TOKENS={context}
context?foreign?env.CLAUDE_CODE_DISABLE_1M_CONTEXT=1'
asks='always -p --model {try} {question}'

in_repository='.claude/settings.json'
project_file='.claude/settings.json'
project_values='env.ANTHROPIC_CUSTOM_HEADERS+=x-ix-project: {project}'
