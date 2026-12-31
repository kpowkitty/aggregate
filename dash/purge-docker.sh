#!/usr/bin/env bash
# Remove Aggregate's containers and images. Keeps the database volume, which
# holds your linked banks, and leaves other projects alone.
cd "$(dirname "$0")" && docker compose down --rmi local
