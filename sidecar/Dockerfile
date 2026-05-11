# Multi-stage: build the TS, then ship a slim runtime image.

FROM node:22-alpine AS builder
WORKDIR /app
COPY ../sdk-typescript /sdk-typescript
COPY package.json tsconfig.json ./
COPY src ./src
RUN npm install --no-audit --no-fund && npm run build

FROM node:22-alpine
WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./

# Default config path; override at run time with -v $(pwd)/tollwicket.yaml:/config.yaml
ENV TOLLWICKET_CONFIG=/config.yaml

EXPOSE 8080
ENTRYPOINT ["node", "dist/index.js"]
