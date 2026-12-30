#!/bin/sh
# Makes the work in this repository count as a project. The gateway fills in the project's id. The connect script knows
# how to edit the files, so it does the work.

main() {
  script=$(curl -fsS '{host}/connect') || exit 1
  # In the place of this shell: with two of them, one would be gone at a Ctrl-C while the other still tidies up.
  exec sh -s -- project '{code}' "$@" <<END
$script
END
}

main "$@"
