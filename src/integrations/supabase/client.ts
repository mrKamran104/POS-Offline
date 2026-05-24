// DEPRECATED: This file is kept for backward compatibility only.
// The application now uses SQLite (sql.js) for data storage.
// All database operations are handled by src/lib/database.ts

import { initDatabase } from '@/lib/database';

// Initialize SQLite database on import
initDatabase().catch(console.error);

// Export empty object for backward compatibility
export const supabase = {
  auth: {
    getSession: async () => ({ data: { session: null }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    signInWithPassword: async () => ({ error: new Error('Use AuthContext instead') }),
    signOut: async () => {},
    updateUser: async () => ({ error: new Error('Use AuthContext instead') }),
  },
  from: () => ({
    select: () => ({ data: [], error: new Error('Use SQLite dbApi instead') }),
    insert: () => ({ error: new Error('Use SQLite dbApi instead') }),
    update: () => ({ error: new Error('Use SQLite dbApi instead') }),
    delete: () => ({ error: new Error('Use SQLite dbApi instead') }),
  }),
  functions: {
    invoke: async () => ({ error: new Error('Edge functions not available with SQLite') }),
  },
};
