FROM node:20-alpine
WORKDIR /app
COPY condense-hackathon/simulator/package*.json ./
RUN npm install --omit=dev
COPY condense-hackathon/simulator/index.js ./
CMD ["node", "index.js"]