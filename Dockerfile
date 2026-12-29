FROM node:26-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.js ./
COPY config ./config
COPY site ./site
COPY public ./public
RUN mkdir data

EXPOSE 3000

CMD ["node", "server.js"]
