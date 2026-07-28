# POS System - Full Stack Application

A complete Point of Sale (POS) system built with Express.js backend and SQLite database.

## Architecture

- **Monorepo**: `packages/core` (UI), `apps/{general,pharmacy,mobile}` (edition entries), shared `backend` + `electron`
- **Frontend**: React + TypeScript + Vite + Tailwind CSS
- **Backend**: Node.js + Express.js
- **Database**: SQLite (better-sqlite3)
- **API**: RESTful API

See [docs/monorepo.md](docs/monorepo.md) for workspace commands.

## Getting Started

### Prerequisites

- Node.js 18+ installed
- npm or yarn

### 1. Install Backend Dependencies

```bash
cd backend
npm install
```

### 2. Start Backend Server

```bash
cd backend
npm start
```

The backend will start on `http://localhost:3001`

First time startup will automatically:
- Create the SQLite database (`backend/data/pos.db`)
- Initialize all tables
- Seed default settings

### 3. Install Frontend Dependencies

```bash
cd ..
npm install
```

### 4. Start Frontend Development Server

```bash
npm run dev
```

The frontend will start on `http://localhost:5173`

### 5. First Time Setup

1. Open `http://localhost:5173` in your browser
2. You'll see "No admin account found"
3. Click "Setup Admin Account"
4. Enter admin credentials
5. Login with the created admin account

## Features

### Core Features
- User Authentication (Admin/User roles)
- Product Management (CRUD operations)
- Customer Management
- Invoice Generation & Printing
- Dashboard Analytics
- Settings Management

### User Roles

**Admin:**
- Full access to all features
- User management
- Product management
- Invoice management
- Settings configuration

**User:**
- View products and customers
- Create invoices
- View own profile

## Database Schema

### Tables

1. **users** - User accounts with authentication
2. **products** - Product inventory
3. **customers** - Customer database
4. **invoices** - Invoice records with items
5. **invoice_settings** - Invoice template settings
6. **about_settings** - About page settings

## API Endpoints

### Authentication
```
GET  /api/auth/admin-exists    - Check if admin exists
POST /api/auth/login           - User login
POST /api/auth/register        - Register new user
PUT  /api/auth/password/:id    - Update password
```

### Users
```
GET    /api/users      - Get all users
GET    /api/users/:id   - Get user by ID
PUT    /api/users/:id   - Update user
DELETE /api/users/:id   - Delete user
```

### Products
```
GET    /api/products      - Get all products
GET    /api/products/:id   - Get product by ID
POST   /api/products      - Create product
PUT    /api/products/:id   - Update product
DELETE /api/products/:id   - Delete product
```

### Customers
```
GET    /api/customers      - Get all customers
POST   /api/customers      - Create customer
PUT    /api/customers/:id   - Update customer
DELETE /api/customers/:id   - Delete customer
```

### Invoices
```
GET    /api/invoices       - Get all invoices
GET    /api/invoices/count - Get invoice count
POST   /api/invoices       - Create invoice
DELETE /api/invoices/:id   - Delete invoice
```

### Settings
```
GET /api/settings/invoice      - Get invoice settings
PUT /api/settings/invoice/:id  - Update invoice settings
GET /api/settings/about        - Get about settings
PUT /api/settings/about/:id    - Update about settings
```

## File Structure

```
project/
├── apps/
│   ├── general/            # Payilo General Vite app
│   ├── pharmacy/           # Payilo Pharmacy Vite app
│   └── mobile/             # Payilo Mobile Vite app
├── packages/
│   └── core/src/           # Shared React UI (components, pages, lib)
├── backend/
│   ├── data/
│   │   └── pos.db          # SQLite database
│   ├── server.js           # Express server
│   └── package.json
├── electron/               # Desktop shell
├── package.json            # npm workspaces root
└── docs/monorepo.md
```

## Environment Variables

Create `.env` file in root:

```env
VITE_API_URL=http://localhost:3001/api
```

## Production Build

Build frontend for production:

```bash
npm run build
```

Built files will be in `dist/` folder.

## Tech Stack

### Frontend
- React 18
- TypeScript
- Tailwind CSS
- shadcn/ui components
- Lucide icons
- date-fns

### Backend
- Node.js
- Express.js
- better-sqlite3
- uuid
- cors

## Data Storage

All data is stored locally in SQLite database at:
```
backend/data/pos.db
```

**Note:** This database file is not included in version control. It's created automatically on first run.

## Backup

To backup your data, simply copy the SQLite database file:
```bash
cp backend/data/pos.db backend/data/pos-backup.db
```

## Troubleshooting

### Port 3001 already in use
Change port in `backend/server.js`:
```javascript
const PORT = 3002; // or any available port
```

Update `.env`:
```
VITE_API_URL=http://localhost:3002/api
```

### Database errors
Delete database and restart server:
```bash
rm backend/data/pos.db
cd backend && npm start
```

## License

MIT
