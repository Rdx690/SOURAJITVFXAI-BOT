FROM node:20-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    git ffmpeg python3 make g++ ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev --legacy-peer-deps
COPY . .

ENV PORT=8000
EXPOSE 8000
VOLUME ["/app/data"]
CMD ["npm", "start"]
