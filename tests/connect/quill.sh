# Quill. Its settings: https://quill.example.com/docs/settings
# shellcheck shell=sh disable=SC2034

title='Quill'
command='quill'
ways='own 1.4 Shows models from {name} as {as}/…'
settings_folder='QUILL_HOME ~/.config/quill'
settings_file='settings.json'
under='providers'
values='providers.{as}.url={url}
providers.{as}.keyFile={key}
model={as}/{model}'
asks='own ask --model {as}/{try} {question}'
