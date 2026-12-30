#!/bin/sh
# Takes the connection to the gateway off this computer. The connect script knows what it wrote, so it does the work.

main() {
  script=$(curl -fsS '{host}/connect') || exit 1
  # In the place of this shell: with two of them, one would be gone at a Ctrl-C while the other still tidies up.
  exec sh -s -- undo "$@" <<END
$script
END
}

main "$@"
