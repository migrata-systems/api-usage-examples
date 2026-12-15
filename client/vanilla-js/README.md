# Plain HTML + JavaScript

No framework and no build step. Serve these three files from the same origin as one of the [server examples](../../server/), so `fetch('/api/migrations')` reaches it.

The quickest way is the Node example, which serves this folder when `STATIC_DIR` is set:

```bash
cd ../../server/node-express
STATIC_DIR=../../client/vanilla-js node server.js
```

Then open http://127.0.0.1:3000/.

See the [client README](../README.md) for the flow and the routes.
