#!/usr/bin/env bash
# Advisory only. Exit 0: scanned (with or without suggestions); 2: input or scanner error.
set -eu
if (( $# == 0 )); then
  echo "usage: $0 FILE.md ..." >&2
  exit 2
fi
for file in "$@"; do
  if [[ ! -f $file || ! -r $file ]]; then
    echo "cannot read $file" >&2
    exit 2
  fi
done

for file in "$@"; do
  DOC_FILE="$file" awk '
    function suggest(reason) {
      printf "%s:%d: %s [%s]\n", ENVIRON["DOC_FILE"], NR, reason, $0
    }
    function prose(text) {
      # Keep link labels. Mask inline code, destinations and bare URLs.
      gsub(/``([^`]|`[^`])*``|`[^`]*`/, " ", text)
      gsub(/\]\([^)]*\)/, "]", text)
      gsub(/https?:\/\/[^[:space:]]+/, " ", text)
      return " " tolower(text) " "
    }
    { sub(/\r$/, "") }
    NR == 1 && $0 == "---" { front = 1; next }
    front && $0 == "---" { front = 0; next }
    front && !/^(title|seoTitle|description):/ { next }
    match($0, /^[ \t]*(```+|~~~+)/) {
      mark = substr($0, 1, RLENGTH)
      rest = substr($0, RLENGTH + 1)
      sub(/^[ \t]*/, "", mark)
      if (!length(fence)) fence = mark
      else if (index(mark, fence) == 1 && rest ~ /^[ \t]*$/) fence = ""
      next
    }
    length(fence) { next }
    {
      line = prose($0)
      if (line ~ /[^[:alnum:]_](unlock the power|take your tests to the next level|seamless(ly)?|effortless(ly)?|supercharge|game.changing)[^[:alnum:]_]/)
        suggest("What behavior supports this claim?")
      if (line ~ /[^[:alnum:]_](let.s dive in|imagine you.re building|in today.s development landscape|it.s important to note|as you can see|under the hood|in summary|that.s it!|happy testing)[^[:alnum:]_]/)
        suggest("Would the fact make a clearer opening or ending?")
      if (line ~ /[^[:alnum:]_](simply|just|obviously|trivially)[^[:alnum:]_]/)
        suggest("Check for a hidden prerequisite or a precise qualifier.")
      if (line ~ /[^[:alnum:]_](click here|learn more|this link)[^[:alnum:]_]/)
        suggest("Name the destination or decision.")
    }
  ' < "$file" || exit 2
done
