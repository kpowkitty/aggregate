# The Aggregate app. compose.yaml runs it together with its database.
FROM docker.io/library/node:26-slim
WORKDIR /app

# packages first, so they're only installed again when they change
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# node ignores the usual stop signal here, and the app has nothing to save
STOPSIGNAL SIGKILL
CMD ["node", "server317.js"]
