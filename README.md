# CeyLiving

An online marketplace where independent Sri Lankan makers sell handmade crafts directly to customers.

See [the architecture](docs/architecture.md).

## Run the website

You need Node.js 22 and Docker Desktop.

```bash
npm install
npm run setup
npm run dev
```

`npm run setup` starts the local database and adds the sample people, shops and orders. It is needed once, and again after the tables
change or Docker was closed.

Then open http://localhost:3000. On the sign-in page, choose a demo account, or create your own: the emails the site
sends arrive at http://localhost:8026.

`npm run check` runs the format, code, type and test checks. The database must be running.
