# Architecture

## The whole system

```mermaid
flowchart LR
  Customer --> Website
  Seller --> Website
  Admin --> Website
  subgraph frontend
    Website[Pages and features] --> Services[services]
  end
  Services --> Accounts
  Services --> Marketplace
  subgraph backend
    Accounts[Accounts] --> Database[(PostgreSQL)]
    Marketplace[Shops, items, orders] --> Database
    Database <--> Worker[Worker]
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
│   │   ├── services/     the only place that talks to the backend
│   │   └── lib/          small helpers: prices, dates, shared types
│   └── package.json
├── backend/
│   ├── prisma/           tables, their changes over time, sample data
│   ├── src/
│   │   ├── accounts/     sign-up, sign-in, two steps, sessions, people
│   │   ├── marketplace/  shops, items, orders, payments, reviews, photos
│   │   ├── security/     limits, encryption, "are you a person" check
│   │   ├── email/        the emails and the list of emails to send
│   │   ├── rules.ts      time limits, and how fees are worked out
│   │   ├── config.ts     every setting
│   │   ├── hosting/      only on a server: gets the database ready, daily backup
│   │   ├── backup.ts     encrypted copies of the database, and bringing one back
│   │   └── worker.ts     sends the emails, cancels unpaid orders, clears out old data
│   └── docker-compose.yml  the database for this computer
├── infra/azure/          what the site needs on Azure
├── scripts/              starts the parts, and puts the site on Azure
├── Dockerfile            the package that runs on a server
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
  services --> backend
  features --> lib
  components --> lib
  services --> lib
  lib -. rules.ts only .-> backend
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
| WhatsApp number, commission, delivery fee | the Settings page of the site, as an admin                   | `services/settings*.ts`                                |
| Categories                                | the Categories page of the site, as an admin                 | `services/categor*.ts`                                 |
| Sign-in, sign-up, passwords               | `features/sign-in`                                           | `services/session*.ts`, `backend/src/accounts`         |
| Two-step sign-in, passkeys                | `features/account`                                           | `services/security-actions.ts`, `backend/src/accounts` |
| Emails                                    | `backend/src/email/templates.ts`                             | `backend/src/email`                                    |
| Database tables                           | `backend/prisma/schema.prisma`                               |                                                        |
| Secrets and other settings                | `.env.example`                                               | `backend/src/config.ts`                                |
| About, help, contact form (WhatsApp)      | `features/information`, `lib/whatsapp.ts`                    |                                                        |
| Header, footer, menus                     | `components/layout`                                          |                                                        |
| Buttons, fields, dialogs, tables          | `components/forms`, `components/ui`                          |                                                        |
| Colours, fonts                            | `app/globals.css`                                            |                                                        |
| Time limits, how often people may act     | `backend/src/rules.ts`                                       | `backend/src/security/attempts.ts`                     |
| Districts                                 | `lib/districts.ts`                                           |                                                        |
| What a form accepts                       | `lib/validation`                                             |                                                        |
| Sample people, shops and items            | `backend/prisma/sample`                                      |                                                        |

In `services/`, `orders.ts` reads and `order-actions.ts` changes. The other pairs work the same way. They check the form
and who sent it, then call the file of the same task in `backend/src/marketplace`, which holds the rules:

| Task                              | In `backend/src/marketplace`                            |
| --------------------------------- | ------------------------------------------------------- |
| What visitors see                 | `catalogue.ts`                                          |
| Applying, shops, items, photos    | `applications.ts`, `shops.ts`, `items.ts`, `photos.ts`  |
| Fees, WhatsApp number, categories | `settings.ts`, `categories.ts`                          |
| Buying, payments, sending         | `checkout.ts`, `payments.ts`, `orders.ts`, `payouts.ts` |
| Reviews, questions, reports       | `community.ts`, `moderation.ts`                         |
| Custom requests                   | `requests.ts`                                           |
| What happens without anyone       | `automatic.ts`                                          |
| Notifications, record of changes  | `messages.ts`                                           |
| Download or delete an account     | `my-data.ts`                                            |

## Adding a page

1. Put the page in the folder of its task, for example `features/cart/gift-page.tsx`.
2. Get its data through a function in `services/`.
3. Add the address: `app/gift/page.tsx`, one line that shows the page.
4. Run `npm run check`.

## Rules

1. **One task, one folder.** To change the cart, open `features/cart`.
2. **Pages stay small.** A file in `app/` only names the address and shows a feature.
3. **Only `services/` touches data.** Nothing else may use `backend/`, except `lib/config.ts` for the shared rules.
4. **Shared code never uses a feature.** `components/`, `services/` and `lib/` stay independent.
5. **Settings are not hard-coded.** The WhatsApp number, the fees and the categories, for example, are read through a service.

ESLint blocks code that breaks rule 3 or 4. Rules 1, 2 and 5 are checked in review.

## Example: showing the product page

1. `app/p/[productSlug]/page.tsx` receives the address and shows the product feature.
2. `features/product/` draws the page and asks `services/catalogue.ts` for the product.
3. `services/catalogue.ts` asks `backend/src/marketplace/catalogue.ts`, and keeps the answer for about a minute.
4. The backend reads active items of active shops from the database.

## Example: ordering on WhatsApp

1. The customer presses "Buy now", or checks out the cart, and gives a delivery address. No account is needed.
2. `backend/src/marketplace/checkout.ts` works out the price, takes the items out of stock and saves the order as
   "waiting for payment".
3. WhatsApp opens with the order number, items and total (`lib/whatsapp.ts`). The address is never in the message.
4. The customer sends the message, pays by bank transfer and sends the payment slip.
5. An admin checks the bank account, then presses "Payment received" on the Payments page (`features/admin`).
6. The maker sees the order for the first time, accepts it and sends it.

An admin sets the WhatsApp number on the Settings page. Without a number, the site takes no orders.

The worker does the rest every few minutes (`automatic.ts`):

- The customer has 24 hours to pay, and staff another 24 hours to check. Then an unpaid order is cancelled and its items
  are for sale again.
- A paid order that the maker doesn't accept within 3 days is cancelled, and appears under "Refunds to send".
- An order counts as delivered 7 days after it was sent, unless the customer confirms it earlier.

## Who may do what

| Person   | May                                                                               |
| -------- | --------------------------------------------------------------------------------- |
| Visitor  | Look around, and order on WhatsApp.                                               |
| Customer | Also follow orders, review what arrived, ask questions, and apply to open a shop. |
| Seller   | Manage only their own shop, items and orders.                                     |
| Admin    | Control the site: see the next part.                                              |

A person becomes a seller only when an admin approves the application. The new shop goes live after its profile, first
item and payout account are filled in, and its first items wait for an admin too. The tests in
`backend/src/marketplace` check this from application to delivery, and `services/permissions.test.ts` checks who may do
what.

### What an admin controls

- **Money:** confirm payments, send refunds, record payouts, and set the commission and delivery fee. An order keeps the
  commission and fee it was placed with.
- **Orders:** find any order, and cancel a shop's part of it until the maker is paid out. The refund then waits on the
  Payments page.
- **Shops and items:** decide on applications, suspend shops, approve, correct or remove items.
- **Categories:** add, change, order and delete them. The items of a deleted category move to another one first. The
  address of a category never changes.
- **People:** mute, ban, give admin access and take it away. There is always at least one admin left.

Every one of these is written to the audit log, which nobody can change.

## Accounts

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

## Building for a real site

`npm run build` reads the shops and items to prepare their pages, so it needs `DATABASE_URL` and a reachable database with
the newest tables. Run `npx prisma migrate deploy` in `backend/` first.

## On Azure

```mermaid
flowchart LR
  Visitor -- https --> Website
  subgraph server [One small server]
    Website
    Worker
  end
  subgraph network [Private network]
    Database[(PostgreSQL)]
  end
  Website --> Database
  Worker --> Database
  Worker -- once a day --> Backups[(Encrypted backups)]
  Vault[Key Vault] -. only the keys it needs .-> Website
  Vault -. .-> Worker
