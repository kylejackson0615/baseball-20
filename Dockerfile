FROM node:22-slim
WORKDIR /app
COPY . .
RUN mkdir -p var && chown node var
USER node
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server/index.js"]
