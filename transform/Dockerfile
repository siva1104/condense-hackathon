FROM node:20-alpine
WORKDIR /app
COPY condense-hackathon/transform/package*.json ./
RUN npm install --omit=dev
COPY condense-hackathon/transform/index.js ./
CMD ["node", "index.js"]