```

- The website and the worker are the same package (`Dockerfile`) with another start command.
- Only the worker has the database owner's password, and nobody can reach the worker from the internet. It changes the
  tables, sends emails and makes the daily backup. The website waits until the tables are ready.
- The database has no public address. Passwords and keys are only in Key Vault.
- While `TESTERS` is filled in, only those people can open the site, after signing in with Microsoft.

| Part, in Central India              | Dollars a month, before tax (December 2026) |
| ----------------------------------- | ------------------------------------------- |
| Server, App Service B1              | 13                                          |
| Database, PostgreSQL B1ms and 32 GB | 22                                          |
| Package storage, Container Registry | 5                                           |
| Keys, backups, private names        | 1 or 2                                      |

To put it online:

1. Copy `infra/azure/settings.example` to `.env.azure` in the main folder and fill it in. Sign in with `az login`.
2. `npm run azure -- create` makes the parts. From here on it costs money.
3. `npm run azure -- secret SMTP-URL`, and the same for `TURNSTILE-SECRET-KEY`.
4. `npm run azure -- release` puts the last commit online. Use it for every new version too.

`npm run azure -- check` shows what would change, without changing anything. To stop all costs, delete the group in the
Azure portal: this also deletes the database and the backups, so save a backup elsewhere first.

## Security

- **Passwords:** at least 10 characters, and not one from a known data breach. Only a hash is stored.
- **Two steps:** sellers and admins need an authenticator app or a passkey before anything of theirs opens.
- **Sessions:** end after 7 days without use and 30 days in total; for admins after 2 and 12 hours. A new password, a new
  role or a new second step signs the person out elsewhere.
- **Limits:** 5 tries per email and 30 per visitor in 15 minutes. After 3 wrong passwords comes a "person" check, and
  after 3 orders in an hour too, because orders hold stock. Every other action has a limit as well (`rules.ts`).
- **Bank details:** a seller's account number is encrypted before it is saved, and nobody gets it back, the seller
  included. An admin sees it only for a payout that is still to be sent, and each look is in the audit log.
- **No hints:** no answer shows a stranger whether an email has an account.
- **Closed by default:** browsers can call only the addresses listed in `backend/src/accounts/http.ts`.
- **Database:** the website's user can change rows, but not tables. Network addresses are stored only as codes.
- **Orders:** several people buying the last item at once can't sell it twice, and a bank reference is accepted once.
- **Photos:** every photo is written again as a clean JPEG, without hidden details such as the place.
- **Record:** every admin decision is kept, and the website can't change or delete that record.
- **Settings:** a published site doesn't start with a missing or local-only value (`backend/src/config.ts`).
- **Demo accounts:** work only in development, on this computer.
- **Attack scan:** run OWASP ZAP against a copy of the site with sample data before a launch, never against the live one.

### Backups

A backup holds everything, photos too, and is locked with a public key: the server can make copies but not open them.

1. Once: `npm run backup -w backend -- keys`. Put the line it shows in `.env`, and keep the private key file in a safe
   place away from the server, together with `AUTH_SECRET` and `BANK_DETAILS_KEY`.
2. Every day: on Azure the worker makes a copy at 1:30 at night. Nobody can change or delete it for 30 days, and
   `ALERT_EMAIL` gets a message when it fails. Elsewhere: `npm run backup -w backend`.
3. To bring one back, make an empty database (and the user in `backend/database`, on a new server), then
   `npm run backup -w backend -- restore <file> <private key file> <its address>`.

`backup.test.ts` does all of this with every `npm run check` and compares each row.

To change `BANK_DETAILS_KEY`, put the new key before the old one, with a comma, and run
`npm run renew-bank-key -w backend`. Then the old key can go.

Rules for all new code: check the person and their role on the server for every action; take prices, stock and totals from
our own data, never from the browser; keep passwords, keys and bank details out of this repository.
