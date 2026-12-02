FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
COPY server ./server
COPY --from=builder /app/dist ./dist
ENV NODE_ENV=production
USER node
EXPOSE 8080
CMD ["node", "server/server.mjs"]
