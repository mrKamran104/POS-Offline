# Documentation index

| Audience | Document | Purpose |
|----------|----------|---------|
| Shop owner / buyer | [customer/README.md](./customer/README.md) | Word guides, PDF delivery, promo videos |
| Desktop build & license | [../DESKTOP.md](../DESKTOP.md) | Electron packaging, editions, release folders |
| Backend developers | [../README-BACKEND.md](../README-BACKEND.md) | API, Prisma, DB providers |
| Scripts & npm commands | [../scripts/README.md](../scripts/README.md) | Dev, docs, backend, electron scripts |
| Project overview | [../README.md](../README.md) | Architecture, quick start |

## Customer docs

- **Retail guide:** `docs/customer/payilo-retail/Payilo-Retail-Guide.docx`
- **Pharmacy guide:** `docs/customer/payilo-pharmacy/Payilo-Pharmacy-Guide.docx`
- **Promo videos:** [customer/marketing/VIDEO-README.md](./customer/marketing/VIDEO-README.md)
- **Reseller handouts:** [customer/shared/](./customer/shared/) (backup, license, hardware, remote support)

## Build customer docs

```bash
npm run docs:build          # screenshots + Word files
npm run docs:screenshots    # screenshots only
npm run docs:word           # Word only
npm run docs:video          # pharmacy promo MP4
npm run docs:video:retail   # retail promo MP4
```
