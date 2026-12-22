# Task map

Find the task, then open its folder. Folders are inside `frontend/src/features/`. Folders marked "planned" arrive with
their step in the [roadmap](roadmap.md).

## Customers

| Task                                 | Folder         | Addresses                                                     | Step       |
| ------------------------------------ | -------------- | ------------------------------------------------------------- | ---------- |
| Home page                            | `home/`        | `/`                                                           | 2          |
| Shop, categories, search and filters | `catalogue/`   | `/shop`, `/c/…`, `/search`, `/heritage`, `/custom`            | planned, 3 |
| Product page, photos, "Buy now"      | `product/`     | `/p/…`                                                        | planned, 3 |
| Makers and their shops               | `shop/`        | `/makers`, `/shop/…`                                          | planned, 3 |
| Cart                                 | `cart/`        | `/cart`                                                       | planned, 3 |
| Checkout and WhatsApp order          | `checkout/`    | `/checkout`                                                   | planned, 3 |
| Reviews                              | `reviews/`     | on the product page                                           | planned, 3 |
| Questions                            | `questions/`   | on the product page                                           | planned, 3 |
| Help, about, how to sell             | `information/` | `/help`, `/about`, `/sell`                                    | planned, 3 |
| Sign in, register, reset password    | `auth/`        | `/signin`, `/register`, `/forgot-password`, `/reset-password` | planned, 4 |
| Profile, orders, wishlist, addresses | `account/`     | `/account/…`                                                  | planned, 4 |

## Sellers

| Task                                       | Folder    | Addresses     | Step       |
| ------------------------------------------ | --------- | ------------- | ---------- |
| Apply to open a shop                       | `seller/` | `/sell/apply` | planned, 4 |
| Products, orders, payouts, questions, shop | `seller/` | `/seller/…`   | planned, 4 |

## Admins

| Task                                   | Folder   | Addresses                             | Step       |
| -------------------------------------- | -------- | ------------------------------------- | ---------- |
| Applications, products, sellers, users | `admin/` | `/admin/…`                            | planned, 4 |
| Reports and moderation                 | `admin/` | `/admin/moderation`, `/admin/reports` | planned, 4 |
| WhatsApp number                        | `admin/` | `/admin/whatsapp`                     | planned, 4 |
| Check slips and mark orders as paid    | `admin/` | `/admin/payments`                     | planned, 4 |

## Shared parts

| Part                        | Folder (inside `frontend/src/`) |
| --------------------------- | ------------------------------- |
| Header, footer, menus       | `components/layout/`            |
| Icons, headings, messages   | `components/ui/`                |
| Colours, fonts and spacing  | `app/globals.css`               |
| Reading and changing data   | `services/`                     |
| Sample data                 | `mocks/`                        |
| Prices, dates, shared types | `lib/`                          |
