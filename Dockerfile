FROM node:22-alpine

# git is the integration substrate; OpenSSH is the client of the remote server
# control and sshpass feeds a password from the environment (never from argv).
RUN apk add --no-cache git openssh-client sshpass && git --version && ssh -V

WORKDIR /app

COPY package.json ./
COPY . .

ENV NODE_ENV=production
ENV PORT=8080
ENV DATA_DIR=/app/data

RUN mkdir -p /app/data && git config --global user.email "factory@localhost" && git config --global user.name "Software Factory" && git config --global init.defaultBranch mission

EXPOSE 8080

CMD ["node", "server/index.js"]
