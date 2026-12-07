# Linux bench image: same fonts as plotly.js uses for its baseline images (see plotly.js .github/scripts/env_image.sh)
FROM node:22-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends \
      fonts-liberation2 fonts-open-sans fonts-noto-cjk fonts-noto-color-emoji fonts-dejavu-core fontconfig \
    && rm -rf /var/lib/apt/lists/*
COPY .cache/plotlyjs/.github/fonts/ /usr/share/fonts/plotly-ci/
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
