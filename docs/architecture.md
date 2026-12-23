# Architecture

## The whole system

```mermaid
flowchart LR
  Customer --> Website
  Seller --> Website
  Admin --> Website
  subgraph frontend
    Website[Pages and features] --> Services[services]
    Services --> Mocks[(Sample shops and orders, for now)]
  end
  Services --> Accounts
  subgraph backend
    Accounts[Accounts] --> Database[(PostgreSQL)]
    Database --> Worker[Worker]
  end
  Worker --> Emails
  Customer -. order message and payment slip .-> WhatsApp
  WhatsApp -. checked by hand .-> Admin
```

## Technology

| Part     | Choice                           | Why                                                       |
| -------- | -------------------------------- | --------------------------------------------------------- |
| Website  | Next.js 16, React 19, TypeScript | Fast pages, and one language for the whole site.          |
| Styles   | Tailwind CSS 4                   | One shared set of colours, fonts and spacing.             |
| Checks   | ESLint, Prettier, Vitest         | Format, code rules and tests run with one command.        |
| Database | PostgreSQL 17, Prisma            | Dependable, and offered by both Azure and AWS.            |
| Accounts | Better Auth                      | Tested sign-in, passkeys and sessions instead of our own. |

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
├── backend/
│   ├── prisma/           tables, their changes over time, sample people
│   ├── src/
│   │   ├── accounts/     sign-up, sign-in, two steps, sessions, people
│   │   ├── security/     limits on attempts, "are you a person" check
│   │   ├── email/        the emails and the list of emails to send
│   │   ├── config.ts     every setting
│   │   └── worker.ts     sends the emails, clears out old data
│   └── docker-compose.yml  the database for this computer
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
  services --> backend
  features --> lib
  components --> lib
  services --> lib
  mocks --> lib
