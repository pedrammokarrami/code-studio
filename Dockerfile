FROM node:22-alpine

# git is the integration substrate; OpenSSH is the client of the remote server
# control and sshpass feeds a password from the environment (never from argv).
# python3 runs the Replica tools in tools/replica, which are standard library only.
RUN apk add --no-cache git openssh-client sshpass python3 && git --version && ssh -V && python3 --version

WORKDIR /app

COPY package.json ./
COPY . .

ENV NODE_ENV=production
ENV PORT=8080
ENV DATA_DIR=/app/data
# The real AIGAMERIA backend: the lists it owns are read from it, not from a
# copy kept here. Set the address empty to keep the preview to its own store.
ENV AIGAMERIA_BACKEND_URL=https://aigameria.com

RUN mkdir -p /app/data && git config --global user.email "factory@localhost" && git config --global user.name "Software Factory" && git config --global init.defaultBranch mission

EXPOSE 8080

# One port: NOVA TIDE's page, API, sockets and database at /social/, /api/v1/
# and /ws/social/, and the factory server behind it on the same origin.
CMD ["node", "server/social/edge.js"]
