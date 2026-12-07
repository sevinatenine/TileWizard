#!/usr/bin/env bash
set -eu

dir="${1:?usage: gen-map.sh <directory>}"
dir="${dir%/}"

# JSON-escape backslashes and double quotes
esc() {
    local s="$1"
    s="${s//\\/\\\\}"
    s="${s//\"/\\\"}"
    printf '%s' "$s"
}

# Percent-encode everything except unreserved chars and "/"
urlenc() {
    local LC_ALL=C s="$1" out="" c hex i
    for (( i = 0; i < ${#s}; i++ )); do
        c="${s:i:1}"
        case "$c" in
            [a-zA-Z0-9._~/-]) out+="$c" ;;
            *) printf -v hex '%%%02X' "'$c"; out+="$hex" ;;
        esac
    done
    printf '%s' "$out"
}

size_re='^(.*)[_ -]([0-9]+)[xX]([0-9]+)$'
first_entry=1
seen_keys=$'\n'   # newline-delimited set (bash 3.2 has no associative arrays)

echo "{"
while IFS= read -r -d '' f; do
    rel="${f#"$dir"/}"
    file="${rel##*/}"
    name="${file%.*}"

    w=1; h=1
    if [[ "$name" =~ $size_re ]]; then
        name="${BASH_REMATCH[1]}"
        w=$((10#${BASH_REMATCH[2]}))
        h=$((10#${BASH_REMATCH[3]}))
    fi

    if [[ "$rel" == */* ]]; then
        key="${rel%%/*}/$name"
    else
        key="$name"
    fi

    key="${key//_/ }"
    key="$(printf '%s' "${key:0:1}" | tr '[:lower:]' '[:upper:]')${key:1}"
    value="$(urlenc "$rel")"

    if [[ "$seen_keys" == *$'\n'"$key"$'\n'* ]]; then
        echo "warning: duplicate key '$key' ($rel skipped)" >&2
        continue
    fi
    seen_keys+="$key"$'\n'

    (( first_entry )) || echo ","
    first_entry=0

    if (( w > 1 || h > 1 )); then
        printf '  "%s": { "src": "%s", "w": %d, "h": %d }' "$(esc "$key")" "$(esc "$value")" "$w" "$h"
    else
        printf '  "%s": "%s"' "$(esc "$key")" "$(esc "$value")"
    fi
done < <(find "$dir" -type f -iname '*.webp' -print0 | LC_ALL=C sort -z)
echo
echo "}"