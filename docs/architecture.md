# Architecture

## The whole system

```mermaid
flowchart LR
  Customer --> Website
  Seller --> Website
  Admin --> Website
  subgraph frontend
    Website[Pages and features] --> Services[services]
    Services --> Mocks[(Sample data, for now)]
  end
  Services -. later .-> Backend
  subgraph backend [backend, later]
    Backend[Accounts, orders, uploads] --> Database[(PostgreSQL)]
  end
  Customer -. order message and payment slip .-> WhatsApp
  WhatsApp -. checked by hand .-> Admin
```

## Technology

| Part    | Choice                           | Why                                                |
| ------- | -------------------------------- | -------------------------------------------------- |
| Website | Next.js 16, React 19, TypeScript | Fast pages, and one language for the whole site.   |
| Styles  | Tailwind CSS 4                   | One shared set of colours, fonts and spacing.      |
| Checks  | ESLint, Prettier, Vitest         | Format, code rules and tests run with one command. |
| Backend | Decided when that phase starts   | Not needed while the site uses sample data.        |

## Folders

```
Ceylon-Living/
├── frontend/
│   ├── src/
│   │   ├── app/          page addresses only, very small files
│   │   ├── features/     one folder per task
│   │   ├── components/   parts every page shares: header, footer, icons
│   │   ├── services/     the only place that gets or sends data
│   │   ├── mocks/        sample shops, products and people
│   │   └── lib/          small helpers: prices, dates, shared types
│   └── package.json
├── backend/              later
└── docs/
```

## How the parts may use each other

```mermaid
flowchart TD
  app --> features
  app --> components
  app --> services
  features --> components
  features --> services
  components --> services
  services --> mocks
  features --> lib
  components --> lib
  services --> lib
  mocks --> lib
```

Arrows point from the code that uses something to the code it uses. A missing arrow means "not allowed".

## Rules

1. **One task, one folder.** To change the cart, open `features/cart`.
2. **Pages stay small.** A file in `app/` only names the address and shows a feature.
3. **Only `services/` touches data.** Nothing else may read `mocks/`.
4. **Shared code never uses a feature.** `components/`, `services/` and `lib/` stay independent.
5. **Settings are not hard-coded.** The admin's WhatsApp number, for example, is read through a service.

ESLint blocks code that breaks rule 3 or 4. Rules 1, 2 and 5 are checked in review.

## Example: showing the product page

1. `app/p/[productSlug]/page.tsx` receives the address and shows the product feature.
2. `features/product/` draws the page and asks `services/catalogue.ts` for the product.
3. `services/catalogue.ts` reads the sample data today, and the backend later.

Only step 3 changes when the backend arrives.

## Example: ordering on WhatsApp

1. The customer presses "Buy now", or checks out the cart, and gives a delivery address. No account is needed.
2. `services/orders.ts` works out the price, checks the stock and saves the order as "waiting for payment".
3. WhatsApp opens with the order number, items and total (`lib/whatsapp.ts`). The address is never in the message.
4. The customer sends the message, pays by bank transfer and sends the payment slip.
5. An admin checks the bank account, then presses "Payment received" on the Payments page (`features/admin`).
6. The maker sees the order for the first time, accepts it and sends it.

An admin sets the WhatsApp number on the Settings page. Without a number, the site takes no orders.

## Security

The demo has no real sign-in: anyone can choose a demo account, even the admin. So demo sign-in is off on a published
site, unless `ENABLE_DEMO_LOGIN=true` is set, and the demo must not be used for real orders or real customer details.
The data is kept in memory and starts again when the site restarts. The backend must:

- check who the person is, and their role, on the server for every action;
- take prices, stock and totals from the database, never from the browser;
- let only admins change the WhatsApp number or mark an order as paid, and record who did it;
- keep passwords, keys and bank details out of this repository.
