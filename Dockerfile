FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY engine engine
COPY server server
COPY public public
RUN mkdir /data && chown node /data
USER node
ENV PORT=8080 SEKUNDA_DATA=/data
EXPOSE 8080
CMD ["node", "server/server.js"]
