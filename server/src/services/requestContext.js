import { AsyncLocalStorage } from 'node:async_hooks';

// Per-request context, so records created deep inside services know which sub user ran them
// without passing it through every function. Set in optionalAuth (auth.js).
export const requestContext = new AsyncLocalStorage();

/** Username of the sub user running the current request, or undefined (account owner / API key / no login). */
export const currentRunBy = () => requestContext.getStore()?.runBy;

/** Adds `runBy` to a schema and fills it from the request context when a record is created. */
export function trackRunBy(schema) {
  schema.add({ runBy: { type: String, index: true } }); // sub user who ran it; empty = the account owner
  schema.pre('validate', function setRunBy(next) {
    if (this.isNew && !this.runBy) { const r = currentRunBy(); if (r) this.runBy = r; }
    next();
  });
  schema.pre('insertMany', function setRunByMany(next, docs) {
    const r = currentRunBy();
    if (r && Array.isArray(docs)) for (const d of docs) if (d && !d.runBy) d.runBy = r;
    next();
  });
}
