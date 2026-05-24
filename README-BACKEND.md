# POS System - Full Stack with SQLite

This is a Point of Sale (POS) system with an Express.js backend and SQLite database.

## Architecture

- **Frontend**: React + TypeScript + Vite
- **Backend**: Express.js + Node.js
- **Database**: SQLite (better-sqlite3)

## Getting Started

### 1. Start the Backend Server

```bash
cd backend
npm install
npm start
```

The backend server will run on `http://localhost:3001`

### 2. Start the Frontend Development Server

```bash
npm install
npm run dev
```

The frontend will run on `http://localhost:5173`

## Environment Variables

Create a `.env` file in the project root (optional):

```
VITE_API_URL=http://localhost:3001/api
```

## Features

- User Authentication (Admin/User roles)
- Product Management
- Customer Management
- Invoice Generation
- Invoice Printing
- Dashboard Analytics
- Settings Management

## API Endpoints

### Auth
- `GET /api/auth/admin-exists` - Check if admin exists
- `POST /api/auth/login` - Login
- `POST /api/auth/register` - Register new user
- `PUT /api/auth/password/:userId` - Update password

### Users
- `GET /api/users` - Get all users
- `GET /api/users/:id` - Get user by ID
- `PUT /api/users/:id` - Update user
- `DELETE /api/users/:id` - Delete user

### Products
- `GET /api/products` - Get all products
- `GET /api/products/:id` - Get product by ID
- `POST /api/products` - Create product
- `PUT /api/products/:id` - Update product
- `DELETE /api/products/:id` - Delete product

### Customers
- `GET /api/customers` - Get all customers
- `POST /api/customers` - Create customer
- `PUT /api/customers/:id` - Update customer
- `DELETE /api/customers/:id` - Delete customer

### Invoices
- `GET /api/invoices` - Get all invoices
- `GET /api/invoices/count` - Get invoice count
- `POST /api/invoices` - Create invoice
- `DELETE /api/invoices/:id` - Delete invoice

### Settings
- `GET /api/settings/invoice` - Get invoice settings
- `PUT /api/settings/invoice/:id` - Update invoice settings
- `GET /api/settings/about` - Get about settings
- `PUT /api/settings/about/:id` - Update about settings

## Database

The SQLite database is stored in `backend/data/pos.db`

## Build

```bash
npm run build
```

Builds the frontend for production to the `dist` folder.

## Tech Stack

- **Frontend**: React 18, TypeScript, Tailwind CSS, shadcn/ui
- **Backend**: Express.js, better-sqlite3
- **Icons**: Lucide React
- **Date Handling**: date-fns
