FROM node:22-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694
WORKDIR /app

RUN apk add --no-cache tzdata

COPY package*.json ./
RUN npm ci --omit=dev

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
