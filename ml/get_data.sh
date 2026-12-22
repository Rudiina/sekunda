#!/bin/sh
# Downloads the open datasets into $SEKUNDA_DATA (default /tmp/d). About 135 MB.
set -e; D=${SEKUNDA_DATA:-/tmp/d}; mkdir -p "$D/pn" "$D/eq" "$D/har/x"
curl -L https://codeload.github.com/AI4EPS/PhaseNet/tar.gz/refs/heads/master | tar xz -C "$D/pn" --strip-components=1
curl -L https://codeload.github.com/smousavi05/EQTransformer/tar.gz/refs/heads/master | tar xz -C "$D/eq" --strip-components=1
curl -L https://codeload.github.com/MaxBenChrist/human-activity-dataset/tar.gz/refs/heads/master | tar xz -C "$D/har" --strip-components=1
unzip -qo "$D/har/UCI HAR Dataset.zip" -d "$D/har/x"
