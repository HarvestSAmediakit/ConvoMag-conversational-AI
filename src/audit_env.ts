
console.log("--- Audit: Environment Variable Inventory ---");
console.log("DATABASE_URL:", process.env.DATABASE_URL);
console.log("SQL_HOST:", process.env.SQL_HOST);
console.log("GEMINI_API_KEY:", !!process.env.GEMINI_API_KEY);
console.log("STRIPE_SECRET_KEY:", !!process.env.STRIPE_SECRET_KEY);
console.log("NODE_ENV:", process.env.NODE_ENV);
