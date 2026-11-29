# THE OUTLIER — EV Control Tower

Vite, React, and TypeScript control tower for the live Condense streaming API.

Copy `.env.example` to `.env.local` to override the API URL. The default is
`http://localhost:4000`.

```bash
npm install
npm run dev
```

The dashboard reads `/api/snapshot`, subscribes to `/api/stream`, and uses
`/api/agent` for Dispatch AI. Without a running API it displays connection and
empty states rather than fabricated fleet data.

```bash
npm run lint
npm run build
```
