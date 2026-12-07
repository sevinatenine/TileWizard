#!/usr/bin/env bash
# Usage: ./gen-map.sh [directory] > map.json
# Key:   Topfolder/name            (nested folders and extension dropped, "_" -> " ", first letter capitalized)
# Value: topfolder/.../name.webp   (real relative path, URL-encoded: " " -> %20, "%" -> %25, ...)

set -euo pipefail

dir="${1:-.}"
dir="${dir%/}"

esc() {                      # escape backslashes and double quotes for JSON
    local s=${1//\\/\\\\}
    s=${s//\"/\\\"}
    printf '%s' "$s"
}

urlenc() {                   # percent-encode everything except A-Z a-z 0-9 . ~ _ - and /
    local LC_ALL=C
    local s="$1" out="" c h i
    for (( i=0; i<${#s}; i++ )); do
        c="${s:i:1}"
        case "$c" in
            [a-zA-Z0-9.~_/-]) out+="$c" ;;
            *) printf -v h '%%%02X' "'$c"; out+="$h" ;;
        esac
    done
    printf '%s' "$out"
}

declare -A seen
first=1

echo "{"
while IFS= read -r -d '' f; do
    rel="${f#"$dir"/}"       # path relative to the directory
    file="${rel##*/}"        # file name
    name="${file%.*}"        # file name without extension

    if [[ "$rel" == */* ]]; then
        key="${rel%%/*}/$name"   # top subfolder + name
    else
        key="$name"              # file directly in the directory
    fi

    key="${key//_/ }"            # underscores -> spaces in the key
    key="${key^}"                # capitalize first letter
    value="$(urlenc "$rel")"     # URL-encode the path

    if [[ -n "${seen[$key]:-}" ]]; then
        echo "warning: duplicate key '$key' ($rel skipped, kept ${seen[$key]})" >&2
        continue
    fi
    seen[$key]="$rel"

    (( first )) || echo ","
    first=0
    printf '  "%s": "%s"' "$(esc "$key")" "$(esc "$value")"
done < <(find "$dir" -type f ! -name '.*' -print0 | LC_ALL=C sort -z)
echo
echo "}"