FROM node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498
WORKDIR /app

RUN apk upgrade --no-cache && apk add --no-cache tzdata

COPY package*.json ./
RUN npm ci --omit=dev \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn* \
              /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/yarn /usr/local/bin/yarnpkg /usr/local/bin/corepack \
              /root/.npm

COPY --chown=node:node . .

ENV TZ=Asia/Ho_Chi_Minh
ENV NODE_OPTIONS="--max-old-space-size=192"
ENV MQTT_BROKER_URL=mqtt://mosquitto:1883
ENV MQTT_PER_DEVICE_AUTH=true
ENV API_BASE_URL=http://backend:8080
ENV ADMIN_USERNAME=admin
ENV DEFAULT_SCENARIO=demo
ENV SIM_INTERVAL_MS=2000
ENV FORCE_REMOTE=false

USER node

CMD ["node", "src/index.js"]
