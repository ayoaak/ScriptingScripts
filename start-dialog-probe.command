#!/bin/zsh
set -e
cd -- "${0:A:h}"
exec bash scripts/run-local.sh dialogs
