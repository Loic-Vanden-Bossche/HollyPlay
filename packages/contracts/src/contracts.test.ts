import { test, expect } from 'vitest';
import { claimSchema, accessChangeSchema } from './index.js';
test('shared progression requires a boolean and approval never accepts an admin role', () => {
  expect(claimSchema.safeParse({ id: '730', acceptShared: 'true' }).success).toBe(false);
  expect(accessChangeSchema.safeParse({ id: 1, status: 'admin' }).success).toBe(false);
});