```

Arrows point from the code that uses something to the code it uses. A missing arrow means "not allowed".

## Where do I change this?

Folders are inside `frontend/src/`, unless they start with `backend/`.

| To change                                 | Open                                                         | Its data and rules                                     |
| ----------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------ |
| Home page                                 | `features/home`                                              | `services/catalogue.ts`                                |
| Shop, category and search pages, filters  | `features/catalogue`                                         | `services/catalogue.ts`, `lib/catalogue.ts`            |
| Product page, "Buy now"                   | `features/product`                                           | `services/catalogue.ts`                                |
| Reviews, questions, reports               | `features/reviews`, `features/questions`, `features/reports` | `services/community*.ts`                               |
| Cart                                      | `features/cart`                                              | `services/cart.ts`                                     |
| Checkout, WhatsApp message                | `features/checkout`, `lib/whatsapp.ts`                       | `services/orders.ts`                                   |
| Maker list, a shop's public page          | `features/shop`                                              | `services/catalogue.ts`                                |
| Applying to open a shop                   | `features/apply`                                             | `services/application*.ts`                             |
| Seller pages: items, orders, shop profile | `features/seller`                                            | `services/shop*.ts`, `services/order*.ts`              |
| Custom requests and quotes                | `features/requests`                                          | `services/request*.ts`                                 |
| Customer account pages                    | `features/account`                                           | `services/account*.ts`                                 |
| Admin pages                               | `features/admin`                                             | `services/moderation*.ts`, `payment*`, `payout*`       |
| WhatsApp number                           | the Settings page of the site, as an admin                   | `services/settings*.ts`                                |
| Sign-in, sign-up, passwords               | `features/sign-in`                                           | `services/session*.ts`, `backend/src/accounts`         |
| Two-step sign-in, passkeys                | `features/account`                                           | `services/security-actions.ts`, `backend/src/accounts` |
| Emails                                    | `backend/src/email/templates.ts`                             | `backend/src/email`                                    |
| Database tables                           | `backend/prisma/schema.prisma`                               |                                                        |
| Secrets and other settings                | `.env.example`                                               | `backend/src/config.ts`                                |
| About, help and "sell with us" text       | `features/information`                                       |                                                        |
| Header, footer, menus                     | `components/layout`                                          |                                                        |
| Buttons, fields, dialogs, tables          | `components/forms`, `components/ui`                          |                                                        |
| Colours, fonts                            | `app/globals.css`                                            |                                                        |
| Commission, delivery fee, time limits     | `lib/config.ts`                                              |                                                        |
| Categories, districts                     | `lib/categories.ts`, `lib/districts.ts`                      |                                                        |
| What a form accepts                       | `lib/validation`                                             |                                                        |
| Sample shops and items                    | `mocks`                                                      |                                                        |

In `services/`, `orders.ts` reads and `order-actions.ts` changes. The other pairs work the same way.

## Adding a page

1. Put the page in the folder of its task, for example `features/cart/gift-page.tsx`.
2. Get its data through a function in `services/`.
3. Add the address: `app/gift/page.tsx`, one line that shows the page.
4. Run `npm run check`.

## Rules

1. **One task, one folder.** To change the cart, open `features/cart`.
2. **Pages stay small.** A file in `app/` only names the address and shows a feature.
3. **Only `services/` touches data.** Nothing else may use `mocks/` or `backend/`.
4. **Shared code never uses a feature.** `components/`, `services/` and `lib/` stay independent.
5. **Settings are not hard-coded.** The admin's WhatsApp number, for example, is read through a service.

ESLint blocks code that breaks rule 3 or 4. Rules 1, 2 and 5 are checked in review.

## Example: showing the product page

1. `app/p/[productSlug]/page.tsx` receives the address and shows the product feature.
2. `features/product/` draws the page and asks `services/catalogue.ts` for the product.
3. `services/catalogue.ts` reads the sample data today, and the database later.

Only step 3 changes then.

## Example: ordering on WhatsApp

1. The customer presses "Buy now", or checks out the cart, and gives a delivery address. No account is needed.
2. `services/orders.ts` works out the price, checks the stock and saves the order as "waiting for payment".
3. WhatsApp opens with the order number, items and total (`lib/whatsapp.ts`). The address is never in the message.
4. The customer sends the message, pays by bank transfer and sends the payment slip.
5. An admin checks the bank account, then presses "Payment received" on the Payments page (`features/admin`).
6. The maker sees the order for the first time, accepts it and sends it.

An admin sets the WhatsApp number on the Settings page. Without a number, the site takes no orders.

## Who may do what

| Person   | May                                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------------ |
| Visitor  | Look around, and order on WhatsApp.                                                                    |
| Customer | Also follow orders, review what arrived, ask questions, and apply to open a shop.                      |
| Seller   | Manage only their own shop, items and orders.                                                          |
| Admin    | Decide on applications, items and reports; suspend shops and people; confirm payments; record payouts. |

A person becomes a seller only when an admin approves the application. The new shop goes live after its profile, first
item and payout account are filled in, and its first items wait for an admin too. `services/marketplace.test.ts` checks
this from application to delivery.

## Accounts

Accounts are real and stay in the database. Shops, items, orders and photos are still sample data in memory: they start
again when the site restarts, and move to the database next.

1. A form in `features/sign-in` calls an action in `services/session-actions.ts`.
2. The action checks what was typed and calls one function of `backend/src/accounts/index.ts`.
3. The backend checks the limits, the password and the second step, and answers with a session cookie.

Emails are saved first and sent a moment later by `backend/src/worker.ts`, which must run next to the website.

The first admin of a new site signs up and confirms their email. Then run
`npm run make-admin -w backend -- their@email.com`.

## Changing the database

1. Change `backend/prisma/schema.prisma`.
2. Run `npx prisma migrate dev --name what_changed` in `backend/`. It writes the new step in `prisma/migrations`.
3. Never change a migration that is already on GitHub. Add another one.

## Security

- **Passwords:** at least 10 characters, and not one from a known data breach. Only a hash is stored.
- **Two steps:** sellers and admins need an authenticator app or a passkey before anything of theirs opens.
- **Sessions:** end after 7 days without use and 30 days in total; for admins after 2 and 12 hours. A new password, a new
  role or a new second step signs the person out elsewhere.
- **Limits:** 5 tries per email and 30 per visitor in 15 minutes. After 3 wrong passwords comes a "person" check.
- **No hints:** no answer shows a stranger whether an email has an account.
- **Closed by default:** browsers can call only the addresses listed in `backend/src/accounts/http.ts`.
- **Database:** the website's user can change rows, but not tables. Network addresses are stored only as codes.
- **Settings:** a published site doesn't start with a missing or local-only value (`backend/src/config.ts`).
- **Demo accounts:** work only in development, on this computer.

Rules for all new code: check the person and their role on the server for every action; take prices, stock and totals from
our own data, never from the browser; keep passwords, keys and bank details out of this repository.
