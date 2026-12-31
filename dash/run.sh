#!/usr/bin/env bash
# Start Aggregate, building it first if anything changed. Needs .env.
cd "$(dirname "$0")" && docker compose up -d --build
